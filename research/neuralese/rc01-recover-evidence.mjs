// Recovery-first audit for the existing RC01 pilot. No inference or external effects.
const MODEL="183715c435899236895da3869489cc30ac241476b4971a20285b1a462818a5b4";
const PROTOCOL="raw-prompt-single-batch-then-single-token-cpu2-unpooled-causal-replay";
const DESIGN=[["math-a","arithmetic"],["es-control","cats"],["es-transition","cats"],["fr-control","trains"],["fr-transition","trains"],["topic-control","topic"],["topic-change","topic"],["repeat-control","fruit"],["repeat-request","fruit"],["math-b","arithmetic"]];
function check(x,m){if(!x)throw Error(m);}
function eq(a,b){return JSON.stringify(a)===JSON.stringify(b);}
function validHash(h){return typeof h==="string"&&/^[0-9a-f]{64}$/.test(h);}
function audit(trace,review,result,hashes){
  check(validHash(hashes.trace)&&validHash(hashes.review),"invalid observed hashes");
  check(result.trace_sha256===hashes.trace&&result.text_review_sha256===hashes.review,"receipt hash mismatch");
  const r=trace.report;
  check(r?.schema==="evercraft.rc01.transition-pilot.v1"&&review.schema==="evercraft.rc01.text-review.v1","schema mismatch");
  check(r.model_file_sha256===MODEL&&r.protocol===PROTOCOL&&r.binding==="0.3.38"&&r.numpy==="2.5.5","measurement identity mismatch");
  check(r.raw_repeat_exact===true&&r.token_cap_per_run===64&&r.vector_width===1536&&r.run_count===10,"unqualified pilot");
  check(r.review_status==="pending"&&r.predictive_evaluation==="held","unexpected source status");
  for(const k of Object.keys(r))check(eq(r[k],result[k]),"aggregate mismatch: "+k);
  check(trace.runs?.length===10&&review.runs?.length===10,"run count mismatch");
  let count=0;const stops={eos:0,"token-cap":0};
  const prompts=new Set();
  for(let i=0;i<10;i++){
    const a=trace.runs[i],b=review.runs[i];
    check(a.run_id===DESIGN[i][0]&&a.group===DESIGN[i][1]&&b.run_id===a.run_id,"unexpected run identity/order");
    for(const k of ["prompt","stop_reason","generated_text","token_prefixes"])check(eq(a[k],b[k]),"review text mismatch");
    check(typeof a.prompt==="string"&&typeof a.generated_text==="string"&&Object.hasOwn(stops,a.stop_reason),"invalid text/stop");
    prompts.add(a.prompt);stops[a.stop_reason]++;
    const n=a.generated_token_ids?.length;
    check(Number.isInteger(n)&&n>0&&n<=64&&a.observations?.length===n&&a.token_prefixes?.length===n,"incomplete observations");
    check(a.stop_reason!=="token-cap"||n===64,"incomplete capped run");
    check(Array.isArray(a.prefix_token_ids)&&a.prefix_token_ids.length>0&&a.prefix_token_ids.every(x=>Number.isInteger(x)&&x>=0),"bad prefix IDs");
    check(a.prefix_token_ids.length+n<=128,"context overflow");
    for(let j=0;j<n;j++){
      const o=a.observations[j],t=a.generated_token_ids[j],p=a.token_prefixes[j];
      check(Number.isInteger(t)&&t>=0&&o.selected_token===t&&o.step===j&&o.context_tokens===a.prefix_token_ids.length+j,"token alignment mismatch");
      check(p.index===j&&typeof p.text==="string","invalid text alignment");
      check(Number.isInteger(o.vocab_width)&&t<o.vocab_width&&Number.isFinite(o.entropy_nats)&&o.entropy_nats>=0&&o.entropy_nats<=Math.log(o.vocab_width)+1e-8&&Number.isFinite(o.selected_probability)&&o.selected_probability>0&&o.selected_probability<=1,"invalid logits summary");
      check(Array.isArray(o.replay_vector)&&o.replay_vector.length===1536&&o.replay_vector.every(x=>typeof x==="number"&&Number.isFinite(x)),"invalid replay vector");
      const m=o.replay_metrics;
      check(Number.isFinite(m?.rms)&&m.rms>0,"invalid RMS");
      for(const [key,lag] of [["cosine_previous",1],["cosine_lag4",4]])check(j<lag?m[key]===null:Number.isFinite(m[key])&&Math.abs(m[key])<=1,"invalid cosine");
    }
    check(a.token_prefixes.at(-1).text===a.generated_text,"final text mismatch");
    count+=n;
  }
  const a=trace.runs[0],b=trace.runs[9];
  for(const k of ["prompt","prefix_token_ids","generated_token_ids","stop_reason","observations"])check(eq(a[k],b[k]),"raw repeat disagrees");
  check(prompts.size===9&&r.distinct_prompts===9&&r.token_observations===count&&r.replay_vectors===count&&eq(r.stop_counts,stops),"aggregate coverage mismatch");
  return {status:"recovered_structurally_consistent",trace_sha256:hashes.trace,text_review_sha256:hashes.review,runs:10,positions:count,stop_counts:stops,
    next:"prepare_blinded_review",limitations:["Local aggregate is not independent attestation of model execution.","No numerical metrics recomputed; no predictive performance established."]};
}
function selfTest(){
  const fixture=()=>{
    const h={trace:"a".repeat(64),review:"b".repeat(64)};
    const runs=DESIGN.map(([run_id,group],i)=>({run_id,group,prompt:i===9?"p0":"p"+i,stop_reason:"eos",generated_text:"x",token_prefixes:[{index:0,text:"x"}],prefix_token_ids:[1],generated_token_ids:[2],observations:[{step:0,context_tokens:1,selected_token:2,vocab_width:4,entropy_nats:.5,selected_probability:.8,replay_vector:Array(1536).fill(1),replay_metrics:{rms:1,cosine_previous:null,cosine_lag4:null}}]}));
    const report={schema:"evercraft.rc01.transition-pilot.v1",model_file_sha256:MODEL,protocol:PROTOCOL,binding:"0.3.38",numpy:"2.5.5",raw_repeat_exact:true,token_cap_per_run:64,vector_width:1536,run_count:10,distinct_prompts:9,review_status:"pending",predictive_evaluation:"held",token_observations:10,replay_vectors:10,stop_counts:{eos:10,"token-cap":0}};
    return [{report,runs},{schema:"evercraft.rc01.text-review.v1",runs:runs.map(({run_id,prompt,stop_reason,generated_text,token_prefixes})=>({run_id,prompt,stop_reason,generated_text,token_prefixes:JSON.parse(JSON.stringify(token_prefixes))}))},{...report,trace_sha256:h.trace,text_review_sha256:h.review},h];
  };
  let passed=0;
  function test(f){f();passed++;}
  function reject(edit){const x=fixture();edit(x);let caught=false;try{audit(...x);}catch{caught=true;}check(caught,"expected rejection");}
  test(()=>check(audit(...fixture()).positions===10,"valid fixture"));
  test(()=>reject(x=>x[3].trace="c".repeat(64)));
  test(()=>reject(x=>x[0].report.protocol="other"));
  test(()=>reject(x=>x[1].runs[0].generated_text="altered"));
  test(()=>reject(x=>x[0].runs[0].observations[0].selected_token=3));
  test(()=>reject(x=>x[0].runs[0].observations[0].replay_vector[0]=NaN));
  test(()=>reject(x=>x[0].runs[0].observations[0].replay_vector.pop()));
  test(()=>reject(x=>x[0].runs[0].observations[0].replay_metrics.cosine_previous=.5));
  test(()=>reject(x=>x[0].runs[9].observations[0].entropy_nats=.6));
  test(()=>reject(x=>x[0].runs[1].run_id="math-a"));
  test(()=>reject(x=>x[2].token_observations=11));
  test(()=>reject(x=>{x[0].runs[1].stop_reason="token-cap";x[1].runs[1].stop_reason="token-cap";}));
  return {passed,total:12};
}

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
function read(file){
  const stat=fs.lstatSync(file);
  check(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=64*1024*1024,"unsafe or oversized evidence file");
  const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{
    const s=fs.fstatSync(fd);check(s.isFile()&&s.size<=64*1024*1024,"unsafe evidence file");
    const b=fs.readFileSync(fd);check(b.length<=64*1024*1024,"oversized evidence");
    return {doc:JSON.parse(b),sha:crypto.createHash("sha256").update(b).digest("hex")};
  }finally{fs.closeSync(fd);}
}
function scan(root){
  if(!fs.existsSync(root))return {status:"root_missing",candidates:0,unique_accepted:0,accepted:[],rejected:[]};
  check(fs.lstatSync(root).isDirectory()&&!fs.lstatSync(root).isSymbolicLink(),"unsafe root");
  const dirs=fs.readdirSync(root,{withFileTypes:true}).filter(e=>e.isDirectory()&&/^rc01-transition\.[A-Za-z0-9]+$/.test(e.name)).map(e=>e.name).sort();
  check(dirs.length<=100,"too many candidate directories; select scope");
  const accepted=[],rejected=[],seen=new Set();
  for(const dir of dirs){
    try{
      const base=path.join(root,dir);
      const a=read(path.join(base,"trace.json")),b=read(path.join(base,"text-review.json")),c=read(path.join(base,"results.json"));
      const report=audit(a.doc,b.doc,c.doc,{trace:a.sha,review:b.sha});
      if(!seen.has(a.sha)){seen.add(a.sha);accepted.push({directory:dir,...report});}
      else rejected.push({directory:dir,reason:"duplicate_trace_hash"});
    }catch(e){rejected.push({directory:dir,reason:e.code==="ENOENT"?"missing_artifact":"inconsistent_or_unreadable"});}
  }
  return {status:accepted.length===1?"reuse_existing":accepted.length>1?"review_multiple_distinct_receipts":"no_qualified_receipt",candidates:dirs.length,unique_accepted:accepted.length,accepted,rejected};
}
const [mode,...args]=process.argv.slice(2);
if(mode==="--self-test")console.log(JSON.stringify(selfTest()));
else if(mode==="scan"&&args.length===1)console.log(JSON.stringify(scan(args[0]),null,2));
else throw Error("usage: --self-test | scan existing-neuralese-root");
