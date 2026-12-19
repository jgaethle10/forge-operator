// V2 synthetic research modules. Inputs are prevalidated fixtures, not trusted authorization or sponsor data.
function diagnoseV2(events) {
 const findings=[], states=new Map(), seen=new Set();
 const valid=events.filter(e=>e&&typeof e.service==="string"&&e.service.trim()&&typeof e.id==="string"&&e.id&&Number.isFinite(e.t)&&Number.isSafeInteger(e.seq)&&["exit","timeout","ready"].includes(e.kind)&&(e.kind!=="exit"||Number.isInteger(e.code)));
 for(const e of valid.sort((a,b)=>a.t-b.t||a.seq-b.seq||a.id.localeCompare(b.id))){
  const key=JSON.stringify([e.service,e.id]);if(seen.has(key))continue;seen.add(key);
  const s=states.get(e.service)||{failedAt:null};
  if((e.kind==="timeout"||(e.kind==="exit"&&e.code!==0))&&s.failedAt===null){s.failedAt=e.t;findings.push({service:e.service,kind:e.kind==="timeout"?"timeout":"crash",at:e.t});}
  else if(e.kind==="ready"&&s.failedAt!==null){findings.push({service:e.service,kind:"recovered",at:e.t,duration:e.t-s.failedAt});s.failedAt=null;}
  states.set(e.service,s);
 }
 return {findings,invalid:events.length-valid.length,unresolved:[...states].filter(([,s])=>s.failedAt!==null).map(([service,s])=>({service,failedAt:s.failedAt}))};
}

function gateV2(item,now) {
 if(!item||item.canRead!==true)return {state:"denied"};
 if(!Number.isFinite(now)||typeof item.id!=="string"||!item.id||typeof item.revision!=="string"||!item.revision||!Array.isArray(item.required)||!item.required.length||!item.required.every(x=>typeof x==="string"&&x.trim())||!Array.isArray(item.receipts)||!Array.isArray(item.blockers)||!item.blockers.every(x=>typeof x==="string"&&x.trim()))return {state:"invalid"};
 const missing=[...new Set(item.required)].filter(kind=>!item.receipts.some(r=>r&&r.kind===kind&&r.issue===item.id&&r.revision===item.revision&&r.verified===true&&r.revoked===false&&Number.isFinite(r.issued)&&Number.isFinite(r.expires)&&r.issued<=now&&now<r.expires));
 return {state:missing.length||item.blockers.length?"blocked":"ready_for_review",missing,blockers:[...item.blockers]};
}

function scoutV2(rows,q) {
 if(!q||!Number.isFinite(q.cutoff)||!["map","site","side","patch","team"].every(k=>typeof q[k]==="string"&&q[k].trim()))return {state:"invalid",support:0,ranks:[]};
 const rounds=new Map();
 for(const r of rows) {
  if(!r||!Number.isFinite(r.time)||r.time>=q.cutoff||!["map","site","side","patch","team"].every(k=>r[k]===q[k])||typeof r.match!=="string"||!r.match||!Number.isSafeInteger(r.round)||r.round<1||!Array.isArray(r.placements)||!r.placements.every(p=>typeof p==="string"&&p.trim()))continue;
  const key=JSON.stringify([r.match,r.round]);
  const old=rounds.get(key)||new Set();for(const p of r.placements)old.add(p);rounds.set(key,old);
 }
 const counts=new Map();
 for(const placements of rounds.values())for(const p of placements)counts.set(p,(counts.get(p)||0)+1);
 const support=rounds.size;
 return {state:support>=10?"exploratory":"insufficient_support",support,ranks:[...counts].map(([placement,n])=>({placement,n,rate:n/support})).sort((a,b)=>b.n-a.n||a.placement.localeCompare(b.placement))};
}

function intakeV2(state,event) {
 const s=state||{status:"collecting",fields:{},confirmed:false,consent:false,seen:[]};
 if(!event||typeof event.id!=="string"||!event.id||s.seen.includes(event.id))return s;
 const next={...s,fields:{...s.fields},seen:[...s.seen,event.id]};
 if(event.type==="withdraw"){return {...next,consent:false,confirmed:false,fields:{},status:"withdrawn"};}
 if(["review_queue","human_review","withdrawn"].includes(s.status))return s;
 if(event.type==="escalate")return {...next,status:"human_review"};
 if(event.type==="interrupt")return {...next,status:"listening"};
 const fields=["machine","model","part"];
 if(event.type==="set"&&fields.includes(event.field)){
  const value=typeof event.value==="string"?event.value.trim().replace(/\s+/g," "):"";
  if(!value||value.length>160||/[\x00-\x1f\x7f]/.test(value)){delete next.fields[event.field];next.status="needs_information";}
  else {next.fields[event.field]=value;next.status="collecting";}
  next.confirmed=false;
 }
 if(event.type==="confirm")next.confirmed=event.value===true&&fields.every(k=>!!next.fields[k]);
 if(event.type==="consent")next.consent=event.value===true;
 if(event.type==="finish")next.status=next.confirmed===true&&next.consent===true&&fields.every(k=>!!next.fields[k])?"review_queue":"needs_information";
 return next;
}

