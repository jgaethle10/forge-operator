// Fixed-panel score sensitivity: record-label enumeration, NOT a valid inferential test without exchangeability.
// Node 20+. Usage: node rr17-score-diagnostics.mjs /path/to/rr17-run
import {readFile,writeFile,mkdtemp} from "node:fs/promises";
import {join} from "node:path";
import {createHash} from "node:crypto";
function mean(a){return a.reduce((s,v)=>s+v,0)/a.length}
function diagnostic(a,b){
 if(a.length!==5||b.length!==5||[...a,...b].some(x=>!Number.isFinite(x)))throw Error("expected two finite 5-record groups");
 const obs=mean(a)-mean(b),pool=[...a,...b],deltas=[];
 for(let mask=0;mask<1024;mask++){
  const x=[],y=[];
  for(let i=0;i<10;i++)((mask>>i)&1?x:y).push(pool[i]);
  if(x.length===5)deltas.push(mean(x)-mean(y));
 }
 if(deltas.length!==252)throw Error("partition enumeration failure");
 const tol=1e-12,loo=[];
 for(let j=0;j<5;j++){
  loo.push({group:"flight",index:j,delta:mean(a.filter((_,i)=>i!==j))-mean(b)});
  loo.push({group:"ground",index:j,delta:mean(a)-mean(b.filter((_,i)=>i!==j))});
 }
 let wins=0;for(const x of a)for(const y of b)wins+=x>y?1:x===y?0.5:0;
 return {observed_delta:obs,partition_count:deltas.length,partitions_at_least_observed:deltas.filter(d=>d>=obs-tol).length,partitions_at_least_absolute_observed:deltas.filter(d=>Math.abs(d)>=Math.abs(obs)-tol).length,range:[Math.min(...deltas),Math.max(...deltas)],flight_ground_pairwise_order_fraction:wins/25,leave_one_out_range:[Math.min(...loo.map(r=>r.delta)),Math.max(...loo.map(r=>r.delta))],leave_one_out_nonpositive:loo.filter(r=>r.delta<=0).length,loo,partitions:deltas.sort((a,b)=>a-b)};
}
function overlap(a,b){
 const m=new Map(b.map(r=>[r.feature,r.signed_effect]));
 if(a.length!==41||b.length!==41||m.size!==41||new Set(a.map(r=>r.feature)).size!==41||a.some(r=>!m.has(r.feature)))throw Error("feature universe mismatch");
 const rows=a.map(r=>({feature:r.feature,young:r.signed_effect,old:m.get(r.feature)}));
 if(rows.some(r=>typeof r.feature!=="string"||!Number.isFinite(r.young)||!Number.isFinite(r.old)))throw Error("invalid effect");
 return {both_positive:rows.filter(r=>r.young>0&&r.old>0).length,both_negative:rows.filter(r=>r.young<0&&r.old<0).length,opposite:rows.filter(r=>r.young*r.old<0).length,zero:rows.filter(r=>!r.young||!r.old).length,both_at_least_0_5:rows.filter(r=>r.young>=0.5&&r.old>=0.5).length,rows};
}
process.umask(0o077);
const root=process.argv[2];if(!root)throw Error("run directory required");
const bytes=await readFile(join(root,"locked-transfer.json"));
const pin="8029f3b79503b1ef65b52067c8a888ac08e332f24ff7424f998eef62bf84b5d7";
if(createHash("sha256").update(bytes).digest("hex")!==pin)throw Error("locked transfer receipt mismatch");
const x=JSON.parse(bytes);
if(x.candidate_hash!=="c9fa12c8d2b4e00415429bff3b9db4863b451d1ed1005f66c3cca2fd1f310635"||x.locked_features!==41||x.shared_eligible_features!==41||x.held_out_arm!=="ISS-T"||x.strata.length!==2)throw Error("unexpected locked result");
const strata=x.strata.map((s,i)=>{
 if(s.age!==["12 {week}","29 {week}"][i]||s.flight!==5||s.ground!==5||s.features!==41||s.score_values.length!==2)throw Error("unexpected stratum");
 const d=diagnostic(...s.score_values);
 if(Math.abs(d.observed_delta-s.score_delta)>1e-10)throw Error("score mismatch");
 if(Math.abs(mean(s.feature_effects.map(r=>r.signed_effect))-s.score_delta)>1e-10)throw Error("feature mean mismatch");
 if(s.feature_effects.filter(r=>r.signed_effect>0).length!==s.same||s.feature_effects.filter(r=>r.signed_effect<0).length!==s.opposite)throw Error("direction count mismatch");
 return {age:s.age,...d};
});
const o=overlap(...x.strata.map(s=>s.feature_effects));
const result={status:"DESCRIPTIVE_LABEL_SENSITIVITY_ONLY",source_sha256:pin,strata,feature_overlap:o,limitations:["Enumerates all record-level assignments; exchangeability, animal independence and cage assignment are not established. Fractions are descriptive ranks, not valid p-values.","No joint inference across age groups; no gene-independence assumption.","Panel frozen for OSD771 but selected retrospectively from RR7; diagnostic selected after observing transfer outcomes.","No clinical claim, organ specificity or age interaction test. LAR still excluded."]};
const out=await mkdtemp(join(root,"diagnostics-"));
const raw=JSON.stringify(result,null,2)+"\n";await writeFile(join(out,"score-diagnostics.json"),raw,{flag:"wx",mode:0o600});
const {rows,...over}=o;
console.log(JSON.stringify({...result,strata:strata.map(({partitions,loo,...s})=>s),feature_overlap:over,output_sha256:createHash("sha256").update(raw).digest("hex")},null,2));
console.log("OUTPUT="+out);
