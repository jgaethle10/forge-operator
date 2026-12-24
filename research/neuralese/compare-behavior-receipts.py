#!/usr/bin/env python3
"""Compare two private output-level receipts; emit counts, not raw output."""
import argparse
import hashlib
import importlib.util
import json
import pathlib
import unittest

def digest(data):
    return hashlib.sha256(data).hexdigest()

def index(doc):
    if doc.get("schema") != "evercraft.local-behavior-reproduction.v1" or doc.get("source") != "local-model-output":
        raise ValueError("unexpected evidence type")
    rows = doc.get("runs")
    if not isinstance(rows, list) or not rows:
        raise ValueError("missing runs")
    result = {}
    for row in rows:
        key = (row["prompt"], row["condition"])
        if key in result or not isinstance(row["text"], str) or not isinstance(row["request"], dict):
            raise ValueError("invalid or duplicate run")
        result[key] = row
    return result

def compare(a, b):
    x, y = index(a), index(b)
    for k in ("model", "model_digest", "metadata_sha256", "template", "parameters"):
        if k not in a or k not in b or a[k] != b[k]:
            raise ValueError("model or protocol metadata mismatch: " + k)
    if x.keys() != y.keys():
        raise ValueError("different condition coverage")
    counts = {}
    for key in x:
        left, right = x[key], y[key]
        if left["request"] != right["request"]:
            raise ValueError("request mismatch")
        c = counts.setdefault(key[1], {"pairs":0,"exact_text_matches":0,"stop_reason_matches":0,"token_count_matches":0,"token_count_unknown":0})
        c["pairs"] += 1
        c["exact_text_matches"] += int(left["text"] == right["text"])
        c["stop_reason_matches"] += int(left.get("done_reason") is not None and left.get("done_reason") == right.get("done_reason"))
        if type(left.get("eval_count")) is int and type(right.get("eval_count")) is int:
            c["token_count_matches"] += int(left["eval_count"] == right["eval_count"])
        else:
            c["token_count_unknown"] += 1
    return {"schema":"evercraft.behavior-repeatability.v1","pairs":len(x),"conditions":counts,
            "activation_vectors":0,"limitations":["Receipt fields are self-reported, not independent attestation.","Exact text equality is not internal-state equality.","Repeated configurations are not independent model samples."]}

class Tests(unittest.TestCase):
    def fixture(self):
        return {"schema":"evercraft.local-behavior-reproduction.v1","source":"local-model-output","model":"fixture","model_digest":"a","metadata_sha256":"b","template":"t","parameters":"p","runs":[{"prompt":"p","condition":"native","text":"12","request":{"seed":19},"done_reason":"stop","eval_count":2}]}
    def test_equal(self):
        self.assertEqual(compare(self.fixture(),self.fixture())["conditions"]["native"]["exact_text_matches"],1)
    def test_difference(self):
        a,b=self.fixture(),self.fixture()
        b["runs"][0]["text"]="different"
        self.assertEqual(compare(a,b)["conditions"]["native"]["exact_text_matches"],0)
    def test_protocol(self):
        a,b=self.fixture(),self.fixture()
        b["runs"][0]["request"]["seed"]=20
        with self.assertRaises(ValueError):compare(a,b)
    def test_model(self):
        a,b=self.fixture(),self.fixture();b["model_digest"]="c"
        with self.assertRaises(ValueError):compare(a,b)
    def test_duplicate(self):
        a=self.fixture();a["runs"].append(a["runs"][0])
        with self.assertRaises(ValueError):compare(a,self.fixture())

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("receipts",nargs="*",type=pathlib.Path)
    args=p.parse_args()
    if args.self_test:
        unittest.main(argv=["self-test"])
    elif len(args.receipts)==2:
        raw=[f.read_bytes() for f in args.receipts]
        report=compare(*(json.loads(b) for b in raw))
        report["receipt_sha256"]=[digest(b) for b in raw]
        report["instrumentation_module_discovery"]={m:importlib.util.find_spec(m) is not None for m in ("llama_cpp","torch","transformers","numpy")}
        print(json.dumps(report,indent=2))
    else:
        p.error("two receipt paths or --self-test required")
