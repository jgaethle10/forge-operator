#!/usr/bin/env python3
"""Owned-node Voice Foundry launcher: offline and no-service-change tests."""
import importlib.util
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import patch

PATH=Path(__file__).with_name("start-voice-foundry-owned.py")
spec=importlib.util.spec_from_file_location("voice_launch",PATH)
app=importlib.util.module_from_spec(spec)
spec.loader.exec_module(app)


class OwnedVoiceLaunchTests(unittest.TestCase):
    def test_offline_resolution_enforced(self):
        self.assertEqual(app.OFFLINE_ENV["HF_HUB_OFFLINE"],"1")
        self.assertEqual(app.OFFLINE_ENV["TRANSFORMERS_OFFLINE"],"1")
        self.assertEqual(app.OFFLINE_ENV["HF_DATASETS_OFFLINE"],"1")
        self.assertEqual(app.HOST,"127.0.0.1")

    def test_preflight_does_not_claim_model_weights_cached(self):
        record=app.inspect_environment()
        self.assertFalse(record["networkModelResolutionAllowed"])
        self.assertFalse(record["modelWeightsVerifiedCached"])
        self.assertFalse(record["publicServiceDeployed"])
        self.assertFalse(record["iphoneRemoteServiceEnabled"])
        self.assertFalse(record["releaseApproved"])
        self.assertEqual(record["runtimeHost"],"127.0.0.1")

    def test_missing_dependencies_fail_without_exec_or_installs(self):
        fake={"localDependenciesPresent":False}
        with patch.object(app,"inspect_environment",return_value=fake):
            with patch.object(app.os,"execvpe") as exec_mock:
                with self.assertRaisesRegex(RuntimeError,"MISSING"):
                    app.launch(8766,"/tmp/private")
                exec_mock.assert_not_called()

    def test_exec_target_is_local_and_no_unsafe_host(self):
        fake={"localDependenciesPresent":True}
        with patch.object(app,"inspect_environment",return_value=fake):
            with patch.object(app.os,"execvpe") as execute:
                app.launch(8766,"/tmp/private-review")
                execute.assert_called_once()
                program,args,env=execute.call_args.args
                self.assertEqual(program,sys.executable)
                self.assertIn("--host",args)
                self.assertEqual(args[args.index("--host")+1],"127.0.0.1")
                self.assertEqual(args[args.index("--port")+1],"8766")
                self.assertEqual(env["HF_HUB_OFFLINE"],"1")
                self.assertEqual(env["TRANSFORMERS_OFFLINE"],"1")

    def test_relative_review_location_rejected(self):
        fake={"localDependenciesPresent":True}
        with patch.object(app,"inspect_environment",return_value=fake):
            with patch.object(app.os,"execvpe") as execute:
                with self.assertRaisesRegex(ValueError,"ABSOLUTE"):
                    app.launch(8766,"relative/path")
                execute.assert_not_called()

    def test_real_cli_check_no_model_import_or_download(self):
        p=subprocess.run([sys.executable,str(PATH),"--check-only"],
                         check=True,capture_output=True,text=True,timeout=8)
        self.assertIn('"networkModelResolutionAllowed": false',p.stdout)
        self.assertIn('"runtimeHost": "127.0.0.1"',p.stdout)

    def test_bella_preflight_is_metadata_only(self):
        import io,json
        from types import SimpleNamespace
        from unittest.mock import Mock
        class Response(io.BytesIO):
            status=200
        payload={"ok":True,"service":"raven-inference-gateway","provider":"ollama",
                 "loopback_only":True,"local_only_constraint_supported":True}
        fake=SimpleNamespace(NoRedirect=app.urllib.request.HTTPRedirectHandler,
            review_fixture=Mock(return_value={"route":"callback_request_review"}),
            read_gateway_token=Mock(return_value="private-fixture-token"))
        opener=Mock()
        opener.open.return_value=Response(json.dumps(payload).encode())
        with patch.object(app,"load_bella_pilot",return_value=fake), \
             patch.object(app.shutil,"which",return_value="/fixture/node"), \
             patch.object(app.urllib.request,"build_opener",return_value=opener):
            result=app.bella_preflight()
        opener.open.assert_called_once_with("http://127.0.0.1:4322/health",timeout=2)
        self.assertTrue(result["originalPilotReplayAvailable"])
        self.assertTrue(result["ravenLoopbackLocalProviderReported"])
        self.assertTrue(result["privateGatewayTokenReady"])
        self.assertFalse(result["inferencePerformed"])
        self.assertFalse(result["nativeAudioVerified"])
        self.assertFalse(result["customerUseAuthorized"])
        self.assertNotIn("private-fixture-token",json.dumps(result))

    def test_native_proof_missing_prerequisites_never_invokes_renderer(self):
        with patch.object(app,"bella_preflight",return_value={"localDependenciesPresent":False,"originalPilotReplayAvailable":False}), \
             patch.object(app.subprocess,"run") as run:
            with self.assertRaisesRegex(RuntimeError,"PREREQUISITES_MISSING"):
                app.bella_native_proof("/tmp/not-a-proof")
            run.assert_not_called()

    def test_native_proof_rejects_nonprivate_directory(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            root.chmod(0o755)
            with patch.object(app,"bella_preflight",return_value={"localDependenciesPresent":True,"originalPilotReplayAvailable":True}), \
                 patch.object(app.subprocess,"run") as run:
                with self.assertRaisesRegex(ValueError,"OWNER_ONLY"):
                    app.bella_native_proof(str(root))
                run.assert_not_called()

    def test_native_proof_preserves_hash_bound_fixture_and_private_receipt(self):
        # Synthetic PCM/MP3 fixture only, not a neural audio claim.
        import tempfile, json, hashlib
        from types import SimpleNamespace
        from test_bella_pilot_browser import fake_bella_runner
        from unittest.mock import Mock
        from subprocess import CompletedProcess
        review={"route":"callback_request_review","script":"A synthetic practice response.","review_key":"a"*64}
        module=SimpleNamespace(VOICE="af_bella",review_fixture=Mock(return_value=review),
            sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest())
        def fixture_renderer(args,**kwargs):
            self.assertEqual(kwargs["env"]["HF_HUB_OFFLINE"],"1")
            fake_bella_runner("af_bella",Path(args[2]),Path(args[3]))
            return CompletedProcess(args,0)
        with tempfile.TemporaryDirectory() as tmp:
            with patch.object(app,"bella_preflight",return_value={"localDependenciesPresent":True,"originalPilotReplayAvailable":True}), \
                 patch.object(app,"load_bella_pilot",return_value=module), \
                 patch.object(app.subprocess,"run",side_effect=fixture_renderer):
                r=app.bella_native_proof(tmp)
            proof=Path(r["directory"])
            self.assertTrue((proof/"audio/native.wav").is_file())
            self.assertEqual(r["wav_sha256"],module.sha(proof/"audio/native.wav"))
            self.assertEqual((proof/"proof.json").stat().st_mode&0o777,0o600)
            self.assertFalse((proof/"script.txt").exists())
            self.assertFalse(json.loads((proof/"proof.json").read_text())["live_conversation_verified"])
            self.assertFalse(r["human_listening_approved"])
            self.assertFalse(r["release_authorized"])

    def test_bella_preflight_distinguishes_asr_configuration_from_verified_pins(self):
        from types import SimpleNamespace
        from unittest.mock import Mock
        fake=SimpleNamespace(NoRedirect=app.urllib.request.HTTPRedirectHandler,
            review_fixture=Mock(return_value={"route":"callback_request_review"}),
            read_gateway_token=Mock(side_effect=ValueError("DISABLED")),
            local_asr_config=Mock(return_value=("/private/cli","/private/model","a"*64,"b"*64)))
        opener=Mock();opener.open.side_effect=OSError("fixture unavailable")
        with patch.object(app,"load_bella_pilot",return_value=fake), \
             patch.object(app.urllib.request,"build_opener",return_value=opener), \
             patch.dict(app.os.environ,{"BELLA_COACH_LOCAL_ASR":"0"}):
            result=app.bella_preflight()
            self.assertFalse(result["localAsrOptIn"])
            self.assertFalse(result["localAsrConfigurationPresent"])
            fake.local_asr_config.assert_not_called()
        with patch.object(app,"load_bella_pilot",return_value=fake), \
             patch.object(app.urllib.request,"build_opener",return_value=opener), \
             patch.dict(app.os.environ,{"BELLA_COACH_LOCAL_ASR":"1"}):
            result=app.bella_preflight()
            self.assertTrue(result["localAsrOptIn"])
            self.assertTrue(result["localAsrConfigurationPresent"])
            self.assertFalse(result["localAsrPinsVerified"])
            self.assertNotIn("/private/",str(result))
            self.assertFalse(result["nativeAudioVerified"])
            fake.local_asr_config.side_effect=ValueError("missing fixture")
            self.assertFalse(app.bella_preflight()["localAsrConfigurationPresent"])


if __name__=="__main__":
    unittest.main()
