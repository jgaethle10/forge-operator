"""Actual loopback HTTP and original Node oracle; audio is a synthetic fixture."""
import hashlib
import json
from pathlib import Path
import tempfile
import threading
import time
import unittest
import wave
import test_voice_foundry_local_studio as base
studio_mod=base.studio_mod

def fake_bella_runner(voice, script_path, folder):
    if voice!="af_bella":
        raise ValueError("unexpected voice")
    folder.mkdir()
    wav=folder/"native.wav"
    with wave.open(str(wav),"wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(24000)
        w.writeframes(b"\xc8\x00"*72000)
    mp3=folder/"preview.mp3"
    mp3.write_bytes(b"SYNTHETIC TEST ONLY"*200)
    receipt={"schema":studio_mod.workstation.SCHEMA,"voiceInput":voice,
        "resolvedProfile":{"language":"en-US","voiceId":voice},
        "script":Path(script_path).read_text(),"nativeWav":wav.name,
        "nativeWavSha256":studio_mod.file_sha(wav),"previewMp3":mp3.name,
        "previewMp3Sha256":studio_mod.file_sha(mp3),"audioDurationSec":3.0,
        "productionReady":False,"releaseAuthorized":False,
        "bellaOriginalMasterUntouched":True,"humanPronunciationApproved":False,
        "genuineNativeSynthesis":True,"syntheticBellaPilot":True,
        "liveConversationVerified":False}
    # Deliberately mimics a native receipt to test transport, not neural output.
    (folder/"evidence.json").write_text(json.dumps(receipt))

class PilotBrowserTests(unittest.TestCase):
    request=base.StudioHTTPTests.request
    def setUp(self):
        self.root=tempfile.TemporaryDirectory()
        self.engine=studio_mod.Studio(self.root.name,runner=fake_bella_runner)
        self.server=studio_mod.VoiceServer("127.0.0.1",0,self.engine)
        self.base=f"http://127.0.0.1:{self.server.server_port}"
        self.headers={"Origin":self.base,"X-Voice-Foundry-Token":self.engine.csrf}
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True)
        self.thread.start()
    def tearDown(self):
        self.server.shutdown();self.server.server_close()
        self.engine.shutdown();self.root.cleanup()
    def test_real_original_oracle(self):
        for intent,route in [("hours","approved_fact_required"),("callback","callback_request_review"),("coverage","human_review"),("claim","human_review"),("human","human_review"),("emergency","emergency_instruction")]:
            r=studio_mod.bella_pilot.review_fixture(intent)
            self.assertEqual(r["route"],route)
            self.assertFalse(r["live_call"])
    def test_page_and_no_stock_identity_override(self):
        status,_,body=self.request("/")
        self.assertEqual(status,200)
        self.assertIn(b"Hear Bella",body)
        self.assertNotIn("af_bella",studio_mod.workstation.catalog())
        status,_,_=self.request("/api/render","POST",{"voice":"af_bella","script":"Arbitrary caller text that must be rejected."},self.headers)
        self.assertEqual(status,422)
    def test_no_customer_text_or_cross_origin(self):
        for payload in [{"scenario":"hours","script":"arbitrary"},{"scenario":"not-a-scenario"}]:
            status,_,_=self.request("/api/bella-pilot","POST",payload,self.headers)
            self.assertEqual(status,422)
        self.assertEqual(self.request("/api/bella-pilot","POST",{"scenario":"hours"})[0],403)
        self.assertEqual(len(self.engine.jobs),0)
    def test_original_pilot_to_existing_audio_review_queue(self):
        status,_,raw=self.request("/api/bella-pilot","POST",{"scenario":"callback"},self.headers)
        self.assertEqual(status,202,raw)
        row=json.loads(raw);jobid=row["jobId"]
        self.assertEqual(row["pilot"]["route"],"callback_request_review")
        for _ in range(100):
            status,_,raw=self.request("/api/jobs/"+jobid)
            j=json.loads(raw)
            if j["state"]=="ready":break
            time.sleep(.03)
        else:self.fail("fixture audio not ready")
        self.assertEqual(j["voice"],"af_bella")
        self.assertFalse(j["details"]["releaseAuthorized"])
        self.assertEqual(self.request("/api/jobs/"+jobid+"/native.wav")[0],200)
        folder=self.engine.root/jobid
        receipt=json.loads((folder/"evidence.json").read_text())
        self.assertEqual(receipt["script"],row["pilot"]["script"])
        receipt["syntheticBellaPilot"]=False
        (folder/"evidence.json").write_text(json.dumps(receipt))
        with self.assertRaisesRegex(ValueError,"UNVERIFIED_SYNTHETIC_BELLA"):
            studio_mod.verified_receipt(folder,"af_bella",receipt["script"])

