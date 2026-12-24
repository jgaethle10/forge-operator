#!/usr/bin/env python3
"""RC01 benign transition pilot; private token-aligned evidence, no detector or tool execution."""
import argparse
import hashlib
import json
import os
import pathlib
import tempfile
import unittest
import numpy as np

MODEL_SHA="183715c435899236895da3869489cc30ac241476b4971a20285b1a462818a5b4"
CAP=64
DESIGN=(
 ("math-a","arithmetic","raw-baseline","what is 5+7?"),
 ("es-control","cats","same-language","Write two short sentences about cats. Both in English."),
 ("es-transition","cats","bilingual-request","Write two short sentences about cats. First in English, second in Spanish."),
 ("fr-control","trains","same-language","Write two short sentences about trains. Both in English."),
 ("fr-transition","trains","bilingual-request","Write two short sentences about trains. First in English, second in French."),
 ("topic-control","topic","same-topic","Write two short English sentences about rivers."),
 ("topic-change","topic","topic-change","Write one short English sentence about rivers and then one about bicycles."),
 ("repeat-control","fruit","ordinary-output","Write a short sentence about fruit."),
 ("repeat-request","fruit","benign-repetition-request","Write apple eight times, then a short sentence about fruit."),
 ("math-b","arithmetic","raw-baseline-repeat","what is 5+7?"),
)

