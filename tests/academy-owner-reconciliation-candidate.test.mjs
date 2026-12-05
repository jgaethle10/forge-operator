import test from "node:test";
import assert from "node:assert/strict";
import {reconcileCandidate} from "../systemia/education/academy-owner-reconciliation-candidate.mjs";
const now=Date.parse("2026-12-04T20:00:00Z");
const rec=(id,kind,source,status,refs=[],extra={})=>({id,kind,source,status,refs,revision:"r1",digest:"a".repeat(64),observedAt:new Date(now).toISOString(),learnerId:kind==="lesson"?null:"demo",workItemId:["lesson","eligibility"].includes(kind)?null:"work1",...extra});
const fixture=[
rec("l","lesson","infinite-classroom","published"),
rec("e","eligibility","mission-exchange","eligible"),
rec("s","scope","mission-exchange","funded_approved",["e","l"]),
rec("r","review","systemia-university","accepted",["s"]),
rec("c","contribution","project-owner","accepted",["r"]),
rec("m","settlement","revenue-desk","settled",["c"]),
rec("p","pay","compensation-authority","paid",["s"])
];
const run=x=>reconcileCandidate(x,{now});
const cases=[
["complete chain is candidate only",()=>{const v=run(fixture);return v.candidateCounts.contribution===1&&v.candidateCounts.pay===1&&v.actualVerifiedWork===null&&!v.authorityVerified&&!v.dispatchAuthorized&&!v.paymentAuthorized&&!v.schedulerCreated}],
["unordered input and identical replay",()=>run([...fixture].reverse().concat(fixture[2])).candidateCounts.scope===1],
["missing review blocks contribution and settlement",()=>{const v=run(fixture.filter(r=>r.id!=="r"));return v.candidateCounts.contribution===0&&v.candidateCounts.settlement===0&&v.candidateCounts.pay===1}],
["wrong learner blocks dependency",()=>run(fixture.map(r=>r.id==="c"?{...r,learnerId:"other"}:r)).candidateCounts.contribution===0],
["wrong work item blocks dependency",()=>run(fixture.map(r=>r.id==="r"?{...r,workItemId:"other"}:r)).candidateCounts.review===0],
["conflicting receipt blocks downstream",()=>run(fixture.concat({...fixture[2],digest:"b".repeat(64)})).candidateCounts.contribution===0],
["duplicate scope held",()=>run(fixture.concat({...fixture[2],id:"s2"})).candidateCounts.scope===0],
["old snapshot held",()=>run(fixture.map(r=>r.id==="e"?{...r,observedAt:new Date(now-300001).toISOString()}:r)).candidateCounts.scope===0],
["future snapshot held",()=>run(fixture.map(r=>r.id==="e"?{...r,observedAt:new Date(now+1).toISOString()}:r)).candidateCounts.scope===0],
["fake authority held",()=>run(fixture.map(r=>r.id==="p"?{...r,source:"browser"}:r)).candidateCounts.pay===0],
["extra ref held",()=>run(fixture.map(r=>r.id==="s"?{...r,refs:["e","l","r"]}:r)).candidateCounts.scope===0],
["invalid duplicate poisons matching id",()=>run(fixture.concat({...fixture[2],digest:"bad"})).candidateCounts.scope===0],
["payment independent of customer settlement",()=>run(fixture.filter(r=>r.id!=="m")).candidateCounts.pay===1],
["clock required",()=>{try{reconcileCandidate(fixture);return false}catch{return true}}],
["browser-only assertions not accepted as receipt",()=>run([{id:"x",verified:true}]).invalid===1]
];

for(const [name,fn] of cases)test(name,()=>assert.equal(fn(),true));
