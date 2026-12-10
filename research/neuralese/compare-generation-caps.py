#!/usr/bin/env python3
"""Output-only paired generation-limit study. No model execution or external I/O."""
import argparse
import copy
import hashlib
import json
import pathlib
import unittest

def compare(a,b):
    for d in (a,b):
        if d.get("schema")!="evercraft.local-behavior-reproduction.v1" or d.get("source")!="local-model-output":
            raise ValueError("unsupported receipt")
    for k in ("model","model_digest","metadata_sha256","template","parameters"):
        if k not in a or k not in b or a[k]!=b[k]:
            raise ValueError("protocol mismatch: "+k)
    def index(d,limit):
        result={}
        for r in d["runs"]:
            key=(r["prompt"],r["condition"])
            if key in result or not isinstance(r["text"],str):
                raise ValueError("duplicate or invalid output")
            req=copy.deepcopy(r["request"])
            if req["options"].pop("num_predict")!=limit:
                raise ValueError("incorrect generation cap")
            result[key]=(r,req)
        return result
    x,y=index(a,128),index(b,512)
    if x.keys()!=y.keys() or len(x)!=9:
        raise ValueError("expected nine matched configurations")
    groups={}
    for key,(left,req) in x.items():
        right,other=y[key]
        if req!=other:
            raise ValueError("non-cap request change")
        g=groups.setdefault(key[1],{"pairs":0,"exact_output_matches":0,"short_text_prefix_of_long":0,
            "short_length_limited":0,"long_length_limited":0,"new_literal_role_marker":0})
        g["pairs"]+=1
        s,t=left["text"],right["text"]
        g["exact_output_matches"]+=int(s==t)
        g["short_text_prefix_of_long"]+=int(t.startswith(s))
        g["short_length_limited"]+=int(left.get("done_reason")=="length")
        g["long_length_limited"]+=int(right.get("done_reason")=="length")
        marker=lambda v:any(m in v.lower() for m in ("human:","user:","assistant:"))
        g["new_literal_role_marker"]+=int(marker(t) and not marker(s))
    return {"schema":"evercraft.generation-cap-comparison.v1","pairs":9,"conditions":groups,
        "activation_vectors":0,"limits":["Text-prefix equality is not token-prefix equality.",
        "Single-model descriptive comparison; cap changes do not prove causal mechanisms.",
        "Receipt metadata is not independently authenticated."]}
class Tests(unittest.TestCase):
    def fixture(self,limit):
        return {"schema":"evercraft.local-behavior-reproduction.v1","source":"local-model-output",
            "model":"fixture","model_digest":"a","metadata_sha256":"b","template":"t","parameters":"p",
            "runs":[{"prompt":str(i),"condition":c,"text":"12","request":{"options":{"num_predict":limit,"seed":19}},
            "done_reason":"stop"} for i in range(3) for c in ("native","raw","stop")]}
    def test_match(self):
        r=compare(self.fixture(128),self.fixture(512))
        self.assertEqual(r["conditions"]["raw"]["exact_output_matches"],3)
    def test_extension(self):
        a,b=self.fixture(128),self.fixture(512)
        b["runs"][0]["text"]="12 Human:"
        r=compare(a,b)["conditions"]["native"]
        self.assertEqual((r["exact_output_matches"],r["short_text_prefix_of_long"],r["new_literal_role_marker"]),(2,3,1))
    def test_request_change(self):
        a,b=self.fixture(128),self.fixture(512);b["runs"][0]["request"]["options"]["seed"]=20
        with self.assertRaises(ValueError):compare(a,b)
    def test_cap(self):
        with self.assertRaises(ValueError):compare(self.fixture(128),self.fixture(128))
    def test_duplicate(self):
        a=self.fixture(128);a["runs"][1]=a["runs"][0]
        with self.assertRaises(ValueError):compare(a,self.fixture(512))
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
        report["receipt_sha256"]=[hashlib.sha256(b).hexdigest() for b in raw]
        print(json.dumps(report,indent=2))
    else:
        p.error("provide --self-test or 128 and 512 receipts in order")
