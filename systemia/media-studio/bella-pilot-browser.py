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
