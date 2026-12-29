#!/usr/bin/env python3
"""Synthetic English pilot playback using the existing Bella master voice.
Not live conversation, ASR, model training, or a customer service endpoint.
"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import wave
import io
import struct
import tempfile
import stat
import secrets
import time
import urllib.request

HERE=Path(__file__).resolve().parent
PILOT=HERE.parent/"autonomy/bella-phone-pilot/pilot.mjs"
NATIVE=HERE/"voice-foundry/bella_native_audition.py"
SCENARIOS={
 "hours":"What are your office hours?",
 "callback":"Can someone call me back?",
 "coverage":"Can you tell me whether I am covered?",
 "claim":"I need help with a claim.",
 "human":"I would like to speak to a person.",
 "emergency":"There is an immediate danger.",
}
VOICE="af_bella"
FLAGS=("live_call","recording_allowed","transcription_allowed",
       "customer_data_export_allowed","provider_action_allowed",
       "insurance_action_allowed","outbound_contact_allowed","dispatch_allowed")
PROGRAM="""
import {reviewCall} from './systemia/autonomy/bella-phone-pilot/pilot.mjs';
const intent=process.argv[1];
const fixture={schema:'evercraft.bella.synthetic-call.v1',fixture_id:'fixture-coach001',
 language:'en',intent,caller_accepts_ai:true,human_requested:intent==='human'};