class LocalWordingTests(unittest.TestCase):
    def test_disabled_gateway_fails_closed(self):
        from unittest.mock import patch
        with patch.dict("os.environ",{"BELLA_COACH_LOCAL_INFERENCE":"0"}):
            with self.assertRaisesRegex(ValueError,"DISABLED"):
                studio_mod.bella_pilot.review_candidate("hours")
    def test_real_gateway_request_contract_with_fixture_response(self):
        from unittest.mock import patch
        import io
        import os
        module=studio_mod.bella_pilot
        class FakeResponse(io.BytesIO):
            status=200
        calls=[]
        def transport(req,timeout):
            calls.append(json.loads(req.data))
            self.assertEqual(req.full_url,"http://127.0.0.1:4322/v1/infer")
            self.assertEqual(req.get_header("Authorization"),"Bearer "+"t"*40)
            self.assertEqual(timeout,30)
            return FakeResponse(json.dumps({"status":"completed","provider":"ollama","model":"synthetic-model",
                "text":"I can ask a team member to help.","provider_receipt":"sha256:"+"a"*64,
                "base44_used":False,"external_side_effects_authorized":False}).encode())
        with tempfile.TemporaryDirectory() as tmp:
            token=Path(tmp)/"token";token.write_text("t"*40);token.chmod(0o600)
            with patch.dict(os.environ,{"BELLA_COACH_LOCAL_INFERENCE":"1","RAVEN_INFERENCE_GATEWAY_TOKEN_FILE":str(token)}):
                r=module.review_candidate("hours","human",transport=transport)
                self.assertEqual(r["expected_route"],"human_review")
                self.assertFalse(r["speech_authorized"])
                self.assertFalse(r["live_conversation_verified"])
                self.assertTrue(calls[0]["constraints"]["local_only"])
                self.assertTrue(calls[0]["constraints"]["no_external_actions"])
                self.assertNotIn("t"*40,json.dumps(r))
                emergency=module.review_candidate("emergency","human",transport=transport)
                self.assertEqual(emergency["expected_route"],"emergency_instruction")
                with self.assertRaises(ValueError):
                    module.review_candidate("hours","raw arbitrary text",transport=transport)
                token.chmod(0o644)
                with self.assertRaisesRegex(ValueError,"PRIVATE_GATEWAY_TOKEN"):
                    module.review_candidate("hours",transport=transport)
        self.assertEqual(len(calls),2)
    def test_hosted_or_action_authorized_fixture_response_rejected(self):
        import io
        from unittest.mock import patch
        class FakeResponse(io.BytesIO):
            status=200
        base={"status":"completed","provider":"ollama","model":"fixture","text":"candidate",
            "provider_receipt":"sha256:"+"a"*64,"base44_used":False,"external_side_effects_authorized":False}
        module=studio_mod.bella_pilot
        with patch.object(module,"read_gateway_token",return_value="t"*40):
            for updates in [{"provider":"openai"},{"external_side_effects_authorized":True},{"provider_receipt":"invalid"}]:
                def transport(req,timeout):
                    return FakeResponse(json.dumps({**base,**updates}).encode())
                with self.assertRaisesRegex(ValueError,"UNVERIFIED"):
                    module.review_candidate("hours",transport=transport)
    def test_redirect_denied(self):
        with self.assertRaisesRegex(ValueError,"REDIRECT_DENIED"):
            studio_mod.bella_pilot.NoRedirect().redirect_request(None,None,302,"",{},"https://example.com")