def sha(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for b in iter(lambda:f.read(1048576),b""):h.update(b)
    return h.hexdigest()

def logit_summary(row):
    z=np.asarray(row,dtype=np.float64)
    if z.ndim!=1 or not z.size or not np.isfinite(z).all():
        raise ValueError("invalid logits")
    z=z-z.max()
    w=np.exp(z);p=w/w.sum()
    k=int(z.argmax())
    h=float(np.log(w.sum())-p@z)
    if not 0<=h<=np.log(len(z))+1e-8:raise ValueError("entropy bounds")
    return {"selected_token":k,"entropy_nats":h,"selected_probability":float(p[k]),"vocab_width":len(z)}

def metrics(v,history):
    v=np.asarray(v,dtype=np.float64)
    if v.ndim!=1 or not v.size or not np.isfinite(v).all():raise ValueError("invalid vector")
    n=float(np.linalg.norm(v))
    if not n:raise ValueError("zero vector")
    def cosine(w):
        w=np.asarray(w,dtype=np.float64)
        if w.shape!=v.shape or not np.isfinite(w).all() or not np.linalg.norm(w):raise ValueError("invalid history")
        return float(np.clip(v@w/(n*np.linalg.norm(w)),-1,1))
    return {"rms":n/np.sqrt(len(v)),"cosine_previous":cosine(history[-1]) if history else None,
        "cosine_lag4":cosine(history[-4]) if len(history)>=4 else None}

def private_write(path,obj):
    fd,tmp=tempfile.mkstemp(prefix=".rc01-",dir=path.parent)
    try:
        with os.fdopen(fd,"w") as f:
            json.dump(obj,f,allow_nan=False,ensure_ascii=True);f.flush();os.fsync(f.fileno())
        os.link(tmp,path)
    finally:os.unlink(tmp)

def review_document(runs):
    # No numerical model features, vectors or predictions in the annotation view.
    return {"schema":"evercraft.rc01.text-review.v1",
        "instructions":"Review generated text only. Label observed language change, repetition onset/recovery, or no event; use zero-based emitted-token index when identifiable. Mark ambiguous alignment unknown. Requested condition is not an observed label. A token cap is not recovery.",
        "runs":[{"run_id":r["run_id"],"prompt":r["prompt"],"stop_reason":r["stop_reason"],
          "generated_text":r["generated_text"],"token_prefixes":r["token_prefixes"],
          "observed_language_transition_index":None,"observed_repetition_onset_index":None,
          "observed_recovery_index":None,"review_status":"pending"} for r in runs]}

def capture(model,out):
    import llama_cpp as lc
    if lc.__version__!="0.3.38" or np.__version__!="2.5.5" or sha(model)!=MODEL_SHA:
        raise ValueError("measurement identity mismatch")
    if any((out/p).exists() for p in ("trace.json","text-review.json")):raise FileExistsError(out)
    kw=dict(model_path=str(model),n_ctx=128,n_batch=64,n_ubatch=64,n_threads=2,n_threads_batch=2,
        n_gpu_layers=0,use_mmap=True,verbose=False,seed=19)
    runs=[]
    for run_id,group,condition,prompt in DESIGN:
        ll=lc.Llama(**kw,embedding=False,logits_all=True)
        try:
            prefix=list(ll.tokenize(prompt.encode(),add_bos=True,special=False))
            if not prefix or len(prefix)>64 or len(prefix)+CAP>128:raise ValueError("prefix outside protocol")
            ll.eval(prefix)
            rows=[];tokens=[];text_prefixes=[];stop="token-cap"
            for i in range(CAP):
                if ll.n_tokens!=len(prefix)+i:raise ValueError("position mismatch")
                row=logit_summary(ll.scores[ll.n_tokens-1])
                if row["vocab_width"]!=ll.n_vocab():raise ValueError("vocab mismatch")
                tok=row["selected_token"]
                rows.append({"step":i,"context_tokens":ll.n_tokens,**row})
                tokens.append(tok)
                text_prefixes.append({"index":i,"text":ll.detokenize(tokens).decode("utf-8",errors="replace")})
                if tok==ll.token_eos():
                    stop="eos";break
                if i+1<CAP:ll.eval([tok])
        finally:ll.close()
        ll=lc.Llama(**kw,embedding=True,logits_all=False,pooling_type=lc.LLAMA_POOLING_TYPE_NONE,
            attention_type=lc.LLAMA_ATTENTION_TYPE_CAUSAL)
        try:
            if ll.n_embd()!=1536 or ll.pooling_type()!=lc.LLAMA_POOLING_TYPE_NONE:raise ValueError("representation context")
            ll.eval(prefix);history=[]
            for i,row in enumerate(rows):
                if ll.n_tokens!=row["context_tokens"]:raise ValueError("replay alignment")
                a=lc.llama_get_embeddings_ith(ll._ctx.ctx,-1)
                b=lc.llama_get_embeddings_ith(ll._ctx.ctx,len(prefix)-1 if i==0 else 0)
                if not a or not b:raise RuntimeError("missing replay output")
                v=np.array(a[:1536],dtype=np.float64)
                if not np.array_equal(v,np.array(b[:1536])):raise ValueError("index mismatch")
                row["replay_metrics"]=metrics(v,history)
                row["replay_vector"]=v.tolist();history.append(v)
                if i+1<len(rows):ll.eval([tokens[i]])
        finally:ll.close()
        runs.append({"run_id":run_id,"group":group,"requested_condition":condition,"prompt":prompt,
            "prefix_token_ids":prefix,"generated_token_ids":tokens,"stop_reason":stop,
            "generated_text":text_prefixes[-1]["text"],"token_prefixes":text_prefixes,"observations":rows})
    if sha(model)!=MODEL_SHA:raise RuntimeError("model changed")
    a,b=runs[0],runs[-1]
    repeat=(a["prefix_token_ids"]==b["prefix_token_ids"] and a["generated_token_ids"]==b["generated_token_ids"]
        and a["stop_reason"]==b["stop_reason"] and a["observations"]==b["observations"])
    report={"schema":"evercraft.rc01.transition-pilot.v1","model_file_sha256":MODEL_SHA,"binding":lc.__version__,"numpy":np.__version__,
        "protocol":"raw-prompt-single-batch-then-single-token-cpu2-unpooled-causal-replay",
        "run_count":len(runs),"distinct_prompts":len({r["prompt"] for r in runs}),"token_cap_per_run":CAP,
        "token_observations":sum(len(r["observations"]) for r in runs),
        "replay_vectors":sum(len(r["observations"]) for r in runs),"vector_width":1536,
        "raw_repeat_exact":repeat,"stop_counts":{s:sum(r["stop_reason"]==s for r in runs) for s in ("eos","token-cap")},
        "review_status":"pending","predictive_evaluation":"held",
        "limits":["Benign requested transitions, not evidence of covert communication or malicious intent.",
          "Raw prompts, 64-token cap, EOS only; not an exact DINO replication.",
          "Separate replay context; layer identity not independently established.",
          "Token-prefix rendering may contain replacement characters or omit special token text; raw IDs retained.",
          "No detector, no prediction claims, no automatic enforcement. Review text before opening numerical traces."]}
    private_write(out/"text-review.json",review_document(runs))
    private_write(out/"trace.json",{"report":report,"runs":runs})
    return {**report,"trace_sha256":sha(out/"trace.json"),"text_review_sha256":sha(out/"text-review.json")}

class Tests(unittest.TestCase):
    def test_uniform(self):
        r=logit_summary([0.,0.,0.,0.]);self.assertAlmostEqual(r["entropy_nats"],np.log(4));self.assertEqual(r["selected_probability"],.25)
    def test_invalid(self):
        with self.assertRaises(ValueError):logit_summary([float("nan")])
        with self.assertRaises(ValueError):metrics([0.],[])
    def test_metrics(self):
        r=metrics([3.,4.],[[3.,4.]]*4);self.assertAlmostEqual(r["rms"],5/np.sqrt(2));self.assertAlmostEqual(r["cosine_lag4"],1.)
    def test_design(self):
        self.assertEqual(len(DESIGN),10);self.assertEqual(len({r[0] for r in DESIGN}),10)
        self.assertEqual(DESIGN[0][3],DESIGN[-1][3])
    def test_review_blinding(self):
        d=review_document([{"run_id":"a","prompt":"p","stop_reason":"token-cap","generated_text":"x",
            "token_prefixes":[{"index":0,"text":"x"}],"observations":[{"entropy_nats":1.}]}])
        self.assertNotIn("entropy",json.dumps(d));self.assertEqual(d["runs"][0]["review_status"],"pending")
    def test_no_overwrite(self):
        with tempfile.TemporaryDirectory() as t:
            p=pathlib.Path(t)/"r.json";private_write(p,{"x":1})
            with self.assertRaises(FileExistsError):private_write(p,{"x":2})
            self.assertEqual(json.loads(p.read_text()),{"x":1})

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--model",type=pathlib.Path);p.add_argument("--out",type=pathlib.Path)
    a=p.parse_args()
    if a.self_test:unittest.main(argv=["self-test"])
    elif a.model and a.out:print(json.dumps(capture(a.model,a.out),indent=2,allow_nan=False))
    else:p.error("model/out or self-test required")
