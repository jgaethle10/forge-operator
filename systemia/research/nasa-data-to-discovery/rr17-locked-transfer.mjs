// NASA OSDR exact composite-key alignment and exploratory baseline. Node 20+.
// Raw files read-only. No significance claims, gene annotation or clinical interpretation.
import {readFile,writeFile,mkdtemp} from "node:fs/promises";
import {join} from "node:path";
import {createHash} from "node:crypto";
function align(m,c,id){
 const req=["id.accession","id.assay name","id.sample name"];
 const ix=req.map(k=>m.columns.indexOf(k));if(ix.some(i=>i<0))throw Error("metadata key absent");
 const keys=m.data.map(r=>{const [a,b,s]=ix.map(i=>r[i]);if(a!==id||typeof b!=="string"||!b||typeof s!=="string"||!s||s==="index"||[b,s].some(v=>v.includes("/")))throw Error("invalid composite key");return [a,b,s].join("/")});
 if(new Set(keys).size!==keys.length||new Set(c.columns).size!==c.columns.length)throw Error("duplicate keys");
 const by=new Map(c.columns.map((k,i)=>[k,i]));const pos=keys.map(k=>by.get(k));
 if(pos.some(i=>i===undefined))throw Error("unmatched composite key");
 const extra=c.columns.filter(k=>!keys.includes(k));const prefixes=new Set(keys.map(k=>k.slice(0,k.lastIndexOf("/"))));
 if(prefixes.size!==1||extra.length!==1||extra[0]!==[...prefixes][0]+"/index")throw Error("unexpected feature column or assay");
 return {pos,feature:by.get(extra[0])};
}
function inspect(m,c,id){
 const {pos,feature}=align(m,c,id);const sums=Array(pos.length).fill(0),features=new Set();
 let invalid=0,fractional=0,duplicate=0,badFeatures=0;
 for(const row of c.data){
 const g=row[feature];if(typeof g!=="string"||!g.trim())badFeatures++;if(features.has(g))duplicate++;features.add(g);
 for(let j=0;j<pos.length;j++){const v=row[pos[j]];if(typeof v!=="number"||!Number.isFinite(v)||v<0){invalid++;continue;}if(!Number.isInteger(v))fractional++;sums[j]+=v;}
 }
 const zero=sums.filter(x=>!Number.isFinite(x)||x<=0).length;
 const fields=m.columns.filter(k=>k.startsWith("study.factor value.")||["study.characteristics.material type","study.characteristics.sex","study.characteristics.strain"].includes(k));
 const ix=fields.map(k=>m.columns.indexOf(k));const groups=new Map();
 for(const r of m.data){const k=JSON.stringify(ix.map(i=>r[i]));groups.set(k,(groups.get(k)||0)+1);}
 const report={matched:pos.length,features:c.data.length,invalid_count_cells:invalid,fractional_count_cells:fractional,duplicate_features:duplicate,invalid_features:badFeatures,zero_libraries:zero,library_min:Math.min(...sums),library_max:Math.max(...sums),group_fields:fields,groups:[...groups].map(([k,n])=>({values:JSON.parse(k),n})),status:invalid||duplicate||badFeatures||zero?"QC_BLOCKED":"STRUCTURAL_QC_PASS"};
 return {report,pos,feature,sums};
}

function parseName(name){
 const m=/^RRRM2_R-KDN_(BSL|GC|VIV|FLT)_(ISS-T|LAR)_(OLD|YNG)_([A-Za-z0-9]+)$/.exec(name);
 if(!m)throw Error("unknown sample-name format");
 return {group:m[1],arm:m[2],age:m[3],animalToken:m[4]};
}
function assessName(name,age,group,loc){
 const p=parseName(name),expected={BSL:"Basal Control",GC:"Ground Control",VIV:"Vivarium Control",FLT:"Space Flight"};
 return {...p,issues:[...(age!==(p.age==="OLD"?"29 {week}":"12 {week}")?["age"]:[]),...(group!==expected[p.group]?["group"]:[]),...(loc!==(p.group==="FLT"&&p.arm==="ISS-T"?"On ISS":"On Earth")?["location"]:[])]};
}
function mean(a){return a.reduce((s,x)=>s+x,0)/a.length;}
function evaluate(rows,groups){
 if(!rows.length)return {status:"NO_COVERAGE",features:0};
 const vals=groups.map(g=>g.map(i=>mean(rows.map(r=>r.dir*r.v[i]))));
 const delta=mean(vals[0])-mean(vals[1]);
 const eff=rows.map(r=>r.dir*(mean(groups[0].map(i=>r.v[i]))-mean(groups[1].map(i=>r.v[i]))));
 let stable=true;
 for(let j=0;j<2;j++)for(let k=0;k<vals[j].length;k++){const a=vals.map((v,i)=>i===j?v.filter((_,l)=>l!==k):v);if(Math.sign(mean(a[0])-mean(a[1]))!==Math.sign(delta))stable=false;}
 return {status:"DESCRIPTIVE_ONLY",features:rows.length,score_delta:delta,same:eff.filter(x=>x>0).length,opposite:eff.filter(x=>x<0).length,zero:eff.filter(x=>x===0).length,same_ge_0_5:eff.filter(x=>x>=0.5).length,leave_one_record_out_sign_stable:stable,score_values:vals,feature_effects:rows.map((r,i)=>({feature:r.feature,signed_effect:eff[i]}))};
}

