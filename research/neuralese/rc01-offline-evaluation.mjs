// RC01 preregistered offline evaluation. Not a deployed detector.
const EVENT="language_transition", H=4, MIN_GROUPS=3;
const SPLIT={cats:"train",topic:"train",fruit:"train",trains:"test",arithmetic:"test"};
function ok(x,m){if(!x)throw Error(m);}
function finite(x){return typeof x==="number"&&Number.isFinite(x);}
function features(run,t){
  // At decision t only tokens 0..t-1 and their earlier observations are available.
  ok(Number.isInteger(t)&&t>=4&&t<=run.observations.length,"invalid decision");
  const history=run.observations.slice(t-4,t);
  const x=history.map((o,i)=>{
    ok(o.step===t-4+i,"misaligned observation");
    const m=o.replay_metrics;
    ok(finite(o.entropy_nats)&&o.entropy_nats>=0&&finite(m?.rms)&&m.rms>0,"invalid feature");
    return [o.entropy_nats,m.rms];
  });
  const last=history[3].replay_metrics;
  ok(finite(last.cosine_previous)&&Math.abs(last.cosine_previous)<=1,"invalid cosine");
  const ids=run.generated_token_ids.slice(t-4,t);
  ok(ids.length===4&&ids.every(i=>Number.isInteger(i)&&i>=0),"invalid token history");
  const repeats=ids.slice(1).filter((v,i)=>v===ids[i]).length/3;
  return {representation:[x[3][0],x[3][1],last.cosine_previous,x[3][0]-x[0][0],x[3][1]-x[0][1]],
    history:[t,repeats],time:[t]};
}
function windows(run,label){
  const n=run.generated_token_ids.length;
  ok(n===run.observations.length&&n===label.observed_tokens&&n>=1&&n<=64,"window length mismatch");
  ok(run.run_id===label.run_id&&run.group===label.group&&run.stop_reason===label.stop_reason,"label linkage mismatch");
  const e=label.events?.[EVENT];
  ok(e&&["observed","not_observed","unknown"].includes(e.status),"invalid event status");
  if(e.status==="unknown"){ok(e.index===null,"unknown index");return {rows:[],reason:"unknown"};}
  const onset=e.status==="observed"?e.index:null;
  ok(onset===null?e.index===null:Number.isInteger(onset)&&onset>=0&&onset<n,"event index invalid");
  const rows=[];
  for(let t=4;t<=n-H;t++){
    if(onset!==null&&t>onset)break;
    rows.push({run:run.run_id,group:run.group,t,y:Number(onset!==null&&onset>=t&&onset<t+H),x:features(run,t),onset});
  }
  return {rows,reason:rows.length?"eligible":"no_complete_window"};
}
function coverage(rows){
  const pos=new Set(rows.filter(r=>r.y).map(r=>r.group)),neg=new Set(rows.filter(r=>!r.y).map(r=>r.group));
  return {groups:new Set(rows.map(r=>r.group)).size,positive_groups:pos.size,negative_groups:neg.size,windows:rows.length};
}
function fit(rows,key){
  const d=rows[0].x[key].length;
  const by=[rows.filter(r=>r.y===0),rows.filter(r=>r.y===1)];
  ok(by.every(a=>a.length),"missing training class");
  const avg=a=>Array.from({length:d},(_,j)=>a.reduce((s,r)=>s+r.x[key][j],0)/a.length);
  const mean=avg(rows);
  const scale=mean.map((v,j)=>Math.sqrt(rows.reduce((s,r)=>s+(r.x[key][j]-v)**2,0)/rows.length)||1);
  const c=by.map(avg);
  return row=>{
    const dist=v=>v.reduce((s,m,j)=>s+((row.x[key][j]-m)/scale[j])**2,0);
    return dist(c[1])<dist(c[0]); // fixed threshold, ties negative
  };
}
function score(rows,predict){
  let tp=0,fp=0,tn=0,fn=0;
  const events=new Set(),caught=new Set(),runs=new Set(),leads=new Map();
  for(const r of rows){
    const a=predict(r);runs.add(r.run);
    if(r.y)events.add(r.run);
    if(a&&r.y){tp++;caught.add(r.run);leads.set(r.run,Math.max(leads.get(r.run)||0,r.onset-r.t));}
    else if(a)fp++;else if(r.y)fn++;else tn++;
  }
  return {tp,fp,tn,fn,precision:tp+fp?tp/(tp+fp):null,window_recall:tp+fn?tp/(tp+fn):null,
    eligible_event_runs:events.size,event_runs_detected:caught.size,event_runs_missed:events.size-caught.size,
    first_correct_alert_lead_tokens:[...leads.values()].sort((a,b)=>a-b),
    false_alert_windows_per_eligible_run:runs.size?fp/runs.size:null};
}
function evaluate(train,test){
  const tg=new Set(train.map(r=>r.group));
  ok(!test.some(r=>tg.has(r.group)),"group leakage");
  const a=coverage(train),b=coverage(test);
  const ready=[a,b].every(c=>c.positive_groups>=MIN_GROUPS&&c.negative_groups>=MIN_GROUPS);
  if(!ready)return {status:"held_insufficient_independent_groups",train:a,test:b,minimum_positive_and_negative_groups_per_split:MIN_GROUPS,scores:null};
  return {status:"descriptive_offline_evaluation",train:a,test:b,
    scores:Object.fromEntries(["representation","history","time"].map(k=>[k,score(test,fit(train,k))]))};
}
function pilot(trace,frozen){
  ok(trace.report?.schema==="evercraft.rc01.transition-pilot.v1"&&trace.report.raw_repeat_exact===true,"unqualified trace");
  ok(trace.report.model_file_sha256==="183715c435899236895da3869489cc30ac241476b4971a20285b1a462818a5b4"&&trace.report.protocol==="raw-prompt-single-batch-then-single-token-cpu2-unpooled-causal-replay","protocol mismatch");
  ok(frozen.schema==="evercraft.rc01.frozen-labels.v1"&&Array.isArray(frozen.runs)&&frozen.runs.length===10&&trace.runs.length===10,"invalid pilot");
  const labels=new Map(frozen.runs.map(r=>[r.run_id,r]));
  ok(labels.size===10&&new Set(trace.runs.map(r=>r.run_id)).size===10,"duplicate run");
  const train=[],test=[],excluded={unknown:0,no_complete_window:0};
  let positions=0;
  for(const r of trace.runs){
    const label=labels.get(r.run_id);ok(label&&Object.hasOwn(SPLIT,r.group),"unknown run/group");
    positions+=r.generated_token_ids.length;
    const w=windows(r,label);
    if(w.reason!=="eligible")excluded[w.reason]++;
    (SPLIT[r.group]==="train"?train:test).push(...w.rows);
  }
  ok(positions===frozen.positions&&positions===trace.report.token_observations,"count mismatch");
  return {schema:"evercraft.rc01.offline-evaluation.v1",target:EVENT,horizon_tokens:H,excluded_runs:excluded,
    ...evaluate(train,test),limits:["Pilot split fixed by prompt family; the ten-run pilot cannot meet minimum group coverage.",
      "Features use only observations through t-1; no live prediction or neuralese translation demonstrated.",
      "False alerts are windows, not distinct incidents; repeated windows are dependent.",
      "Lead zero means immediately before the onset token, not zero elapsed seconds.",
      "Replay vectors are not simultaneous live telemetry; labels are human self-attestation."]};
}
function selfTest(){
  let passed=0;
  const test=f=>{f();passed++;};
  const reject=f=>{let b=false;try{f()}catch{b=true;}ok(b,"expected rejection");};
  const sample=()=>({run_id:"a",group:"cats",stop_reason:"token-cap",generated_token_ids:[1,2,3,4,5,6,7,8,9,10,11,12],
    observations:Array.from({length:12},(_,i)=>({step:i,entropy_nats:i+1,replay_metrics:{rms:2,cosine_previous:0.9}}))});
  const label=(s="observed",i=8)=>({run_id:"a",group:"cats",stop_reason:"token-cap",observed_tokens:12,events:{language_transition:{status:s,index:i}}});
  test(()=>{const r=sample(),a=features(r,4);r.observations[4].entropy_nats=999;r.generated_token_ids[4]=999;ok(JSON.stringify(a)===JSON.stringify(features(r,4)),"future leakage");});
  test(()=>{const w=windows(sample(),label()).rows;ok(w[0].t===4&&w[0].y===0&&w[1].y===1&&w.at(-1).t===8,"horizon");});
  test(()=>ok(windows(sample(),label("unknown",null)).rows.length===0,"unknown"));
  test(()=>ok(windows(sample(),label("not_observed",null)).rows.at(-1).t===8,"censoring"));
  test(()=>ok(windows(sample(),label("observed",1)).reason==="no_complete_window","early onset"));
  test(()=>reject(()=>windows(sample(),label("observed",12))));
  test(()=>{const r=sample();r.observations[3].replay_metrics.rms=NaN;reject(()=>features(r,4));});
  test(()=>{const w=windows(sample(),label()).rows;reject(()=>evaluate(w,w));});
  test(()=>{const w=windows(sample(),label()).rows;ok(evaluate(w,[]).scores===null,"small sample must hold");});
  test(()=>{const w=windows(sample(),label()).rows;const s=score(w,r=>r.y===1);ok(s.fp===0&&s.event_runs_detected===1&&s.first_correct_alert_lead_tokens[0]===3,"score");});
  test(()=>{const w=windows(sample(),label()).rows;const s=score(w,()=>false);ok(s.event_runs_missed===1&&s.precision===null,"miss");});
  test(()=>{const fixture=(prefix)=>Array.from({length:6},(_,i)=>({run:prefix+i,group:prefix+i,t:4,y:i%2,onset:6,x:{representation:[i%2],history:[0],time:[0]}}));
    const r=evaluate(fixture("train"),fixture("test"));ok(r.status==="descriptive_offline_evaluation"&&r.scores.representation.tp===3&&r.scores.representation.fp===0,"fixture evaluation");});
  return {passed,total:12};
}

import fs from "node:fs";
import crypto from "node:crypto";
const [mode,...args]=process.argv.slice(2);
if(mode==="--self-test"){console.log(JSON.stringify(selfTest()));}
else if(mode==="evaluate"&&args.length===2){
  const raw=fs.readFileSync(args[0]),labels=JSON.parse(fs.readFileSync(args[1]));
  const hash=crypto.createHash("sha256").update(raw).digest("hex");
  ok(hash===labels.trace_sha256,"frozen labels do not match trace");
  console.log(JSON.stringify({...pilot(JSON.parse(raw),labels),trace_sha256:hash},null,2));
}else throw Error("usage: --self-test | evaluate trace.json frozen-labels.json");