function challengeTests(){
 const checks=[];const ck=(name,pass)=>checks.push({name,pass:!!pass});
 const e=(id,t,seq,kind,code,service="a")=>({id,t,seq,kind,code,service});
 let d=diagnoseV2([e("a",3,2,"ready"),e("b",3,1,"exit",1),e("b",3,1,"exit",1),e("c",4,3,"timeout"),e("d",5,4,"exit",0,"b"),e("bad",6,5,"exit",undefined)]);
 ck("QNX equal-time ordered recovery",d.findings[1]?.duration===0);
 ck("QNX duplicate event ignored",d.findings.length===3);
 ck("QNX unresolved fault",d.unresolved.length===1&&d.unresolved[0].failedAt===4);
 ck("QNX malformed exit rejected",d.invalid===1);
 ck("QNX clean exit no fault",!d.findings.some(x=>x.service==="b"));
 ck("QNX negative elapsed impossible",d.findings.every(x=>x.duration===undefined||x.duration>=0));
 const r={issue:"X",revision:"r1",kind:"test",verified:true,revoked:false,issued:1,expires:10},item={canRead:true,id:"X",revision:"r1",required:["test"],receipts:[r],blockers:[]};
 ck("Forge current valid receipt",gateV2(item,5).state==="ready_for_review");
 ck("Forge expiration exclusive",gateV2(item,10).state==="blocked");
 ck("Forge future evidence blocked",gateV2({...item,receipts:[{...r,issued:6}]},5).state==="blocked");
 ck("Forge old revision blocked",gateV2({...item,revision:"r2"},5).state==="blocked");
 ck("Forge revoked evidence blocked",gateV2({...item,receipts:[{...r,revoked:true}]},5).state==="blocked");
 ck("Forge truthy nonboolean denied",gateV2({...item,canRead:"true"},5).state==="denied");
 ck("Forge absent requirements invalid",gateV2({...item,required:[]},5).state==="invalid");
 ck("Forge missing clock invalid",gateV2(item,NaN).state==="invalid");
 ck("Forge blocker prevents ready",gateV2({...item,blockers:["review"]},5).state==="blocked");
 const q={cutoff:10,map:"m",site:"A",side:"attack",patch:"1",team:"T"};
 const row={...q,time:1,match:"m1",round:1,placements:["north","north"]};
 const rows=[row,{...row,placements:["north","south"]},{...row,round:2,placements:[]},{...row,round:3,time:10},{...row,round:4,patch:"2"},{...row,round:5,side:"defense"},{...row,round:6,team:"other"}];
 const s=scoutV2(rows,q);
 ck("Cloud9 distinct round support",s.support===2);
 ck("Cloud9 duplicate cast dedupe",s.ranks[0]?.n===1&&s.ranks[0]?.rate===0.5);
 ck("Cloud9 empty round denominator",s.ranks.every(x=>x.rate===0.5));
 ck("Cloud9 future and cohort excluded",s.ranks.length===2&&s.support===2);
 ck("Cloud9 sparse sample warning",s.state==="insufficient_support");
 ck("Cloud9 empty context invalid",scoutV2(rows,{...q,patch:""}).state==="invalid");
 ck("Cloud9 special property safe",scoutV2([{...row,placements:["__proto__"]}],q).ranks[0]?.placement==="__proto__");
 let v;for(const k of ["machine","model","part"])v=intakeV2(v,{id:k,type:"set",field:k,value:"  fixture  "+k});
 ck("Voice normalization",v.fields.model==="fixture model");
 v=intakeV2(v,{id:"yes",type:"confirm",value:true});
 const dup=intakeV2(v,{id:"yes",type:"set",field:"model",value:"bad"});
 ck("Voice duplicate event ignored",dup===v);
 ck("Voice no consent no completion",intakeV2(v,{id:"finish1",type:"finish"}).status==="needs_information");
 v=intakeV2(v,{id:"consent",type:"consent",value:true});
 const bad=intakeV2(v,{id:"clear",type:"set",field:"model",value:" "});
 ck("Voice blank correction clears field",!bad.fields.model&&!bad.confirmed);
 ck("Voice overlength rejected",!intakeV2(v,{id:"long",type:"set",field:"part",value:"x".repeat(161)}).fields.part);
 v=intakeV2(v,{id:"finish2",type:"finish"});
 ck("Voice confirmed queue",v.status==="review_queue");
 ck("Voice terminal mutation denied",intakeV2(v,{id:"late",type:"set",field:"part",value:"new"})===v);
 const w=intakeV2(v,{id:"withdraw",type:"withdraw"});
 ck("Voice consent withdrawal clears fields",w.status==="withdrawn"&&!w.consent&&Object.keys(w.fields).length===0);
 ck("Voice withdrawal terminal",intakeV2(w,{id:"new",type:"consent",value:true})===w);
 const h=intakeV2(undefined,{id:"help",type:"escalate"});
 ck("Voice escalation terminal",intakeV2(h,{id:"finish",type:"finish"})===h);
 return checks;
}
const checks=challengeTests();
console.log(JSON.stringify({scope:'synthetic_adversarial_checks',checks},null,2));
if(checks.some(x=>!x.pass))process.exitCode=1;
export {diagnoseV2,gateV2,scoutV2,intakeV2,challengeTests};