process.umask(0o077);
const [root,transferDir]=process.argv.slice(2);if(!root||!transferDir)throw Error("usage: node rr17-locked-transfer.mjs acquisition-dir rr7-transfer-dir");
const receipts=JSON.parse(await readFile(join(root,"receipts.json"),"utf8"));
const out=await mkdtemp(join(transferDir,"rr17-"));
async function load(id,kind){
 const hits=receipts.filter(r=>r.id===id&&r.kind===kind&&r.status==="TABLE_ACQUIRED_UNQUALIFIED");
 if(hits.length!==1)throw Error("receipt missing or ambiguous");
 const r=hits[0];if(r.file!==id+"-"+kind+".json")throw Error("unexpected file");
 const buf=await readFile(join(root,r.file));
 if(buf.length!==r.bytes||createHash("sha256").update(buf).digest("hex")!==r.sha256)throw Error("raw hash mismatch");
 const x=JSON.parse(buf);
 if(!Array.isArray(x.columns)||!Array.isArray(x.data)||x.columns.length!==r.columns||x.data.length!==r.rows||!x.data.every(a=>Array.isArray(a)&&a.length===x.columns.length))throw Error("table shape mismatch");
 return x;
}

const raw=await readFile(join(transferDir,"feature-overlap.json"));
const lockedHash="c9fa12c8d2b4e00415429bff3b9db4863b451d1ed1005f66c3cca2fd1f310635";
if(createHash("sha256").update(raw).digest("hex")!==lockedHash)throw Error("candidate lock mismatch");
const selected=JSON.parse(raw).tiers.find(t=>t.k===2)?.rows;
if(!Array.isArray(selected)||selected.length!==41||new Set(selected.map(r=>r.feature)).size!==41||selected.some(r=>r.available!==4||r.normalizationConflict!==0||Math.max(r.up,r.down)<2||r.up*r.down!==0))throw Error("unexpected candidate lock");
const dirs=new Map(selected.map(r=>[r.feature,r.up>0?1:-1]));
const id="OSD-771",m=await load(id,"metadata"),c=await load(id,"data"),q=inspect(m,c,id);
if(q.report.status!=="STRUCTURAL_QC_PASS")throw Error("QC blocked");
const fv="study.factor value.",meta=m.data.map((row,i)=>{
 const r=Object.fromEntries(m.columns.map((k,j)=>[k,row[j]]));
 return {i,name:r["id.sample name"],...assessName(r["id.sample name"],r[fv+"age"],r[fv+"spaceflight"],r[fv+"euthanasia location"])};
});
const conflicts=meta.filter(r=>r.issues.length);
const result={status:"LOCKED_RETROSPECTIVE_TRANSFER_ONLY",candidate_hash:lockedHash,primary_tier:2,locked_features:41,metadata_conflicts:conflicts,held_out_arm:"ISS-T",excluded_arm:"LAR (age metadata discrepancies require resolution)",method:"mean signed log2(CPM+1) score, same features across both age cohorts; each feature CPM>=1 in >=5 of 10 samples per age; no candidate tuning",strata:[],limitations:["Candidate set selected retrospectively in RR7, OSD771 expression not previously examined by this workflow; not formal preregistration","No proof of animal/cage independence; score and leave-one-record-out descriptive only","Age tokens and metadata agree for included ISS-T samples; provenance still needs source manifest confirmation","Exact feature IDs only, no annotation harmonization or organ specificity; no statistical significance claim","Same-age ISS-T flight versus matching hardware ground, no basal controls or LAR pooling"]};
const groups=[];
for(const age of ["YNG","OLD"]){
 const group=["FLT","GC"].map(g=>meta.filter(r=>r.arm==="ISS-T"&&r.age===age&&r.group===g));
 if(group.some(g=>g.length!==5||g.some(r=>r.issues.length)))throw Error("ISS-T group qualification failed");
 groups.push(group.map(g=>g.map(r=>r.i)));
}
const rows=[];
for(const row of c.data){
 const feature=row[q.feature];if(!dirs.has(feature))continue;
 const cpm=q.pos.map((p,i)=>row[p]*1e6/q.sums[i]);
 if(!groups.every(g=>g.flat().filter(i=>cpm[i]>=1).length>=5))continue;
 rows.push({feature,dir:dirs.get(feature),v:cpm.map(v=>Math.log2(1+v))});
}
for(let i=0;i<groups.length;i++)result.strata.push({age:["12 {week}","29 {week}"][i],flight:5,ground:5,...evaluate(rows,groups[i])});
result.shared_eligible_features=rows.length;
result.both_age_scores_positive=rows.length?result.strata.every(s=>s.score_delta>0):null;
const full=JSON.stringify(result,null,2)+"\n";await writeFile(join(out,"locked-transfer.json"),full,{flag:"wx",mode:0o600});
console.log(JSON.stringify({...result,metadata_conflicts:conflicts.map(({name,arm,age,issues})=>({name,arm,age,issues})),strata:result.strata.map(({score_values,feature_effects,...r})=>r),output_sha256:createHash("sha256").update(full).digest("hex")},null,2));console.log("OUTPUT="+out);
