// Synthetic competition baselines, not sponsor integrations or production code.
function diagnose(events) {
 const seen=new Map(), findings=[];
 for(const e of [...events].sort((a,b)=>a.t-b.t)){
  if(!Number.isFinite(e.t)||!e.service) continue;
  const s=seen.get(e.service)||{failed:false};
  if(e.kind==="exit"&&e.code!==0&&!s.failed){s.failed=true;s.start=e.t;findings.push({service:e.service,kind:"crash",at:e.t});}
  if(e.kind==="timeout"&&!s.failed){s.failed=true;s.start=e.t;findings.push({service:e.service,kind:"timeout",at:e.t});}
  if(e.kind==="ready"&&s.failed){findings.push({service:e.service,kind:"recovered",duration:e.t-s.start});s.failed=false;}
  seen.set(e.service,s);
 }
 return findings;
}

function decisionGate(item, now) {
 if(!item.canRead)return {state:"denied"};
 const missing=[];
 for(const r of item.required){const v=item.receipts.find(x=>x.kind===r&&x.verified===true&&x.issue===item.id&&Number.isFinite(x.expires)&&x.expires>=now);if(!v)missing.push(r);}
 return {state:missing.length||item.blockers.length?"blocked":"ready_for_review",missing,blockers:[...item.blockers]};
}

function scout(rows,cutoff,map,site) {
 const past=rows.filter(r=>r.time<cutoff&&r.map===map&&r.site===site);
 const counts={};for(const r of past)counts[r.placement]=(counts[r.placement]||0)+1;
 return Object.entries(counts).map(([placement,n])=>({placement,n,support:past.length,rate:n/past.length})).sort((a,b)=>b.n-a.n||a.placement.localeCompare(b.placement));
}

function voiceIntake(state,event) {
 const next={...state};
 if(event.type==="interrupt")return {...next,status:"listening"};
 if(event.type==="escalate")return {...next,status:"human_review"};
 if(event.type==="set"&&["machine","model","part"].includes(event.field)&&typeof event.value==="string"&&event.value.trim()){next[event.field]=event.value.trim().slice(0,160);next.confirmed=false;next.status="collecting";}
 if(event.type==="confirm")next.confirmed=event.value===true&&["machine","model","part"].every(k=>!!next[k]);
 if(event.type==="consent")next.consent=event.value===true;
 if(event.type==="finish")next.status=next.confirmed&&next.consent&&["machine","model","part"].every(k=>!!next[k])?"review_queue":"needs_information";
 return next;
}

function tests(){
 const checks=[];function check(name,ok){checks.push({name,pass:!!ok});}
 const events=[{t:7,service:"a",kind:"ready"},{t:2,service:"a",kind:"exit",code:1},{t:3,service:"a",kind:"timeout"},{t:4,service:"b",kind:"exit",code:0}];
 const d=diagnose(events);
 check("QNX out-of-order recovery",d[1]?.duration===5);
 check("QNX duplicate fault suppression",d.length===2);
 check("QNX clean exit ignored",!d.some(x=>x.service==="b"));
 check("QNX timeout detected",diagnose([{t:1,service:"c",kind:"timeout"}])[0]?.kind==="timeout");
 const item={id:"DEMO-1",canRead:true,required:["test"],blockers:[],receipts:[{kind:"test",verified:true,issue:"DEMO-1",expires:20}]};
 check("Forge valid receipt",decisionGate(item,10).state==="ready_for_review");
 check("Forge stale receipt",decisionGate(item,21).state==="blocked");
 check("Forge permission isolation",decisionGate({...item,canRead:false},10).state==="denied");
 check("Forge cross-issue receipt denied",decisionGate({...item,id:"DEMO-2"},10).state==="blocked");
 check("Forge unresolved blocker",decisionGate({...item,blockers:["dependency"]},10).state==="blocked");
 const rows=[{time:1,map:"synthetic",site:"A",placement:"north"},{time:2,map:"synthetic",site:"A",placement:"north"},{time:3,map:"synthetic",site:"A",placement:"south"},{time:4,map:"synthetic",site:"A",placement:"south"},{time:1,map:"other",site:"A",placement:"east"}];
 const ranks=scout(rows,4,"synthetic","A");
 check("Cloud9 chronological exclusion",ranks[0]?.support===3&&ranks[0]?.n===2);
 check("Cloud9 map separation",!ranks.some(x=>x.placement==="east"));
 check("Cloud9 empty cohort",scout(rows,0,"synthetic","A").length===0);
 let v={};for(const field of ["machine","model","part"])v=voiceIntake(v,{type:"set",field,value:"fixture "+field});
 check("Twilio no premature completion",voiceIntake(v,{type:"finish"}).status==="needs_information");
 v=voiceIntake(v,{type:"confirm",value:true});check("Twilio consent required",voiceIntake(v,{type:"finish"}).status==="needs_information");
 v=voiceIntake(v,{type:"consent",value:true});check("Twilio confirmed review queue",voiceIntake(v,{type:"finish"}).status==="review_queue");
 check("Twilio correction invalidates confirmation",voiceIntake(voiceIntake(v,{type:"set",field:"model",value:"corrected"}),{type:"finish"}).status==="needs_information");
 check("Twilio interruption",voiceIntake(v,{type:"interrupt"}).status==="listening");
 check("Twilio escalation",voiceIntake(v,{type:"escalate"}).status==="human_review");
 return checks;
}
const checks=tests();
console.log(JSON.stringify({scope:'synthetic_core_only',checks},null,2));
if(checks.some(x=>!x.pass))process.exitCode=1;
export {diagnose,decisionGate,scout,voiceIntake,tests};