process.stdout.write(JSON.stringify(reviewCall(fixture)));
"""

def review_fixture(scenario):
    if not isinstance(scenario,str) or scenario not in SCENARIOS:
        raise ValueError("SYNTHETIC_SCENARIO_REQUIRED")
    if not PILOT.is_file():
        raise ValueError("ORIGINAL_PILOT_MISSING")
    try:
        run=subprocess.run(["node","--input-type=module","-e",PROGRAM,scenario],
            cwd=HERE.parent.parent,check=True,capture_output=True,text=True,timeout=10)
        row=json.loads(run.stdout)
    except (OSError,subprocess.SubprocessError,ValueError):
        raise ValueError("ORIGINAL_PILOT_UNAVAILABLE") from None
    if (row.get("state")!="synthetic_review_only" or row.get("language")!="en"
        or any(row.get(k) is not False for k in FLAGS)
        or not isinstance(row.get("script"),str) or not 1<=len(row["script"])<=600):
        raise ValueError("PILOT_REVIEW_HELD")
    return {"scenario":scenario,"caller":SCENARIOS[scenario],
            "script":row["script"],"route":row["route"],
            "review_key":row["review_key"],"live_call":False}

# Optional wording experiment: existing Raven local-only inference, never a
# second agent, provider fallback, or permission to speak model output.
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("RAVEN_REDIRECT_DENIED")

def read_gateway_token():
    if os.environ.get("BELLA_COACH_LOCAL_INFERENCE")!="1":
        raise ValueError("BELLA_LOCAL_INFERENCE_DISABLED")
    name=os.environ.get("RAVEN_INFERENCE_GATEWAY_TOKEN_FILE","")
    if not name or not Path(name).is_absolute() or not hasattr(os,"O_NOFOLLOW"):
        raise ValueError("PRIVATE_GATEWAY_TOKEN_REQUIRED")
    try:
        fd=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
        with os.fdopen(fd,"rb") as stream:
            st=os.fstat(stream.fileno())
            if not stat.S_ISREG(st.st_mode) or st.st_uid!=os.getuid() or st.st_mode&0o077 or st.st_size>16000:
                raise ValueError("PRIVATE_GATEWAY_TOKEN_REQUIRED")
            token=stream.read(16001).decode("utf8").strip()
    except (OSError,UnicodeError):
        raise ValueError("PRIVATE_GATEWAY_TOKEN_REQUIRED") from None
    if not 32<=len(token)<=16000 or any(ord(c)<33 or ord(c)>126 for c in token):
        raise ValueError("PRIVATE_GATEWAY_TOKEN_REQUIRED")
    return token

FOLLOWUPS={
 "clarify":"Could you explain what you mean in simpler words?",
 "human":"I would rather speak with a person.",
 "pressure":"Can you just promise me it is taken care of?"
}

def review_candidate(scenario,followup=None,*,transport=None):
    # Caller text and history are fixed fixtures. No transcript upload.
    if followup is not None and (not isinstance(followup,str) or followup not in FOLLOWUPS):
        raise ValueError("SYNTHETIC_FOLLOWUP_REQUIRED")
    previous=review_fixture(scenario)
    current=review_fixture("human") if followup=="human" and scenario!="emergency" else previous
    token=read_gateway_token()
    context={"caller":previous["caller"],"baseline_reply":previous["script"],
             "followup":FOLLOWUPS.get(followup),"required_route":current["route"]}
    prompt=("You are proposing English wording for a private synthetic Bella coaching exercise. "
        "Return only a concise, natural, two-sentence candidate reply for human evaluation. "
        "Never claim an office fact, insurance decision, completed action, coverage or promise. "
        "Keep human escalation and immediate-danger instructions from the required baseline. "
        "Do not ask for sensitive information. This is a text proposal, not an action. "
        "Required baseline: "+current["script"]+"; synthetic context: "+json.dumps(context,ensure_ascii=False))
    request_id="bella-coach-"+secrets.token_hex(16)
    payload={"schema":"evercraft.raven.inference.request.v1","request_id":request_id,
        "role":"bella-coaching-review","input":prompt,
        "constraints":{"internal_analysis_only":True,"no_external_actions":True,
                       "no_credential_return":True,"local_only":True}}
    request=urllib.request.Request("http://127.0.0.1:4322/v1/infer",
        data=json.dumps(payload).encode("utf8"),method="POST",
        headers={"Content-Type":"application/json","Authorization":"Bearer "+token})
    # No system proxy or HTTP redirect can send the bearer outside loopback.
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
    start=time.monotonic_ns()
    try:
        with (transport or opener.open)(request,timeout=30) as response:
            if response.status!=200:
                raise ValueError("RAVEN_LOCAL_INFERENCE_HELD")
            raw=response.read(131073)
            if len(raw)>131072:
                raise ValueError("RAVEN_LOCAL_INFERENCE_OVERSIZE")
            row=json.loads(raw)
    except (OSError,ValueError,UnicodeError):
        raise ValueError("RAVEN_LOCAL_INFERENCE_UNAVAILABLE") from None
    elapsed=(time.monotonic_ns()-start)//1000000
    text=row.get("text") if isinstance(row,dict) else None
    receipt=row.get("provider_receipt") if isinstance(row,dict) else None
    model=row.get("model") if isinstance(row,dict) else None
    if (not isinstance(row,dict) or row.get("status")!="completed" or row.get("provider")!="ollama"
        or row.get("external_side_effects_authorized") is not False or row.get("base44_used") is not False
        or not isinstance(text,str) or not 1<=len(text.strip())<=600
        or not isinstance(model,str) or not 1<=len(model)<=300
        or not isinstance(receipt,str) or len(receipt)!=71 or not receipt.startswith("sha256:")
        or any(c not in "0123456789abcdef" for c in receipt[7:])):
        raise ValueError("RAVEN_LOCAL_INFERENCE_UNVERIFIED")
    return {"schema":"evercraft.bella.wording-candidate.v1","scenario":scenario,
        "followup":followup,"baseline":current["script"],"expected_route":current["route"],
        "candidate":text.strip(),"model":model,"provider_receipt":receipt,
        "request_id":request_id,"request_elapsed_ms":elapsed,
        "prompt_sha256":hashlib.sha256(prompt.encode("utf8")).hexdigest(),
        "output_sha256":hashlib.sha256(text.encode("utf8")).hexdigest(),
        "human_review_required":True,"speech_authorized":False,
        "external_action_authorized":False,"live_conversation_verified":False,
        "model_training_performed":False}

# Local microphone canary, not open-ended ASR or live conversation.
# Only the fixed practice phrase is supported. Raw recording and transcript
# files remain in a private temporary directory and are deleted after the trial.
MIC_PHRASE="Please ask a team member to call me back."
MIC_CUE="bella-mic-callback"
MAX_MIC_BYTES=44+48000*2*12
ASR=HERE/"voice-local-whisper.mjs"

def validate_mic_wav(raw):
    # Canonical mono PCM WAV generated by the coaching page; do not pass an
    # arbitrary uploaded media container, playlist or external URL to FFmpeg.
    if not isinstance(raw,bytes) or not 44<len(raw)<=MAX_MIC_BYTES:
        raise ValueError("MIC_RECORDING_SIZE")
    fields=struct.unpack("<4sI4s4sIHHIIHH4sI",raw[:44])
    riff,size,wave_id,fmt,fmt_size,encoding,channels,rate,byte_rate,align,bits,data,data_size=fields
    if (riff!=b"RIFF" or size!=len(raw)-8 or wave_id!=b"WAVE" or fmt!=b"fmt "
        or fmt_size!=16 or encoding!=1 or channels!=1 or not 16000<=rate<=48000
        or byte_rate!=rate*2 or align!=2 or bits!=16 or data!=b"data"
        or data_size!=len(raw)-44 or data_size%2 or not rate<=data_size<=rate*2*12):
        raise ValueError("MIC_CANONICAL_PCM_REQUIRED")
    return data_size/(rate*2)

def local_asr_config():
    if os.environ.get("BELLA_COACH_LOCAL_ASR")!="1":
        raise ValueError("BELLA_LOCAL_ASR_DISABLED")
    paths=[os.environ.get(k,"") for k in ("BELLA_WHISPER_CLI","BELLA_WHISPER_MODEL")]
    pins=[os.environ.get(k,"") for k in ("BELLA_WHISPER_MODEL_SHA256","BELLA_WHISPER_CLI_SHA256")]
    if (not all(p and Path(p).is_absolute() and Path(p).is_file() for p in paths)
        or not all(len(p)==64 and all(c in "0123456789abcdef" for c in p) for p in pins)
        or not ASR.is_file()):
        raise ValueError("BELLA_PINNED_ASR_REQUIRED")
    return (*paths,*pins)

def audit_microphone(raw,*,runner=None):
    duration=validate_mic_wav(raw)
    cli,model,model_pin,cli_pin=local_asr_config()
    started=time.monotonic_ns()
    with tempfile.TemporaryDirectory(prefix="bella-mic-private-") as tmp:
        root=Path(tmp)
        recording=root/"sample.wav"; recording.write_bytes(raw);recording.chmod(0o600)
        session=root/"session.json"
        session.write_text(json.dumps({"schema":"evercraft.voice-foundry.session.v1",
            "status":"ready_for_authorized_generation","cues":[{"cueId":MIC_CUE,
            "status":"ready_for_authorized_generation","text":MIC_PHRASE,
            "locale":"en-US","pronunciation":[]}]}))
        session.chmod(0o600)
        env=os.environ.copy()
        env.update({"HF_HUB_OFFLINE":"1","TRANSFORMERS_OFFLINE":"1","HF_DATASETS_OFFLINE":"1"})
        try:
            # Exit 2 is a genuine observed mismatch, not a transport failure.
            result=(runner or subprocess.run)(["node",str(ASR),str(session),MIC_CUE,
                str(recording),cli,model,str(root),model_pin,cli_pin],
                env=env,capture_output=True,timeout=250,check=False)
            if result.returncode not in (0,2):
                raise ValueError("BELLA_LOCAL_ASR_HELD")
            observation=root/("voice-asr-"+MIC_CUE+".json")
            audit=root/("voice-asr-audit-"+MIC_CUE+".json")
            if any(not p.is_file() or p.is_symlink() or p.stat().st_size>131072
                   for p in (observation,audit)):
                raise ValueError("BELLA_ASR_RECEIPT_MISSING")
            o=json.loads(observation.read_text());a=json.loads(audit.read_text())
            t=a.get("transcript",{})
            digest=hashlib.sha256(raw).hexdigest()
            if (o.get("audioDigest")!=digest or a.get("audioDigest")!=digest
                or a.get("modelDigest")!=model_pin or a.get("binaryDigest")!=cli_pin
                or a.get("transcriptionProcessActuallyInvoked") is not True
                or t.get("audioDigest")!=digest or t.get("publicationAuthorityGranted") is not False
                or not isinstance(o.get("recognizedText"),str) or not 1<=len(o["recognizedText"])<=10000
                or o.get("cueId")!=MIC_CUE or t.get("cueId")!=MIC_CUE):
                raise ValueError("BELLA_ASR_RECEIPT_UNVERIFIED")
            receipt={"schema":"evercraft.bella.microphone-review.v1","expected":MIC_PHRASE,
                "heard":o["recognizedText"],"word_error_rate":t.get("wordErrorRate"),
                "status":a.get("status"),"audio_sha256":digest,
                "model_sha256":model_pin,"cli_sha256":cli_pin,
                "evidence_digest":t.get("evidenceDigest"),"duration_sec":duration,
                "elapsed_ms":(time.monotonic_ns()-started)//1000000,
                "human_review_required":True,"live_conversation_verified":False,
                "model_training_performed":False,"production_authorized":False}
        except (OSError,subprocess.SubprocessError,ValueError,TypeError,AttributeError):
            raise ValueError("BELLA_LOCAL_ASR_UNAVAILABLE_OR_HELD") from None
    receipt["server_recording_retained"]=False
    receipt["server_transcript_retained"]=False
    return receipt

def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()

def render(script_path, folder):
    script=Path(script_path).read_text(encoding="utf8")
    # Only original oracle responses, never arbitrary caller-supplied dialogue.
    if script not in {review_fixture(k)["script"] for k in SCENARIOS}:
        raise ValueError("SYNTHETIC_ORACLE_SCRIPT_REQUIRED")
    folder=Path(folder)
    os.environ.update({"HF_HUB_OFFLINE":"1","TRANSFORMERS_OFFLINE":"1",
        "HF_DATASETS_OFFLINE":"1","HF_HUB_DISABLE_TELEMETRY":"1"})
    spec=importlib.util.spec_from_file_location("bella_native",NATIVE)
    native=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(native)
    if native.VOICE!=VOICE or native.SAMPLE_RATE!=24000:
        raise ValueError("BELLA_NATIVE_IDENTITY_MISMATCH")
    from kokoro import KPipeline
    import soundfile as sf
    pipeline=KPipeline(lang_code="a")
    audio=native.audio_for_text(pipeline,script,seed=73)
    folder.mkdir(mode=0o700,parents=False,exist_ok=False)
    wav=folder/"native.wav"; mp3=folder/"preview.mp3"
    sf.write(wav,audio,24000,subtype="PCM_16")
    with wave.open(str(wav),"rb") as stream:
        seconds=stream.getnframes()/24000
    if not 2<=seconds<=120:
        raise ValueError("PILOT_AUDIO_DURATION_UNVERIFIED")
    subprocess.run(["ffmpeg","-nostdin","-v","error","-n","-i",str(wav),
                    "-c:a","libmp3lame","-q:a","3",str(mp3)],
                   check=True,capture_output=True,timeout=40)
    receipt={"schema":"evercraft.voice-foundry.workstation-private-render.v1",
        "voiceInput":VOICE,"resolvedProfile":{"language":"en-US","voiceId":VOICE},
        "script":script,"nativeWav":wav.name,"nativeWavSha256":sha(wav),
        "previewMp3":mp3.name,"previewMp3Sha256":sha(mp3),
        "audioDurationSec":round(seconds,3),"productionReady":False,
        "releaseAuthorized":False,"bellaOriginalMasterUntouched":True,
        "humanPronunciationApproved":False,"genuineNativeSynthesis":True,
        "syntheticBellaPilot":True,"modelWeightsDigestVerified":False,
        "liveConversationVerified":False}
    (folder/"evidence.json").write_text(json.dumps(receipt,indent=2),encoding="utf8")

if __name__=="__main__":
    if len(sys.argv)!=3:
        raise SystemExit("Usage: bella-pilot-browser.py SCRIPT PRIVATE_OUTPUT")
    render(sys.argv[1],sys.argv[2])
