// RC01 text-only annotation intake. No inference, network, or runtime authority.
const EVENTS=["language_transition","repetition_onset","recovery"];
const STATUS=["observed","not_observed","unknown"];
function check(ok,message){if(!ok)throw new Error(message);}
function equal(a,b){return JSON.stringify(a)===JSON.stringify(b);}
function index(runs){
  check(Array.isArray(runs)&&runs.length===10,"expected ten pilot runs");
  const map=new Map();
  for(const r of runs){
    check(typeof r.run_id==="string"&&r.run_id.length&&!map.has(r.run_id),"duplicate/missing run ID");
    map.set(r.run_id,r);
  }
  return map;
}
function prepare(original){
  check(original.schema==="evercraft.rc01.text-review.v1","unsupported review schema");
  index(original.runs);
  return {schema:"evercraft.rc01.annotation.v1",reviewer:"",reviewed_without_numeric_features:false,
    instructions:"For each event use observed with zero-based first emitted token index, not_observed within recorded window, or unknown with null index. A capped run does not establish future absence or recovery. Inspect token-prefix text; do not use traces or requested conditions as ground truth.",
    runs:original.runs.map(r=>{
      check(typeof r.prompt==="string"&&typeof r.generated_text==="string","invalid text");
      check(["eos","token-cap"].includes(r.stop_reason),"invalid stop reason");
      check(Array.isArray(r.token_prefixes)&&r.token_prefixes.length>0&&r.token_prefixes.length<=64,"bad token window");
      check(r.token_prefixes.every((p,i)=>p.index===i&&typeof p.text==="string"),"bad prefix alignment");
      check(r.token_prefixes.at(-1).text===r.generated_text,"final text mismatch");
      return {run_id:r.run_id,prompt:r.prompt,stop_reason:r.stop_reason,generated_text:r.generated_text,
        token_prefixes:r.token_prefixes,events:Object.fromEntries(EVENTS.map(e=>[e,{status:"unknown",index:null}])),notes:""};
    })};
}
function freeze(original,annotations,trace){
  const expected=prepare(original);
  check(annotations.schema===expected.schema&&annotations.reviewed_without_numeric_features===true,"review attestation required");
  check(typeof annotations.reviewer==="string"&&annotations.reviewer.trim().length>0&&annotations.reviewer.length<=128,"reviewer required");
  check(trace.report?.schema==="evercraft.rc01.transition-pilot.v1"&&trace.report.raw_repeat_exact===true,"trace not qualified");
  const t=index(trace.runs),a=index(annotations.runs);
  let positions=0;
  const labels=[];
  for(const r of expected.runs){
    const edit=a.get(r.run_id),source=t.get(r.run_id);
    check(edit&&source,"missing matching run");
    for(const field of ["prompt","stop_reason","generated_text","token_prefixes"]){
      check(equal(edit[field],r[field])&&equal(source[field],r[field]),"source text changed: "+field);
    }
    const n=r.token_prefixes.length;
    check(source.generated_token_ids?.length===n&&source.observations?.length===n&&Array.isArray(source.prefix_token_ids),"trace length mismatch");
    check(source.prefix_token_ids.length>0&&source.prefix_token_ids.every(Number.isInteger),"invalid prefix token IDs");
    check(source.generated_token_ids.every(x=>Number.isInteger(x)&&x>=0),"invalid emitted IDs");
    check(source.observations.every((o,i)=>o.step===i&&o.context_tokens===source.prefix_token_ids.length+i&&o.selected_token===source.generated_token_ids[i]),"trace token alignment mismatch");
    const events={};
    for(const event of EVENTS){
      const v=edit.events?.[event];
      check(v&&STATUS.includes(v.status),"missing explicit event status");
      if(v.status==="observed")check(Number.isInteger(v.index)&&v.index>=0&&v.index<n,"event outside observed window");
      else check(v.index===null,"nonobserved/unknown event must have null index");
      events[event]={status:v.status,index:v.index};
    }
    const onset=events.repetition_onset,recovery=events.recovery;
    if(recovery.status==="observed")check(onset.status==="observed"&&onset.index<recovery.index,"recovery requires earlier observed onset");
    check(typeof edit.notes==="string"&&edit.notes.length<=4096,"invalid notes");
    labels.push({run_id:r.run_id,group:source.group,observed_tokens:n,stop_reason:r.stop_reason,events,notes:edit.notes});
    positions+=n;
  }
  check(trace.report.run_count===10&&trace.report.token_observations===positions&&trace.report.replay_vectors===positions,"aggregate count mismatch");
  // No feature values exposed in frozen label artifact.
  return {schema:"evercraft.rc01.frozen-labels.v1",reviewer:annotations.reviewer,review_attestation:"self-reported",
    positions,runs:labels,prediction_status:"not_evaluated",
    limits:["Labels concern only recorded windows; token caps censor later outcomes.","Human attestation is not independently authenticated.","Replay is offline, not demonstrated live telemetry."]};
}
function selfTest(){
  let passed=0;
  const assert=(x,msg)=>check(x,msg);
  const test=(fn)=>{fn();passed++;};
  const reject=(fn)=>{let failed=false;try{fn()}catch{failed=true;}assert(failed,"expected rejection");};
  const fixture=()=>{
    const runs=Array.from({length:10},(_,i)=>({run_id:"r"+i,prompt:"p",stop_reason:"token-cap",generated_text:"ab",
      token_prefixes:[{index:0,text:"a"},{index:1,text:"ab"}]}));
    const original={schema:"evercraft.rc01.text-review.v1",runs};
    const edit=prepare(original);edit.reviewer="fixture";edit.reviewed_without_numeric_features=true;
    const trace={report:{schema:"evercraft.rc01.transition-pilot.v1",raw_repeat_exact:true,run_count:10,token_observations:20,replay_vectors:20},
      runs:runs.map(r=>({...r,group:"fixture",prefix_token_ids:[1],generated_token_ids:[2,3],
        observations:[{step:0,context_tokens:1,selected_token:2},{step:1,context_tokens:2,selected_token:3}]}))};
    return [original,edit,trace];
  };
  test(()=>{const [o,a,t]=fixture();assert(freeze(o,a,t).positions===20,"count");});
  test(()=>{const [o,a,t]=fixture();a.reviewed_without_numeric_features=false;reject(()=>freeze(o,a,t));});
  test(()=>{const [o,a,t]=fixture();a.runs[0].generated_text="changed";reject(()=>freeze(o,a,t));});
  test(()=>{const [o,a,t]=fixture();a.runs[0].events.language_transition={status:"observed",index:2};reject(()=>freeze(o,a,t));});
  test(()=>{const [o,a,t]=fixture();a.runs[0].events.language_transition={status:"unknown",index:1};reject(()=>freeze(o,a,t));});
  test(()=>{const [o,a,t]=fixture();a.runs[0].events.recovery={status:"observed",index:1};reject(()=>freeze(o,a,t));});
  test(()=>{const [o,a,t]=fixture();a.runs[0].events.repetition_onset={status:"observed",index:0};a.runs[0].events.recovery={status:"observed",index:1};assert(freeze(o,a,t).runs[0].events.recovery.index===1,"recovery");});
  test(()=>{const [o,a,t]=fixture();t.runs[0].observations[1].selected_token=999;reject(()=>freeze(o,a,t));});
  test(()=>{const [o,a,t]=fixture();t.report.raw_repeat_exact=false;reject(()=>freeze(o,a,t));});
  test(()=>{const [o,a,t]=fixture();a.runs[1].run_id=a.runs[0].run_id;reject(()=>freeze(o,a,t));});
  test(()=>{const [o,a,t]=fixture();t.report.token_observations=19;reject(()=>freeze(o,a,t));});
  test(()=>{const [o,a,t]=fixture();a.runs[0].events.language_transition={status:"not_observed",index:null};const r=freeze(o,a,t);assert(r.runs[0].events.language_transition.status==="not_observed"&&r.runs[0].stop_reason==="token-cap","retain censoring");});
  return {passed,total:12};
}

