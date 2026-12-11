#!/usr/bin/env python3
"""Qualify the fixed incremental protocol on all original positions; private receipt read only."""
import argparse
import hashlib
import json
import math
import pathlib
import unittest

def sha(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda:f.read(1048576),b""):
            h.update(block)
    return h.hexdigest()

def summary(logits):
    import numpy as np
    z=np.asarray(logits,dtype=np.float64)
    if z.ndim!=1 or not z.size or not np.isfinite(z).all():
        raise ValueError("invalid logits")
    z=z-z.max()
    w=np.exp(z)
    total=float(w.sum())
    p=w/total
    return int(z.argmax()),float(math.log(total)-np.dot(p,z)),float(p.max())

def compare(a,b):
    import numpy as np
    a,b=np.asarray(a,dtype=np.float64),np.asarray(b,dtype=np.float64)
    if a.ndim!=1 or a.shape!=b.shape or not a.size or not np.isfinite(a).all() or not np.isfinite(b).all():
        raise ValueError("invalid vectors")
    return bool(np.array_equal(a,b)),bool(np.allclose(a,b,rtol=1e-5,atol=1e-6)),float(np.max(np.abs(a-b)))

def qualify(model,receipt):
    import llama_cpp as lc
    doc=json.loads(receipt.read_bytes())
    if doc.get("schema")!="evercraft.gguf-logit-replay-canary.v1" or lc.__version__!=doc["binding"] or sha(model)!=doc["model_file_sha256"]:
        raise ValueError("model/receipt mismatch")
    width=doc["replay_width"]
    kw=dict(model_path=str(model),n_ctx=128,n_batch=64,n_ubatch=64,n_threads=2,n_threads_batch=2,n_gpu_layers=0,
        use_mmap=True,verbose=False,seed=19)
    count=exact=close=indices=argmax=0
    max_vector_error=max_entropy_error=max_probability_error=0.
    for run in doc["runs"]:
        prefix=run["prefix_token_ids"]
        observations=run["observations"]
        if not prefix or not 1<=len(observations)<=16:
            raise ValueError("invalid receipt sequence")
        ll=lc.Llama(**kw,embedding=True,logits_all=False,pooling_type=lc.LLAMA_POOLING_TYPE_NONE,
                    attention_type=lc.LLAMA_ATTENTION_TYPE_CAUSAL)
        try:
            if ll.n_embd()!=width or ll.pooling_type()!=lc.LLAMA_POOLING_TYPE_NONE:
                raise ValueError("embedding context mismatch")
            ll.eval(prefix)
            for i,o in enumerate(observations):
                if ll.n_tokens!=o["context_length"] or o["index"]!=i:
                    raise ValueError("position mismatch")
                a=lc.llama_get_embeddings_ith(ll._ctx.ctx,-1)
                b=lc.llama_get_embeddings_ith(ll._ctx.ctx,len(prefix)-1 if i==0 else 0)
                if not a or not b:
                    raise RuntimeError("missing output")
                v=list(a[:width])
                e,c,d=compare(v,o["replay_vector"])
                exact+=int(e);close+=int(c);max_vector_error=max(max_vector_error,d)
                indices+=int(compare(v,list(b[:width]))[0])
                count+=1
                if i+1<len(observations):ll.eval([o["selected_token"]])
        finally:ll.close()
        # Separate generation context, identical evaluation schedule; compare
        # the summaries with a fresh computation from actual logits.
        ll=lc.Llama(**kw,embedding=False,logits_all=True)
        try:
            ll.eval(prefix)
            for i,o in enumerate(observations):
                if ll.n_tokens!=o["context_length"]:
                    raise ValueError("logit context mismatch")
                row=ll.scores[ll.n_tokens-1]
                if len(row)!=o["vocab_width"]:
                    raise ValueError("vocabulary width mismatch")
                k,h,p=summary(row)
                argmax+=int(k==o["selected_token"]==o["argmax_token"])
                max_entropy_error=max(max_entropy_error,abs(h-o["entropy_nats"]))
                max_probability_error=max(max_probability_error,abs(p-o["argmax_probability"]))
                if i+1<len(observations):ll.eval([o["selected_token"]])
        finally:ll.close()
    if sha(model)!=doc["model_file_sha256"]:
        raise RuntimeError("model changed")
    qualified=count==48 and close==indices==argmax==count and max_entropy_error<=1e-10 and max_probability_error<=1e-10
    return {"schema":"evercraft.fixed-schedule-qualification.v1","receipt_sha256":sha(receipt),
        "positions":count,"exact_vector_matches":exact,"vector_matches_original_tolerance":close,
        "index_exact_matches":indices,"argmax_matches":argmax,"max_vector_component_error":max_vector_error,
        "max_entropy_error":max_entropy_error,"max_probability_error":max_probability_error,
        "fixed_protocol_qualified":qualified,
        "limits":["Same backend and exact recorded tokens; not an independent model implementation.",
            "Full-prefix batching remains non-equivalent and is not qualified.",
            "No established layer identity, semantic interpretation or predictive security capability."]}

class Tests(unittest.TestCase):
    def test_uniform(self):
        k,h,p=summary([0.,0.,0.,0.])
        self.assertEqual(k,0);self.assertAlmostEqual(h,math.log(4));self.assertAlmostEqual(p,.25)
    def test_shift(self):
        self.assertEqual(summary([1.,2.]),summary([1001.,1002.]))
    def test_equal(self):
        self.assertEqual(compare([1.,2.],[1.,2.]),(True,True,0.))
    def test_distinct(self):
        self.assertEqual(compare([1.,2.],[1.,3.]),(False,False,1.))
    def test_bad(self):
        with self.assertRaises(ValueError):compare([float("nan")],[1.])
        with self.assertRaises(ValueError):summary([float("inf")])

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--model",type=pathlib.Path)
    p.add_argument("--receipt",type=pathlib.Path)
    p.add_argument("--self-test",action="store_true")
    a=p.parse_args()
    if a.self_test:unittest.main(argv=["self-test"])
    elif a.model and a.receipt:print(json.dumps(qualify(a.model,a.receipt),indent=2,allow_nan=False))
    else:p.error("model and receipt or self-test required")
