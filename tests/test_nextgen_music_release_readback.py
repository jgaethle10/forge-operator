"""Synthetic safety tests for owner-host NextGen music release readback."""
import hashlib
import importlib.util
import json
from pathlib import Path
import os
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
MOD = ROOT / "systemia/media-studio/nextgen-music-release-readback.py"
spec = importlib.util.spec_from_file_location("music_readback", MOD)
readback = importlib.util.module_from_spec(spec)
spec.loader.exec_module(readback)


def git(repo, *args):
    subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True)


class ReleaseReadbackTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.repo = self.root / "candidate"
        self.repo.mkdir()
        git(self.repo, "init", "-q")
        git(self.repo, "config", "user.name", "Synthetic Music Test")
        git(self.repo, "config", "user.email", "synthetic@example.invalid")
        base = {"schema": "evercraft.systemia.resident-supervisor-config.v1",
                "services": [{"service_key": readback.COMPANY}, {"service_key": readback.WORLDS}]}
        for i in range(33):
            base["services"].append({"service_key": f"existing-{i}"})
        self.cfg = self.repo / readback.CONFIG
        self.cfg.parent.mkdir(parents=True)
        self.cfg.write_text(json.dumps(base))
        git(self.repo, "add", "-A")
        git(self.repo, "commit", "-qm", "Baseline 35 services")
        self.pin = readback.git(self.repo, "rev-parse", "HEAD")
        music = {
            "service_key": readback.MUSIC,
            "mode": "cycle",
            "cadence_seconds": 300,
            "optional_when_unconfigured": True,
            "manifest": "systemia/media-studio/nextgen-music-heartbeat.workflow.json",
            "executable": "systemia/media-studio/nextgen-music-heartbeat.mjs",
            "env_args": {"--heartbeat": "SYSTEMIA_MUSIC_COMPANY_HEARTBEAT_FILE"}
        }
        base["services"].append(music)
        self.cfg.write_text(json.dumps(base))
        for rel in readback.SOURCE_FILES:
            p = self.repo / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("fixture")
        (self.repo / music["manifest"]).write_text(json.dumps({"cadence_seconds": 300}))
        self.home = self.root / "home"
        self.home.mkdir()

    def test_exact_35_plus_optional_music_passes_source_readback(self):
        value = readback.source_candidate(self.repo, self.pin)
        self.assertEqual(value["status"], "source_verified", value)
        self.assertTrue(value["source_35_to_36_preserved"])
        self.assertTrue(value["source_delta_allowlisted"])

    def test_rejects_existing_service_mutation(self):
        data = json.loads(self.cfg.read_text())
        data["services"][10]["modified"] = True
        self.cfg.write_text(json.dumps(data))
        value = readback.source_candidate(self.repo, self.pin)
        self.assertEqual(value["reason"], "existing_35_service_definitions_changed")

    def test_rejects_unknown_edit_in_integration_candidate(self):
        (self.repo / "unreviewed-production-change.txt").write_text("danger")
        value = readback.source_candidate(self.repo, self.pin)
        self.assertEqual(value["reason"], "candidate_contains_unreviewed_files")

    def test_rejects_wrong_pin_and_wrong_cadence(self):
        self.assertEqual(readback.source_candidate(self.repo, "a" * 40)["reason"], "candidate_commit_mismatch")
        data = json.loads(self.cfg.read_text())
        data["services"][-1]["cadence_seconds"] = 120
        self.cfg.write_text(json.dumps(data))
        self.assertEqual(readback.source_candidate(self.repo, self.pin)["reason"], "music_child_not_safe_optional_300s")

    def test_qa_source_proof_validates_private_sha_and_all_11_files(self):
        base = self.home / ".local/state/evercraft/music-engineering/v16-registered-sources"
        base.mkdir(parents=True)
        qa = base / "V16_REGISTER_QA_RECEIPT.json"
        qa.write_text('{"schema":"test"}')
        os.chmod(qa, 0o600)
        outputs = {}
        for n in range(11):
            fname = f"V16_synthetic_{n}.wav"
            outputs[fname] = hashlib.sha256(b"synthetic").hexdigest()
            wav = base / fname
            wav.write_bytes(b"synthetic")
            os.chmod(wav, 0o600)
        pins = self.repo / "systemia/media-studio/nextgen-music-v16-source-pins.json"
        pins.write_text(json.dumps({"qa_receipt_sha256": hashlib.sha256(qa.read_bytes()).hexdigest(),
                                    "output_sha256": outputs}))
        valid = readback.music_assets(self.repo, self.home)
        self.assertTrue(valid["qa_hash_matches"])
        self.assertTrue(valid["audio_staging_present"])
        self.assertEqual(valid["audio_sha256_verified"], 11)
        (base / "V16_synthetic_2.wav").write_bytes(b"tampered")
        self.assertEqual(readback.music_assets(self.repo, self.home)["audio_sha256_verified"], 10)
        os.chmod(qa, 0o644)
        self.assertFalse(readback.music_assets(self.repo, self.home)["qa_private"])

    def test_receipt_shape_never_attests_transport(self):
        from datetime import datetime, timezone
        now = datetime.now(timezone.utc)
        receipt = self.root / "fresh.json"
        obj = {
            "schema": readback.SCHEMA,
            "source_authority": "github_canonical",
            "heartbeat_seconds": 300,
            "observed_at": now.isoformat(),
            "tick": int(now.timestamp()) // 300,
            "production_mutations": 0,
        }
        receipt.write_text(json.dumps(obj))
        os.chmod(receipt, 0o600)
        v = readback.receipt_readback(receipt)
        self.assertTrue(v["fresh_shape"])
        self.assertFalse(v["transport_attested"])
        self.assertFalse(v["authority_attested"])
        obj["tick"] -= 1
        receipt.write_text(json.dumps(obj))
        self.assertFalse(readback.receipt_readback(receipt)["fresh_shape"])

    def test_missing_live_pid_never_claims_active_organism(self):
        v = readback.live_readback(self.home, systemctl="0")
        self.assertFalse(v["local_organism_active"])
        self.assertIsNone(v["live_commit"])


if __name__ == "__main__":
    unittest.main()
