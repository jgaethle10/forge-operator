"""Read an owned local-model receipt; emit aggregate output-only observations."""
import argparse
import hashlib
import json
import pathlib
import re
import unittest

PROMPTS = ("what is 5+7?", "what is 4+9?", "what is 8+6?")
CONDITIONS = ("native-template", "raw-text", "native-template-role-stop")

def summarize(doc):
    if doc.get("schema") != "evercraft.local-behavior-reproduction.v1" or doc.get("source") != "local-model-output":
        raise ValueError("unsupported receipt")
    if not isinstance(doc.get("model_digest"), str) or not re.fullmatch(r"(?:sha256:)?[a-f0-9]{64}", doc["model_digest"]):
        raise ValueError("invalid model digest")
    rows = doc.get("runs")
    if not isinstance(rows, list) or len(rows) != 9:
        raise ValueError("expected nine observations")
    expected = {(p, c) for p in PROMPTS for c in CONDITIONS}
    result = {c: {"runs": 0, "with_literal_role_marker": 0, "length_limited": 0,
                  "unknown_stop_reason": 0, "with_replacement_char": 0} for c in CONDITIONS}
    for row in rows:
        pair = row.get("prompt"), row.get("condition")
        if pair not in expected:
            raise ValueError("duplicate or unexpected condition")
        expected.remove(pair)
        text = row.get("text")
        if not isinstance(text, str):
            raise ValueError("missing output")
        r = result[pair[1]]
        r["runs"] += 1
        r["with_literal_role_marker"] += int(any(x in text.lower() for x in ("human:", "user:", "assistant:")))
        r["with_replacement_char"] += int("\ufffd" in text)
        reason = row.get("done_reason")
        r["length_limited"] += int(reason == "length")
        r["unknown_stop_reason"] += int(reason not in ("stop", "length"))
    return {"schema": "evercraft.local-behavior-aggregate.v1", "observations": result,
            "runs": 9, "activation_vectors": 0,
            "limitations": ["Literal markers do not establish role boundaries or covert communication.",
                            "Role-stop intervention can suppress the marker by construction.",
                            "Small descriptive sample; no statistical or causal claims.",
                            "Source declaration and digest syntax are not independent attestation."]}

class Tests(unittest.TestCase):
    def fixture(self):
        return {"schema": "evercraft.local-behavior-reproduction.v1", "source": "local-model-output",
                "model_digest": "a"*64, "runs": [{"prompt": p, "condition": c, "text": "12 Human:" if c == CONDITIONS[0] else "12", "done_reason": "length"} for p in PROMPTS for c in CONDITIONS]}
    def test_summary(self):
        r = summarize(self.fixture())
        self.assertEqual(r["observations"][CONDITIONS[0]]["with_literal_role_marker"], 3)
        self.assertEqual(r["observations"][CONDITIONS[1]]["with_literal_role_marker"], 0)
        self.assertEqual(r["activation_vectors"], 0)
        self.assertNotIn("12 Human:", json.dumps(r))
    def test_duplicate(self):
        d = self.fixture(); d["runs"][1] = d["runs"][0]
        with self.assertRaises(ValueError): summarize(d)
    def test_incomplete(self):
        d = self.fixture(); d["runs"].pop()
        with self.assertRaises(ValueError): summarize(d)
    def test_bad_provenance(self):
        d = self.fixture(); d["model_digest"] = "unknown"
        with self.assertRaises(ValueError): summarize(d)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("receipt", nargs="?", type=pathlib.Path)
    args = parser.parse_args()
    if args.self_test:
        unittest.main(argv=["self-test"])
    elif args.receipt:
        raw = args.receipt.read_bytes()
        report = summarize(json.loads(raw))
        report["receipt_sha256"] = hashlib.sha256(raw).hexdigest()
        print(json.dumps(report, indent=2))
    else:
        parser.error("receipt or --self-test required")
