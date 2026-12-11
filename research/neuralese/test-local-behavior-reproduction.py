"""Mock-daemon integration tests. No live model or network traffic."""
import contextlib
import importlib.util
import io
import json
import pathlib
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("runner", pathlib.Path(__file__).with_name("local-behavior-reproduction.py"))
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)
MODEL = "fixture:local"

class MockDaemon:
    def __init__(self, fault=None):
        self.fault = fault
        self.tags = 0
        self.requests = []

    def __call__(self, path, payload=None):
        if path == "/api/tags":
            self.tags += 1
            if self.fault == "absent":
                return {"models": []}
            digest = "b" * 64 if self.fault == "changed" and self.tags == 2 else "a" * 64
            return {"models": [{"name": MODEL, "digest": digest}]}
        if path == "/api/show":
            return {"template": "fixture template", "parameters": "fixture parameters"}
        if path != "/api/generate":
            raise AssertionError(path)
        self.requests.append(payload)
        if self.fault == "exception" and len(self.requests) == 4:
            raise TimeoutError("fixture timeout")
        return {"model": "unexpected" if self.fault == "wrong-model" else MODEL,
                "done": self.fault != "incomplete", "response": "12 Human:",
                "done_reason": "length", "eval_count": 128}

class Tests(unittest.TestCase):
    def test_complete_private_receipt(self):
        with tempfile.TemporaryDirectory() as d:
            out = pathlib.Path(d) / "result.json"
            mock = MockDaemon()
            stdout = io.StringIO()
            with patch.object(runner, "call", mock), contextlib.redirect_stdout(stdout):
                runner.run(MODEL, out)
            r = json.loads(out.read_text())
            self.assertEqual(len(r["runs"]), 9)
            self.assertEqual(len(mock.requests), 9)
            self.assertEqual(mock.tags, 2)
            self.assertEqual({(x["prompt"], x["condition"]) for x in r["runs"]},
                             {(p, c) for p in runner.PROMPTS for c in runner.CONDITIONS})
            self.assertEqual(r["model_digest"], "a" * 64)
            self.assertEqual(out.stat().st_mode & 0o777, 0o600)
            self.assertEqual(len(list(pathlib.Path(d).iterdir())), 1)
            self.assertFalse(json.loads(stdout.getvalue())["activations_captured"])

    def test_failures_leave_no_receipt(self):
        for fault in ("absent", "changed", "wrong-model", "incomplete", "exception"):
            with self.subTest(fault=fault), tempfile.TemporaryDirectory() as d:
                out = pathlib.Path(d) / "result.json"
                mock = MockDaemon(fault)
                with patch.object(runner, "call", mock), self.assertRaises((RuntimeError, TimeoutError)):
                    runner.run(MODEL, out)
                self.assertFalse(out.exists())
                self.assertEqual(list(pathlib.Path(d).iterdir()), [])
                if fault == "absent":
                    self.assertEqual(mock.requests, [])

    def test_redirect_rejected(self):
        with self.assertRaises(RuntimeError):
            runner.NoRedirect().redirect_request(None, None, 302, "", {}, "http://example.invalid")

if __name__ == "__main__":
    unittest.main()
