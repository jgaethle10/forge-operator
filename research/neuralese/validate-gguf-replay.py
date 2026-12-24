#!/usr/bin/env python3
"""Independent receipt readback and fresh-prefix replay check. No network or tool use."""
import argparse
import hashlib
import json
import math
import pathlib
import unittest

def sha_file(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda:f.read(1024*1024),b""):
            h.update(block)
    return h.hexdigest()

def inspect(doc):
    import numpy as np
    if doc.get("schema")!="evercraft.gguf-logit-replay-canary.v1":
        raise ValueError("unexpected receipt schema")
    width=doc["replay_width"]
    if type(width) is not int or not 0<width<=32768:
        raise ValueError("invalid width")
    runs=doc["runs"]
    if len(runs)!=3 or not runs[0]["prompt"]==runs[1]["prompt"] or runs[2]["prompt"]==runs[0]["prompt"]:
        raise ValueError("unexpected prompt design")
    observations=0
    max_rms_error=0.
    max_cosine_error=0.
    for run in runs:
        prefix=run["prefix_token_ids"]
        if not prefix or any(type(t) is not int or t<0 for t in prefix):
            raise ValueError("invalid prefix")
        prev=None
        obslist=run["observations"]
        if not 1<=len(obslist)<=16:
            raise ValueError("invalid step count")
        for i,o in enumerate(obslist):
            if o["index"]!=i or o["context_length"]!=len(prefix)+i:
                raise ValueError("position mismatch")
            n=o["vocab_width"]
            if type(n) is not int or n<=0 or not 0<=o["entropy_nats"]<=math.log(n)+1e-8:
                raise ValueError("invalid entropy")
            if not 0<o["argmax_probability"]<=1 or o["selected_token"]!=o["argmax_token"] or not 0<=o["selected_token"]<n:
                raise ValueError("invalid selected token")
            v=np.asarray(o["replay_vector"],dtype=np.float64)
            if v.shape!=(width,) or not np.isfinite(v).all() or not np.linalg.norm(v)>0:
                raise ValueError("invalid vector")
            rms=float(np.linalg.norm(v)/math.sqrt(width))
            metrics=o["replay_metrics"]
            if not math.isfinite(metrics["rms"]):
                raise ValueError("invalid recorded RMS")
            max_rms_error=max(max_rms_error,abs(rms-metrics["rms"]))
            if prev is None:
                if metrics["cosine"] is not None:
                    raise ValueError("first cosine must be null")
            else:
                c=float(np.dot(prev,v)/(np.linalg.norm(prev)*np.linalg.norm(v)))
                if not math.isfinite(metrics["cosine"]):
                    raise ValueError("invalid recorded cosine")
                max_cosine_error=max(max_cosine_error,abs(c-metrics["cosine"]))
            prev=v
            observations+=1
    if max(max_rms_error,max_cosine_error)>1e-10:
        raise ValueError("recorded vector metrics disagree")
    a,b=runs[:2]
    if a["prefix_token_ids"]!=b["prefix_token_ids"] or len(a["observations"])!=len(b["observations"]):
        raise ValueError("repeat mismatch")
    pairs=list(zip(a["observations"],b["observations"]))
    if any(x["selected_token"]!=y["selected_token"] for x,y in pairs):
        raise ValueError("repeat selected token mismatch")
    return {"observations_checked":observations,"scalar_values_checked":observations*width,
        "width":width,"max_rms_error":max_rms_error,"max_cosine_error":max_cosine_error,
        "repeated_entropy_max_abs_diff":max(abs(x["entropy_nats"]-y["entropy_nats"]) for x,y in pairs),
        "repeated_argmax_probability_max_abs_diff":max(abs(x["argmax_probability"]-y["argmax_probability"]) for x,y in pairs),
        "repeat_vector_matches":sum(bool(np.allclose(x["replay_vector"],y["replay_vector"],rtol=1e-5,atol=1e-6)) for x,y in pairs),
        "repeat_pairs":len(pairs)}

