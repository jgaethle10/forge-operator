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
