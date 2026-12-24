#!/usr/bin/env python3
"""Bounded research canary: actual logits, separate exact-token representation replay."""
import argparse
import hashlib
import json
import math
import os
import pathlib
import tempfile
import unittest

def sha_file(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda:f.read(1024*1024),b""):
            h.update(block)
    return h.hexdigest()

def vector_metrics(v, prev=None):
    if not v or not all(math.isfinite(x) for x in v):
        raise ValueError("invalid representation")
    n=math.sqrt(math.fsum(x*x for x in v))
    if n==0:
        raise ValueError("zero representation")
    c=None
    if prev is not None:
        if len(v)!=len(prev):
            raise ValueError("width mismatch")
        p=math.sqrt(math.fsum(x*x for x in prev))
        if p==0:
            raise ValueError("zero previous representation")
        c=max(-1.,min(1.,math.fsum(x*y for x,y in zip(v,prev))/(n*p)))
    return {"rms":n/math.sqrt(len(v)),"cosine":c}

def distribution(logits):
    import numpy as np
    z=np.asarray(logits,dtype=np.float64)
    if z.ndim!=1 or not len(z) or not np.isfinite(z).all():
        raise ValueError("invalid logits")
    m=float(z.max())
    w=np.exp(z-m)
    s=float(w.sum())
    p=w/s
    h=float(math.log(s)-np.dot(p,z-m))
    k=int(z.argmax())
    if not 0<=h<=math.log(len(z))+1e-8:
        raise ValueError("entropy out of range")
    return {"entropy_nats":h,"argmax_token":k,"argmax_probability":float(p[k]),"vocab_width":len(z)}