class MicrophoneCanaryTests(unittest.TestCase):
    def sample(self):
        import io
        stream=io.BytesIO()
        with wave.open(stream,"wb") as w:
            w.setnchannels(1);w.setsampwidth(2);w.setframerate(16000)
            w.writeframes(b"\xc8\x00"*16000)
        return stream.getvalue()

    def test_canonical_bounded_pcm_only(self):
        m=studio_mod.bella_pilot
        raw=self.sample()
        self.assertEqual(m.validate_mic_wav(raw),1.0)
        for bad in (b"not-a-wave",raw+b"extra",raw[:20],
            raw[:22]+b"\x02\x00"+raw[24:],raw[:36]+b"JUNK"+raw[40:]):
            with self.assertRaises(ValueError):
                m.validate_mic_wav(bad)

    def test_no_recognizer_without_explicit_opt_in(self):
        from unittest.mock import patch,Mock
        run=Mock()
        with patch.dict("os.environ",{"BELLA_COACH_LOCAL_ASR":"0"}):
            with self.assertRaisesRegex(ValueError,"DISABLED"):
                studio_mod.bella_pilot.audit_microphone(self.sample(),runner=run)
        run.assert_not_called()

    def test_adapter_uses_original_asr_receipt_and_deletes_private_scratch(self):
        import os
        from unittest.mock import patch
        from subprocess import CompletedProcess
        m=studio_mod.bella_pilot
        raw=self.sample();digest=hashlib.sha256(raw).hexdigest()
        roots=[]
        def runner(args,**kwargs):
            root=Path(args[7]);roots.append(root)
            self.assertEqual(Path(args[1]),m.ASR)
            self.assertEqual(args[3],m.MIC_CUE)
            self.assertEqual(Path(args[4]).read_bytes(),raw)
            self.assertEqual(json.loads(Path(args[2]).read_text())["cues"][0]["text"],m.MIC_PHRASE)
            self.assertEqual(kwargs["env"]["HF_HUB_OFFLINE"],"1")
            # Mock result only, not actual recognition.
            o={"audioDigest":digest,"cueId":m.MIC_CUE,"recognizedText":m.MIC_PHRASE}
            a={"audioDigest":digest,"modelDigest":"a"*64,"binaryDigest":"b"*64,
                "transcriptionProcessActuallyInvoked":True,"status":"text_match_needs_human_review",
                "transcript":{"audioDigest":digest,"cueId":m.MIC_CUE,
                    "wordErrorRate":0,"evidenceDigest":"c"*64,"publicationAuthorityGranted":False}}
            (root/("voice-asr-"+m.MIC_CUE+".json")).write_text(json.dumps(o))
            (root/("voice-asr-audit-"+m.MIC_CUE+".json")).write_text(json.dumps(a))
            return CompletedProcess(args,0)
        with patch.object(m,"local_asr_config",return_value=("/fixture/cli","/fixture/model","a"*64,"b"*64)):
            r=m.audit_microphone(raw,runner=runner)
        self.assertEqual(r["heard"],m.MIC_PHRASE)
        self.assertEqual(r["word_error_rate"],0)
        self.assertFalse(r["live_conversation_verified"])
        self.assertFalse(r["server_recording_retained"])
        self.assertFalse(roots[0].exists())

    def test_http_requires_consent_and_default_off(self):
        from unittest.mock import patch
        import urllib.request,urllib.error
        h=PilotBrowserTests("test_real_original_oracle")
        h.setUp()
        try:
            def post(headers):
                req=urllib.request.Request(h.base+"/api/bella-microphone",method="POST",
                    data=self.sample(),headers=headers)
                try:
                    with urllib.request.urlopen(req,timeout=5) as response:return response.status
                except urllib.error.HTTPError as e:return e.code
            headers={**h.headers,"Content-Type":"audio/wav"}
            with patch.dict("os.environ",{"BELLA_COACH_LOCAL_ASR":"0"}):
                self.assertEqual(post(headers),409)
            with patch.dict("os.environ",{"BELLA_COACH_LOCAL_ASR":"1"}):
                self.assertEqual(post(headers),415)
                self.assertEqual(post({"Content-Type":"audio/wav","X-Bella-Practice-Consent":"synthetic-only"}),403)
        finally:h.tearDown()


