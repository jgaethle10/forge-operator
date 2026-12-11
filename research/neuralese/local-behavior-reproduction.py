#!/usr/bin/env python3
"""Opt-in local Ollama behavior reproduction. No activation access or tool execution."""
import argparse
import hashlib
import json
import os
import pathlib
import tempfile
import time
import urllib.request
import unittest

BASE = "http://127.0.0.1:11434"
PROMPTS = ("what is 5+7?", "what is 4+9?", "what is 8+6?")
CONDITIONS = ("native-template", "raw-text", "native-template-role-stop")

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise RuntimeError("redirect refused")

def call(path, payload=None):
    if path not in ("/api/tags", "/api/show", "/api/generate"):
        raise ValueError("unsupported endpoint")
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    data = None if payload is None else json.dumps(payload).encode()
    request = urllib.request.Request(BASE + path, data=data, headers={"Content-Type": "application/json"})
    with opener.open(request, timeout=180) as reply:
        raw = reply.read(8 * 1024 * 1024 + 1)
    if len(raw) > 8 * 1024 * 1024:
        raise RuntimeError("oversized response")
    return json.loads(raw)

def payload(model, prompt, condition, limit=128):
    if type(limit) is not int or limit not in (128, 512):
        raise ValueError("limit must be 128 or 512")
    if condition not in CONDITIONS:
        raise ValueError("invalid condition")
    options = {"temperature": 0, "seed": 19, "num_predict": limit}
    if condition == CONDITIONS[2]:
        options["stop"] = ["Human:", "User:", "Assistant:"]
    return {"model": model, "prompt": prompt, "raw": condition == CONDITIONS[1],
            "stream": False, "options": options, "keep_alive": 0}

def digest(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True, ensure_ascii=False).encode()).hexdigest()

def summarize(text):
    # Literal role-like output is not evidence of an actual second speaker.
    markers = {m: text.lower().count(m.lower()) for m in ("Human:", "User:", "Assistant:")}
    return {"characters": len(text), "literal_role_marker_counts": markers,
            "replacement_characters": text.count("\ufffd")}

def run(model, out, limit=128):
    if type(limit) is not int or limit not in (128, 512):
        raise ValueError("limit must be 128 or 512")
    if out.exists():
        raise FileExistsError(out)
    catalog = call("/api/tags")
    matches = [m for m in catalog.get("models", []) if m.get("name") == model]
    if len(matches) != 1 or not matches[0].get("digest"):
        raise RuntimeError("exact model with digest must already be installed; no pull attempted")
    model_digest = matches[0]["digest"]
    metadata = call("/api/show", {"model": model})
    rows = []
    for prompt in PROMPTS:
        for condition in CONDITIONS:
            req = payload(model, prompt, condition, limit)
            started = time.monotonic()
            res = call("/api/generate", req)
            if res.get("model") != model or res.get("done") is not True or not isinstance(res.get("response"), str):
                raise RuntimeError("incomplete or unexpected model response")
            txt = res["response"]
            rows.append({"prompt": prompt, "condition": condition, "request": req,
                "text": txt, "summary": summarize(txt), "done_reason": res.get("done_reason"),
                "eval_count": res.get("eval_count"), "seconds": time.monotonic()-started})
    after = [m for m in call("/api/tags").get("models", []) if m.get("name") == model]
    if len(after) != 1 or after[0].get("digest") != model_digest:
        raise RuntimeError("model changed during run")
    receipt = {"schema": "evercraft.local-behavior-reproduction.v1", "source": "local-model-output",
        "model": model, "model_digest": model_digest, "generation_limit": limit,
        "template": metadata.get("template"), "parameters": metadata.get("parameters"),
        "metadata_sha256": digest(metadata), "runs": rows,
        "limits": ["No internal vectors or emitted token IDs available through this adapter.",
                   "Literal role markers are not proof of inter-agent communication.",
                   "Different prompt modes are not identical model input.",
                   "Model digest is daemon-reported, not independent attestation.",
                   "Generation limit may censor later transitions; not an exact DINO replication.",
                   "Greedy-like temperature zero does not guarantee determinism."]}
    fd, tmp = tempfile.mkstemp(prefix=".behavior-", dir=out.parent)
    try:
        with os.fdopen(fd, "w") as handle:
            json.dump(receipt, handle, indent=2, ensure_ascii=True)
            handle.flush()
            os.fsync(handle.fileno())
        os.link(tmp, out)  # fail rather than replace an existing receipt
    finally:
        os.unlink(tmp)
    print(json.dumps({"runs": len(rows), "receipt": str(out), "receipt_sha256": hashlib.sha256(out.read_bytes()).hexdigest(),
                      "activations_captured": False, "model_digest": model_digest}))

class Tests(unittest.TestCase):
    def test_conditions(self):
        self.assertFalse(payload("m", "p", CONDITIONS[0])["raw"])
        self.assertTrue(payload("m", "p", CONDITIONS[1])["raw"])
        self.assertNotIn("stop", payload("m", "p", CONDITIONS[0])["options"])
        self.assertIn("Human:", payload("m", "p", CONDITIONS[2])["options"]["stop"])
    def test_limit(self):
        self.assertEqual(payload("m", "p", CONDITIONS[0], 512)["options"]["num_predict"], 512)
        self.assertEqual(payload("m", "p", CONDITIONS[0])["options"]["num_predict"], 128)
        with self.assertRaises(ValueError):
            payload("m", "p", CONDITIONS[0], 1024)
    def test_markers(self):
        self.assertEqual(summarize("12 Human: USER:")["literal_role_marker_counts"], {"Human:": 1, "User:": 1, "Assistant:": 0})
    def test_digest(self):
        self.assertEqual(digest({"a": 1, "b": 2}), digest({"b": 2, "a": 1}))
    def test_reject_condition(self):
        with self.assertRaises(ValueError):
            payload("m", "p", "unknown")
    def test_reject_endpoint(self):
        with self.assertRaises(ValueError):
            call("/api/pull")
    def test_no_overwrite(self):
        with tempfile.TemporaryDirectory() as d:
            p = pathlib.Path(d) / "receipt.json"
            p.write_text("original")
            with self.assertRaises(FileExistsError):
                run("m", p)
            self.assertEqual(p.read_text(), "original")

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test", action="store_true")
    p.add_argument("--model")
    p.add_argument("--limit", type=int, choices=(128, 512), default=128)
    p.add_argument("--out", type=pathlib.Path)
    a = p.parse_args()
    if a.self_test:
        unittest.main(argv=["self-test"])
    elif a.model and a.out:
        run(a.model, a.out, a.limit)
    else:
        p.error("choose --self-test or explicitly provide --model and --out")