def replay(doc, model):
    import numpy as np
    import llama_cpp as lc
    if lc.__version__!=doc["binding"] or sha_file(model)!=doc["model_file_sha256"]:
        raise ValueError("binding or model mismatch")
    ll=lc.Llama(model_path=str(model),n_ctx=128,n_batch=64,n_ubatch=64,n_threads=2,
        n_threads_batch=2,n_gpu_layers=0,use_mmap=True,verbose=False,seed=19,
        embedding=True,logits_all=False,pooling_type=lc.LLAMA_POOLING_TYPE_NONE,
        attention_type=lc.LLAMA_ATTENTION_TYPE_CAUSAL)
    matches=0
    checks=0
    max_abs=0.
    try:
        if ll.pooling_type()!=lc.LLAMA_POOLING_TYPE_NONE or ll.n_embd()!=doc["replay_width"]:
            raise ValueError("representation configuration mismatch")
        for run in doc["runs"]:
            tokens=list(run["prefix_token_ids"])
            for o in run["observations"]:
                # Re-evaluate entire prefix each step, independently of incremental replay.
                ll.reset()
                ll.eval(tokens)
                if ll.n_tokens!=o["context_length"]:
                    raise ValueError("prefix alignment mismatch")
                ptr=lc.llama_get_embeddings_ith(ll._ctx.ctx,-1)
                if not ptr:
                    raise RuntimeError("no representation")
                v=np.asarray(ptr[:doc["replay_width"]],dtype=np.float64)
                if not np.isfinite(v).all():
                    raise ValueError("nonfinite representation")
                expected=np.asarray(o["replay_vector"],dtype=np.float64)
                max_abs=max(max_abs,float(np.max(np.abs(v-expected))))
                matches+=int(np.allclose(v,expected,rtol=1e-5,atol=1e-6))
                checks+=1
                tokens.append(o["selected_token"])
    finally:
        ll.close()
    if sha_file(model)!=doc["model_file_sha256"]:
        raise RuntimeError("model changed")
    return {"prefix_replays":checks,"prefix_vector_matches":matches,
        "max_abs_component_difference":max_abs,"all_within_tolerance":matches==checks,
        "tolerance":{"rtol":1e-5,"atol":1e-6}}

class Tests(unittest.TestCase):
    def fixture(self):
        import copy
        def run(prompt):
            return {"prompt":prompt,"prefix_token_ids":[1,2],"observations":[
                {"index":0,"context_length":2,"vocab_width":4,"entropy_nats":0.1,
                "argmax_probability":0.9,"argmax_token":1,"selected_token":1,
                "replay_vector":[3.,4.],"replay_metrics":{"rms":5/math.sqrt(2),"cosine":None}},
                {"index":1,"context_length":3,"vocab_width":4,"entropy_nats":0.1,
                "argmax_probability":0.9,"argmax_token":1,"selected_token":1,
                "replay_vector":[3.,4.],"replay_metrics":{"rms":5/math.sqrt(2),"cosine":1.}}]}
        return {"schema":"evercraft.gguf-logit-replay-canary.v1","replay_width":2,
                "runs":[run("a"),run("a"),run("b")]}
    def test_valid(self):
        r=inspect(self.fixture())
        self.assertEqual(r["observations_checked"],6)
        self.assertEqual(r["repeat_vector_matches"],2)
    def test_position(self):
        d=self.fixture();d["runs"][0]["observations"][0]["context_length"]=3
        with self.assertRaises(ValueError):inspect(d)
    def test_rms(self):
        d=self.fixture();d["runs"][0]["observations"][0]["replay_metrics"]["rms"]=2.
        with self.assertRaises(ValueError):inspect(d)
    def test_entropy(self):
        d=self.fixture();d["runs"][0]["observations"][0]["entropy_nats"]=9.
        with self.assertRaises(ValueError):inspect(d)
    def test_width(self):
        d=self.fixture();d["runs"][0]["observations"][0]["replay_vector"]=[1.]
        with self.assertRaises(ValueError):inspect(d)
    def test_cosine(self):
        d=self.fixture();d["runs"][0]["observations"][1]["replay_metrics"]["cosine"]=0.
        with self.assertRaises(ValueError):inspect(d)

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--receipt",type=pathlib.Path)
    p.add_argument("--model",type=pathlib.Path)
    a=p.parse_args()
    if a.self_test:unittest.main(argv=["self-test"])
    elif a.receipt and a.model:
        raw=a.receipt.read_bytes()
        doc=json.loads(raw)
        report={"schema":"evercraft.gguf-replay-validation.v1",
            "receipt_sha256":hashlib.sha256(raw).hexdigest(),
            "readback":inspect(doc),"full_prefix_replay":replay(doc,a.model),
            "limits":["No full logits persisted; entropy bounds and repeatability only, not independent entropy recomputation.",
                "Full-prefix replay uses same backend, not independent model implementation.",
                "Layer identity and semantic interpretation not established."]}
        print(json.dumps(report,indent=2,allow_nan=False))
    else:p.error("receipt and model or self-test required")
