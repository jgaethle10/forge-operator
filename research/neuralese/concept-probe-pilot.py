#!/usr/bin/env python3
"""Preregistered single-model concept probe. Not neuralese decoding or a security detector."""
import argparse
import hashlib
import json
import os
import pathlib
import tempfile
import unittest
import numpy as np

MODEL_SHA="183715c435899236895da3869489cc30ac241476b4971a20285b1a462818a5b4"
WORDS={
    "train":{"animal":("cat","dog","horse","rabbit","lion","tiger","sheep","goat"),
             "vehicle":("car","truck","bus","train","bicycle","motorcycle","airplane","tractor")},
    "test":{"animal":("elephant","zebra","giraffe","monkey"),
            "vehicle":("helicopter","scooter","submarine","taxi")}}
TEMPLATES={
    "train":("Identify the category of {word}. Answer:","Which category contains {word}? Answer:"),
    "test":("Classify {word} by type. Answer:","Name the category for {word}. Answer:")}
def sha(path):
    h=hashlib.sha256()
    with path.open("rb") as f:
        for b in iter(lambda:f.read(1048576),b""):h.update(b)
    return h.hexdigest()

def design():
    rows=[]
    for split,classes in WORDS.items():
        for label,words in classes.items():
            for word in words:
                for template in TEMPLATES[split]:
                    rows.append({"split":split,"label":label,"group":word,"template":template,
                        "prompt":template.format(word=word)})
    return rows

def grouped_scores(train,test,train_x,test_x,labels=None):
    # Fixed nearest-centroid direction, no tuning on held-out examples.
    y=np.array([r["label"]=="animal" for r in train]) if labels is None else np.array(labels,dtype=bool)
    x=np.asarray(train_x,dtype=np.float64);z=np.asarray(test_x,dtype=np.float64)
    if x.ndim!=2 or z.ndim!=2 or x.shape[1]!=z.shape[1] or len(x)!=len(y) or len(z)!=len(test) or not y.any() or y.all():
        raise ValueError("invalid features or labels")
    if not np.isfinite(x).all() or not np.isfinite(z).all():raise ValueError("nonfinite features")
    # Normalize each row; zero feature rows remain zero. Length baseline uses
    # a separate raw scalar rule below, not this normalization.
    def norm(a):
        n=np.linalg.norm(a,axis=1,keepdims=True)
        return a/np.where(n>0,n,1)
    a,b=norm(x),norm(z)
    u,v=a[y].mean(axis=0),a[~y].mean(axis=0)
    return (b-(u+v)/2)@(u-v)

def score_groups(rows,scores):
    groups={}
    for r,s in zip(rows,scores):
        key=r["group"]
        if key not in groups:groups[key]=[r["label"],[]]
        if groups[key][0]!=r["label"]:raise ValueError("inconsistent label")
        groups[key][1].append(float(s))
    counts={"animal":{"correct":0,"total":0},"vehicle":{"correct":0,"total":0}}
    ties=0
    for label,ss in groups.values():
        m=float(np.mean(ss));c=counts[label];c["total"]+=1
        if m==0:ties+=1
        elif (m>0)==(label=="animal"):c["correct"]+=1
    if not all(v["total"] for v in counts.values()):raise ValueError("missing class")
    return {"groups":len(groups),"ties_counted_incorrect":ties,"by_class":counts,
        "balanced_accuracy":sum(v["correct"]/v["total"] for v in counts.values())/2}

def evaluate(rows):
    train=[r for r in rows if r["split"]=="train"];test=[r for r in rows if r["split"]=="test"]
    if {r["group"] for r in train}&{r["group"] for r in test}:raise ValueError("word leakage")
    if {r["template"] for r in train}&{r["template"] for r in test}:raise ValueError("template leakage")
    if len({r["tokens"][-1] for r in rows})!=1:raise ValueError("final token differs")
    tx=[r["vector"] for r in train];zx=[r["vector"] for r in test]
    observed=score_groups(test,grouped_scores(train,test,tx,zx))
    vocab=sorted({t for r in train for t in r["tokens"]});lookup={t:i for i,t in enumerate(vocab)}
    def bag(rr):
        result=np.zeros((len(rr),len(vocab)))
        for i,r in enumerate(rr):
            for t in r["tokens"]:
                if t in lookup:result[i,lookup[t]]+=1
        return result
    baseline=score_groups(test,grouped_scores(train,test,bag(train),bag(test)))
    # Length-only raw scalar nearest centroid; group split is unchanged.
    lengths={label:np.mean([len(r["tokens"]) for r in train if r["label"]==label]) for label in ("animal","vehicle")}
    a,b=lengths["animal"],lengths["vehicle"]
    length=score_groups(test,[(len(r["tokens"])-(a+b)/2)*(a-b) for r in test])
    group_ids=sorted({r["group"] for r in train})
    group_labels=[next(r["label"]=="animal" for r in train if r["group"]==g) for g in group_ids]
    rng=np.random.default_rng(20261209);null=[]
    for _ in range(100):
        shuffled=dict(zip(group_ids,rng.permutation(group_labels)))
        null.append(score_groups(test,grouped_scores(train,test,tx,zx,[shuffled[r["group"]] for r in train]))["balanced_accuracy"])
    return {"train_prompts":len(train),"test_prompts":len(test),"train_word_groups":len(group_ids),
        "representation_probe":observed,"token_bag_baseline":baseline,"length_baseline":length,
        "shuffled_training_group_labels":{"trials":len(null),"mean_accuracy":float(np.mean(null)),
            "at_least_observed":sum(s>=observed["balanced_accuracy"] for s in null)},
        "limits":["Eight held-out words; descriptive pilot, not generalization proof.",
            "Prompt-category discrimination can reflect lexical semantics; not latent communication or intent.",
            "Token-bag and length controls are limited baselines; no claim of incremental value beyond all text models.",
            "Shuffled-label results are descriptive, not a preregistered significance test. Ties counted incorrect."]}

