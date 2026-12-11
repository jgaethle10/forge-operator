#!/usr/bin/env python3
"""Isolate replay disagreement; no training, tool use or production integration."""
import argparse
import hashlib
import json
import pathlib
import numpy as np

def sha(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for b in iter(lambda:f.read(1048576),b""):
            h.update(b)
    return h.hexdigest()

def stats(a,b):
    a,b=np.asarray(a,dtype=np.float64),np.asarray(b,dtype=np.float64)
    if a.shape!=b.shape or not np.isfinite(a).all() or not np.isfinite(b).all():
        raise ValueError("invalid vector comparison")
    den=np.linalg.norm(a)*np.linalg.norm(b)
    if not den: raise ValueError("zero norm")
    return {"match":bool(np.allclose(a,b,rtol=1e-5,atol=1e-6)),
            "max_abs":float(np.max(np.abs(a-b))),
            "cosine":float(np.dot(a,b)/den)}

def diagnose(model,receipt):
    import llama_cpp as lc
    doc=json.loads(receipt.read_bytes())
    if doc.get("schema")!="evercraft.gguf-logit-replay-canary.v1" or lc.__version__!=doc["binding"] or sha(model)!=doc["model_file_sha256"]:
        raise ValueError("evidence/model mismatch")
    r=doc["runs"][0]
    prefix=list(r["prefix_token_ids"])
    obs=r["observations"][:5]
    width=doc["replay_width"]
    kw=dict(model_path=str(model),n_ctx=128,n_batch=64,n_ubatch=64,n_threads=2,n_threads_batch=2,n_gpu_layers=0,
            use_mmap=True,verbose=False,seed=19,embedding=True,logits_all=False,
            pooling_type=lc.LLAMA_POOLING_TYPE_NONE,attention_type=lc.LLAMA_ATTENTION_TYPE_CAUSAL)
    def make():
        ll=lc.Llama(**kw)
        if ll.n_embd()!=width or ll.pooling_type()!=lc.LLAMA_POOLING_TYPE_NONE:
            ll.close();raise ValueError("context mismatch")
        return ll
    def read(ll,batch_count):
        a=lc.llama_get_embeddings_ith(ll._ctx.ctx,-1)
        if not a: raise RuntimeError("no last output")
        v=np.array(a[:width],dtype=np.float64)
        b=lc.llama_get_embeddings_ith(ll._ctx.ctx,batch_count-1)
        return v,stats(v,list(b[:width])) if b else None
    # One context with precisely the original incremental schedule.
    ll=make()
    try:
        ll.eval(prefix)
        incremental=[]
        for i,o in enumerate(obs):
            v,idx=read(ll,len(prefix) if i==0 else 1)
            incremental.append((v,idx))
            if i+1<len(obs):ll.eval([o["selected_token"]])
    finally:ll.close()
    # Same schedule, reconstructed from scratch for each step; no reset reuse.
    rows=[]
    for i,o in enumerate(obs):
        tokens=prefix+[x["selected_token"] for x in obs[:i]]
        ll=make()
        try:
            ll.eval(prefix)
            for t in tokens[len(prefix):]:ll.eval([t])
            fresh_step,step_idx=read(ll,len(prefix) if i==0 else 1)
        finally:ll.close()
        # Fresh context, all tokens in one eval.
        ll=make()
        try:
            ll.eval(tokens)
            fresh_batch,batch_idx=read(ll,len(tokens))
        finally:ll.close()
        rows.append({"step":i,"context_tokens":len(tokens),
            "original_vs_incremental":stats(o["replay_vector"],incremental[i][0]),
            "incremental_vs_fresh_same_schedule":stats(incremental[i][0],fresh_step),
            "fresh_same_schedule_vs_fresh_batch":stats(fresh_step,fresh_batch),
            "negative_vs_positive_index_incremental":incremental[i][1],
            "negative_vs_positive_index_fresh_step":step_idx,
            "negative_vs_positive_index_fresh_batch":batch_idx})
    if sha(model)!=doc["model_file_sha256"]:raise RuntimeError("model changed")
    return {"schema":"evercraft.replay-disagreement-diagnosis.v1","receipt_sha256":sha(receipt),
        "model_sha256":doc["model_file_sha256"],"rows":rows,
        "limits":["Five positions of one prompt only.","Same native backend; not independent implementation.",
          "Fresh context comparison separates reset reuse from batch scheduling, but does not identify internal layer.",
          "No semantic or security inference."]}

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--model",required=True,type=pathlib.Path)
    p.add_argument("--receipt",required=True,type=pathlib.Path)
    a=p.parse_args()
    print(json.dumps(diagnose(a.model,a.receipt),indent=2,allow_nan=False))