def capture(model,out):
    import numpy as np
    import llama_cpp as lc
    if lc.__version__!="0.3.38":
        raise ValueError("unqualified binding version")
    if out.exists():
        raise FileExistsError(out)
    with model.open("rb") as f:
        if f.read(4)!=b"GGUF":
            raise ValueError("expected GGUF")
    before=sha_file(model)
    kwargs=dict(model_path=str(model),n_ctx=128,n_batch=64,n_ubatch=64,n_threads=2,
        n_threads_batch=2,n_gpu_layers=0,use_mmap=True,verbose=False,seed=19)
    prompts=("what is 5+7?","what is 5+7?","what is 4+9?")
    records=[]
    ll=lc.Llama(**kwargs,logits_all=True,embedding=False)
    try:
        for prompt in prompts:
            ll.reset()
            prefix=list(ll.tokenize(prompt.encode(),add_bos=True,special=False))
            if not prefix or len(prefix)+16>128:
                raise ValueError("invalid prefix")
            ll.eval(prefix)
            observations=[]
            for step in range(16):
                row=ll.scores[ll.n_tokens-1]
                if len(row)!=ll.n_vocab():
                    raise ValueError("logit width mismatch")
                m=distribution(row)
                token=m["argmax_token"]
                # EOS or cap; not an instruction-tuned chat template.
                observations.append({"index":step,"context_length":ll.n_tokens,**m,"selected_token":token})
                if token==ll.token_eos():
                    break
                if step<15:
                    ll.eval([token])
            records.append({"prompt":prompt,"prefix_token_ids":prefix,"observations":observations})
    finally:
        ll.close()
    # A separate context is intentionally used: vectors are replay measurements,
    # not simultaneous live-generation instrumentation.
    ll=lc.Llama(**kwargs,embedding=True,logits_all=False,
        pooling_type=lc.LLAMA_POOLING_TYPE_NONE,attention_type=lc.LLAMA_ATTENTION_TYPE_CAUSAL)
    try:
        if ll.pooling_type()!=lc.LLAMA_POOLING_TYPE_NONE:
            raise ValueError("unexpected pooling")
        width=ll.n_embd()
        if not 0<width<=32768:
            raise ValueError("unexpected embedding width")
        for rec in records:
            ll.reset()
            ll.eval(rec["prefix_token_ids"])
            prev=None
            for i,obs in enumerate(rec["observations"]):
                if ll.n_tokens!=obs["context_length"]:
                    raise ValueError("replay position mismatch")
                ptr=lc.llama_get_embeddings_ith(ll._ctx.ctx,-1)
                if not ptr:
                    raise RuntimeError("embedding accessor unavailable")
                v=[float(x) for x in ptr[:width]]
                obs["replay_metrics"]=vector_metrics(v,prev)
                obs["replay_vector"]=v
                prev=v
                if i+1<len(rec["observations"]):
                    ll.eval([obs["selected_token"]])
    finally:
        ll.close()
    if sha_file(model)!=before:
        raise RuntimeError("model file changed")
    a,b=records[:2]
    counts=len(a["observations"])
    same_tokens=[o["selected_token"] for o in a["observations"]]==[o["selected_token"] for o in b["observations"]]
    if not same_tokens:
        raise RuntimeError("repeat token sequence mismatch; no qualified receipt")
    vectors_equal=sum(np.allclose(x["replay_vector"],y["replay_vector"],rtol=1e-5,atol=1e-6) for x,y in zip(a["observations"],b["observations"]))
    receipt={"schema":"evercraft.gguf-logit-replay-canary.v1","model_file_sha256":before,
        "binding":lc.__version__,"numpy":np.__version__,"runs":records,"replay_width":width,
        "same_token_sequence":same_tokens,"repeat_vector_matches":int(vectors_equal),"repeat_pairs":counts,
        "limits":["Raw greedy prompt, not Ollama chat template.","Replay vectors from unpooled causal output accessor, not independently verified layer identity.",
        "Separate execution contexts; no simultaneous hidden-state measurement or semantic decoding.","EOS/cap only; other end-of-generation tokens not classified."]}
    fd,tmp=tempfile.mkstemp(prefix=".trace-",dir=out.parent)
    try:
        with os.fdopen(fd,"w") as f:
            json.dump(receipt,f,allow_nan=False)
            f.flush();os.fsync(f.fileno())
        os.link(tmp,out)
    finally:
        os.unlink(tmp)
    print(json.dumps({"runs":len(records),"actual_logit_observations":sum(len(r["observations"]) for r in records),
        "replay_vectors":sum(len(r["observations"]) for r in records),"replay_width":width,
        "repeat_token_sequence_matches":same_tokens,"repeat_vector_matches":int(vectors_equal),"repeat_pairs":counts,
        "model_file_sha256":before,"receipt_sha256":sha_file(out)},indent=2))

class Tests(unittest.TestCase):
    def test_rms_cosine(self):
        self.assertAlmostEqual(vector_metrics([3.,4.],[3.,4.])["cosine"],1.)
        self.assertAlmostEqual(vector_metrics([3.,4.])["rms"],5/math.sqrt(2))
    def test_invalid(self):
        for v in ([],[float("nan")],[0.]):
            with self.assertRaises(ValueError):vector_metrics(v)
    def test_width(self):
        with self.assertRaises(ValueError):vector_metrics([1.],[1.,2.])
    def test_entropy(self):
        r=distribution([0.,0.,0.,0.])
        self.assertAlmostEqual(r["entropy_nats"],math.log(4))
        self.assertAlmostEqual(r["argmax_probability"],.25)
    def test_stable(self):
        self.assertAlmostEqual(distribution([1000.,1000.])["entropy_nats"],math.log(2))
    def test_bad_logits(self):
        with self.assertRaises(ValueError):distribution([float("nan")])

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--model",type=pathlib.Path)
    p.add_argument("--out",type=pathlib.Path)
    args=p.parse_args()
    if args.self_test:unittest.main(argv=["self-test"])
    elif args.model and args.out:capture(args.model,args.out)
    else:p.error("model/out or self-test required")