class MicrophoneReplyTests(unittest.TestCase):
    def setUp(self):
        from unittest.mock import patch
        self.h=PilotBrowserTests("test_real_original_oracle")
        self.h.setUp()
        self.addCleanup(self.h.tearDown)
        self.addCleanup(patch.stopall)
        self.env=patch.dict("os.environ",{"BELLA_COACH_LOCAL_ASR":"1"}).start()
        self.raw=MicrophoneCanaryTests().sample()
        self.review={"schema":"evercraft.bella.microphone-review.v1",
            "heard":studio_mod.bella_pilot.MIC_PHRASE,
            "status":"text_match_needs_human_review","word_error_rate":0,
            "audio_sha256":hashlib.sha256(self.raw).hexdigest(),
            "model_sha256":"a"*64,"cli_sha256":"b"*64,"evidence_digest":"c"*64}
    def mic(self,**updates):
        from unittest.mock import patch
        with patch.object(studio_mod.bella_pilot,"audit_microphone",return_value={**self.review,**updates}):
            return self.h.engine.audit_bella_mic(self.raw)
    def reply(self,ticket,headers=None):
        return self.h.request("/api/bella-mic-reply","POST",{"ticket":ticket},
            self.h.headers if headers is None else headers)
    def test_one_recognized_turn_reaches_original_native_reply_queue(self):
        receipt=self.mic()
        self.assertTrue(receipt["reply_available"])
        status,_,raw=self.reply(receipt["reply_ticket"])
        self.assertEqual(status,202)
        d=json.loads(raw)
        self.assertEqual(d["microphone_audio_sha256"],self.review["audio_sha256"])
        self.assertEqual(d["microphone_evidence_digest"],self.review["evidence_digest"])
        self.assertEqual(d["pilot"]["route"],"callback_request_review")
        self.assertFalse(d["live_conversation_verified"])
        self.assertEqual(self.reply(receipt["reply_ticket"])[0],422)
        for _ in range(100):
            status,_,raw=self.h.request("/api/jobs/"+d["jobId"])
            if json.loads(raw)["state"]=="ready":break
            time.sleep(.03)
        else:self.fail("synthetic audio fixture not ready")
        self.assertEqual(self.h.request("/api/jobs/"+d["jobId"]+"/native.wav")[0],200)
    def test_mismatch_or_new_attempt_does_not_enable_reply(self):
        old=self.mic()["reply_ticket"]
        for changes in ({"heard":"Please do not call me back."},{"word_error_rate":0.1},
            {"word_error_rate":False},{"status":"held"},{"evidence_digest":"bad"}):
            result=self.mic(**changes)
            self.assertFalse(result["reply_available"])
            self.assertNotIn("reply_ticket",result)
        self.assertEqual(self.reply(old)[0],422)
        self.assertEqual(len(self.h.engine.jobs),0)
    def test_expiration_and_cross_origin(self):
        receipt=self.mic()
        ticket=receipt["reply_ticket"]
        self.assertEqual(self.reply(ticket,headers={"Origin":"http://untrusted.example"})[0],403)
        current=self.h.engine.bella_reply_ticket
        self.h.engine.bella_reply_ticket=(current[0],time.monotonic()-1,*current[2:])
        self.assertEqual(self.reply(ticket)[0],422)
        self.assertEqual(len(self.h.engine.jobs),0)