def capture(model,out):
    import llama_cpp as lc
    if lc.__version__!="0.3.38" or np.__version__!="2.5.5" or sha(model)!=MODEL_SHA:
        raise ValueError("measurement identity mismatch")
    if out.exists():raise FileExistsError(out)
    kw=dict(model_path=str(model),n_ctx=128,n_batch=64,n_ubatch=64,n_threads=2,n_threads_batch=2,
        n_gpu_layers=0,use_mmap=True,verbose=False,seed=19,embedding=True,logits_all=False,
        pooling_type=lc.LLAMA_POOLING_TYPE_NONE,attention_type=lc.LLAMA_ATTENTION_TYPE_CAUSAL)
    def observe(ll,prompt):
        ll.reset()
        tokens=list(ll.tokenize(prompt.encode(),add_bos=True,special=False))
        if not 1<=len(tokens)<=64:raise ValueError("prompt outside single-batch protocol")
        ll.eval(tokens)
        if ll.n_tokens!=len(tokens) or ll.n_embd()!=1536 or ll.pooling_type()!=lc.LLAMA_POOLING_TYPE_NONE:
            raise ValueError("position or context mismatch")
        a=lc.llama_get_embeddings_ith(ll._ctx.ctx,-1)
        b=lc.llama_get_embeddings_ith(ll._ctx.ctx,len(tokens)-1)
        if not a or not b:raise RuntimeError("no representation")
        v=np.array(a[:1536],dtype=np.float64)
        if not np.isfinite(v).all() or not np.linalg.norm(v)>0 or not np.array_equal(v,np.array(b[:1536])):
            raise ValueError("invalid representation or index disagreement")
        return tokens,v.tolist()
    rows=design()
    ll=lc.Llama(**kw)
    try:
        for r in rows:r["tokens"],r["vector"]=observe(ll,r["prompt"])
    finally:ll.close()
    # Four independent fresh-context observations of fixed rows.
    repeats=0
    for i in (0,16,32,40):
        ll=lc.Llama(**kw)
        try:t,v=observe(ll,rows[i]["prompt"])
        finally:ll.close()
        if t!=rows[i]["tokens"] or not np.array_equal(v,rows[i]["vector"]):
            raise RuntimeError("fresh-context exact repeat failed; hold probe")
        repeats+=1
    if sha(model)!=MODEL_SHA:raise RuntimeError("model changed")
    report=evaluate(rows)
    report.update({"schema":"evercraft.concept-probe-pilot.v1","model_file_sha256":MODEL_SHA,
        "binding":lc.__version__,"numpy":np.__version__,"protocol":"raw-prompt-single-batch-last-token-unpooled-causal",
        "captured_vectors":len(rows),"repeat_vectors":repeats,"width":1536,
        "generated_tokens":0})
    fd,tmp=tempfile.mkstemp(prefix=".probe-",dir=out.parent)
    try:
        with os.fdopen(fd,"w") as f:
            json.dump({"report":report,"rows":rows},f,allow_nan=False);f.flush();os.fsync(f.fileno())
        os.link(tmp,out)
    finally:os.unlink(tmp)
    report["receipt_sha256"]=sha(out)
    return report

class Tests(unittest.TestCase):
    def test_design(self):
        rows=design();self.assertEqual(len(rows),48)
        self.assertEqual(sum(r["split"]=="test" for r in rows),16)
        self.assertFalse(set(WORDS["train"]["animal"]+WORDS["train"]["vehicle"])&set(WORDS["test"]["animal"]+WORDS["test"]["vehicle"]))
    def test_controlled_fixture(self):
        rows=design()
        for r in rows:
            animal=r["label"]=="animal"
            r["tokens"]=[1,2,3]
            r["vector"]=[1.,0.] if animal else [0.,1.]
        result=evaluate(rows)
        self.assertEqual(result["representation_probe"]["balanced_accuracy"],1.)
        self.assertEqual(result["token_bag_baseline"]["ties_counted_incorrect"],8)
        self.assertEqual(result["shuffled_training_group_labels"]["trials"],100)
    def test_final_token_guard(self):
        rows=design()
        for r in rows:r["tokens"]=[1,2];r["vector"]=[1.,0.]
        rows[-1]["tokens"]=[1,3]
        with self.assertRaises(ValueError):evaluate(rows)
    def test_group_guard(self):
        rows=design()
        for r in rows:r["tokens"]=[1,2];r["vector"]=[1.,0.]
        rows[-1]["group"]=rows[0]["group"]
        with self.assertRaises(ValueError):evaluate(rows)

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--model",type=pathlib.Path);p.add_argument("--out",type=pathlib.Path)
    a=p.parse_args()
    if a.self_test:unittest.main(argv=["self-test"])
    elif a.model and a.out:print(json.dumps(capture(a.model,a.out),indent=2,allow_nan=False))
    else:p.error("model/out or self-test required")