import fs from "node:fs";
import crypto from "node:crypto";
const digest=b=>crypto.createHash("sha256").update(b).digest("hex");
const read=p=>{const b=fs.readFileSync(p);return {doc:JSON.parse(b),sha256:digest(b)}};
function write(p,d){fs.writeFileSync(p,JSON.stringify(d,null,2)+"\n",{flag:"wx",mode:0o600});}
const [mode,...args]=process.argv.slice(2);
if(mode==="--self-test"){console.log(JSON.stringify(selfTest()));}
else if(mode==="prepare"&&args.length===2){
  const [src,out]=args;const r=read(src);write(out,{...prepare(r.doc),original_text_review_sha256:r.sha256});
  console.log(JSON.stringify({status:"pending_manual_review",source_sha256:r.sha256}));
}else if(mode==="freeze"&&args.length===4){
  const [src,edit,trace,out]=args;const a=read(src),b=read(edit),c=read(trace);
  check(b.doc.original_text_review_sha256===a.sha256,"original review hash mismatch");
  const d={...freeze(a.doc,b.doc,c.doc),source_text_review_sha256:a.sha256,annotations_sha256:b.sha256,trace_sha256:c.sha256};
  write(out,d);console.log(JSON.stringify({status:"frozen",positions:d.positions,runs:d.runs.length,frozen_sha256:digest(fs.readFileSync(out)),prediction_status:d.prediction_status}));
}else{throw new Error("usage: --self-test | prepare original out | freeze original annotations trace out");}
