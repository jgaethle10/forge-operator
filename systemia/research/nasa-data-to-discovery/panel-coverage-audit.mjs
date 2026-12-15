// Frozen panel coverage audit. Read-only local input, no new acquisition.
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


function rr1Key(name,tag,label){
 const match=/^Mmus_C57-6J_([A-Za-z0-9]+)_(FLT|GC)_Rep[0-9]+_(M[0-9]+)$/.exec(name);
 if(!match||match[1]!==tag||({FLT:"Space Flight",GC:"Ground Control"})[match[2]]!==label)throw Error("RR1 sample identity mismatch: "+name);
 return match[2]+"/"+match[3];
}
function mean(a){return a.reduce((s,x)=>s+x,0)/a.length}
function commonKeys(maps,group){return [...maps[0].keys()].filter(k=>k.startsWith(group+"/")&&maps.every(m=>m.has(k))).sort()}
function signedEffects(values,groups,dir){return dir*(mean(groups[0].map(k=>values.get(k)))-mean(groups[1].map(k=>values.get(k))))}

function parseName(name){
 const m=/^RRRM2_R-KDN_(BSL|GC|VIV|FLT)_(ISS-T|LAR)_(OLD|YNG)_([A-Za-z0-9]+)$/.exec(name);
 if(!m)throw Error("unknown sample-name format");
 return {group:m[1],arm:m[2],age:m[3],animalToken:m[4]};
}
function assessName(name,age,group,loc){
 const p=parseName(name),expected={BSL:"Basal Control",GC:"Ground Control",VIV:"Vivarium Control",FLT:"Space Flight"};
 return {...p,issues:[...(age!==(p.age==="OLD"?"29 {week}":"12 {week}")?["age"]:[]),...(group!==expected[p.group]?["group"]:[]),...(loc!==(p.group==="FLT"&&p.arm==="ISS-T"?"On ISS":"On Earth")?["location"]:[])]};
}


async function load(sourceRoot,sourceReceipts,id,kind){
 const hits=sourceReceipts.filter(r=>r.id===id&&r.kind===kind&&r.status==="TABLE_ACQUIRED_UNQUALIFIED");
 if(hits.length!==1)throw Error("receipt missing or ambiguous");
 const r=hits[0];if(r.file!==id+"-"+kind+".json")throw Error("unexpected file");
 const buf=await readFile(join(sourceRoot,r.file));
 if(buf.length!==r.bytes||createHash("sha256").update(buf).digest("hex")!==r.sha256)throw Error("raw hash mismatch");
 const x=JSON.parse(buf);
 if(!Array.isArray(x.columns)||!Array.isArray(x.data)||x.columns.length!==r.columns||x.data.length!==r.rows||!x.data.every(a=>Array.isArray(a)&&a.length===x.columns.length))throw Error("table shape mismatch");
 return x;
}




function profile(rows,ids){
 const eligible=rows.filter(r=>ids.every(id=>r.effects[id]?.eligible));
 const scores=ids.map(id=>{const a=eligible.map(r=>r.effects[id].signed);return {id,n:a.length,score:a.length?mean(a):null,expected:a.filter(v=>v>0).length,opposite:a.filter(v=>v<0).length,zero:a.filter(v=>v===0).length};});
 return {ids,coverage:eligible.length,scores,all_expected:eligible.filter(r=>ids.every(id=>r.effects[id].signed>0)).length};
}
function measure(cpm,flight,ground,dir){
 const vals=[...flight,...ground].map(i=>cpm[i]);
 if(vals.some(v=>!Number.isFinite(v)||v<0))throw Error("invalid cpm");
 const expressed=vals.filter(v=>v>=1).length;
 const signed=dir*(mean(flight.map(i=>Math.log2(1+cpm[i])))-mean(ground.map(i=>Math.log2(1+cpm[i]))));
 return {eligible:expressed>=Math.ceil(vals.length/2),expressed,signed};
}
process.umask(0o077);
const [root,transfer,rr1,heart]=process.argv.slice(2);if(!root||!transfer||!rr1||!heart)throw Error("usage: node coverage-audit.mjs root transfer rr1 heart");
async function pinned(dir,file,sha){const b=await readFile(join(dir,file));if(createHash("sha256").update(b).digest("hex")!==sha)throw Error("pinned hash mismatch "+file);return JSON.parse(b);}
const lock=await pinned(transfer,"feature-overlap.json","c9fa12c8d2b4e00415429bff3b9db4863b451d1ed1005f66c3cca2fd1f310635");
const rr1Previous=await pinned(rr1,"comparison.json","f3836565fd2598d99b616bc8faef2200ae19f68a0f13f7f4b43667e3681eb8b9");
const heartPrevious=await pinned(heart,"heart-comparison.json","a48dde409932776219a4f8dba184120a5fdb7c36a91adb75a1280dfbcc1ff689");
const sel=lock.tiers.find(t=>t.k===2).rows;
if(sel.length!==41||new Set(sel.map(r=>r.feature)).size!==41||sel.some(r=>r.available!==4||r.normalizationConflict!==0||Math.max(r.up,r.down)<2||r.up*r.down!==0))throw Error("candidate mismatch");
const rows=sel.map(r=>({feature:r.feature,dir:r.up>0?1:-1,effects:{}})),by=new Map(rows.map(r=>[r.feature,r]));
const definitions=[[root,"OSD-102","KDN"],[rr1,"OSD-100","EYE"],[rr1,"OSD-105","TA"],[root,"OSD-771","R-KDN"],[heart,"OSD-580","HRT"]];
const groupKeys={};
for(const [dir,id,tag] of definitions){
 const receipts=JSON.parse(await readFile(join(dir,"receipts.json"),"utf8"));
 const m=await load(dir,receipts,id,"metadata"),c=await load(dir,receipts,id,"data"),q=inspect(m,c,id);
 if(q.report.status!=="STRUCTURAL_QC_PASS")throw Error(id+" structural QC failed");
 const groups=[];
 if(id==="OSD-771"||id==="OSD-580"){
  const meta=m.data.map((row,i)=>{const r=Object.fromEntries(m.columns.map((k,j)=>[k,row[j]]));const n=r["id.sample name"],prefix="RRRM2_"+tag+"_";if(typeof n!=="string"||!n.startsWith(prefix))throw Error("unexpected sample");return {i,...assessName(n.replace(prefix,"RRRM2_R-KDN_"),r["study.factor value.age"],r["study.factor value.spaceflight"],r["study.factor value.euthanasia location"])}});
  for(const age of ["YNG","OLD"]){
   const g=["FLT","GC"].map(k=>meta.filter(r=>r.arm==="ISS-T"&&r.age===age&&r.group===k));
   if(g.some(a=>a.length!==5||a.some(r=>r.issues.length)||new Set(a.map(r=>r.animalToken)).size!==5))throw Error("ISS-T cohort mismatch");
   groups.push({key:id+"-"+age,indices:g.map(a=>a.map(r=>r.i)),tokens:g.map(a=>a.map(r=>r.animalToken).sort())});
  }
 }else{
  const meta=m.data.map((row,i)=>{const r=Object.fromEntries(m.columns.map((k,j)=>[k,row[j]]));if(r["study.characteristics.sex"]!=="Female"||r["study.characteristics.strain"]!=="C57BL/6J"||r["study.characteristics.age at launch"]!=="16 {week}")throw Error("RR1 cohort mismatch");return {i,key:rr1Key(r["id.sample name"],tag,r["study.factor value.spaceflight"])}});
  const g=["FLT","GC"].map(k=>meta.filter(r=>r.key.startsWith(k+"/")));
  if(g.some(a=>a.length!==6||new Set(a.map(r=>r.key)).size!==6))throw Error("RR1 cohort mismatch");
  groups.push({key:id,indices:g.map(a=>a.map(r=>r.i)),tokens:g.map(a=>a.map(r=>r.key).sort())});
 }
 for(const g of groups)groupKeys[g.key]=g.tokens;
 for(const row of c.data){
  const r=by.get(row[q.feature]);if(!r)continue;
  const cpm=q.pos.map((p,i)=>row[p]*1e6/q.sums[i]);
  for(const g of groups)r.effects[g.key]=measure(cpm,...g.indices,r.dir);
 }
}
const rr1ids=["OSD-102","OSD-100","OSD-105"],rr17ids=["OSD-771-YNG","OSD-771-OLD","OSD-580-YNG","OSD-580-OLD"];
for(const ids of [rr1ids,["OSD-771-YNG","OSD-580-YNG"],["OSD-771-OLD","OSD-580-OLD"]])if(ids.some(id=>JSON.stringify(groupKeys[id])!==JSON.stringify(groupKeys[ids[0]])))throw Error("token sets differ");
const native=[...rr1ids,...rr17ids].map(id=>({...profile(rows,[id]),present:rows.filter(r=>r.effects[id]).length}));
const rr1common=profile(rows,rr1ids),rr17common=profile(rows,rr17ids),global=profile(rows,[...rr1ids,...rr17ids]);
if(rr1common.coverage!==13||rr17common.coverage!==38||rr1Previous.shared_eligible_features!==13||heartPrevious.shared_eligible_features!==38)throw Error("common coverage reconciliation failed");
for(const s of rr1common.scores){const p=rr1Previous.scores.find(x=>x.id===s.id);if(!p||Math.abs(s.score-p.signed_score)>1e-10)throw Error("RR1 score reconciliation failed");}
for(const s of rr17common.scores){const [id,age]=s.id.split(/-(?=YNG|OLD)/),p=heartPrevious.strata.find(x=>x.age===age),v=id==="OSD-771"?p?.kidney_score:p?.heart_score;if(!Number.isFinite(v)||Math.abs(s.score-v)>1e-10)throw Error("RR17 score reconciliation failed");}
const result={status:"RETROSPECTIVE_COVERAGE_DIAGNOSTIC_ONLY",locked_features:41,native,rr1common,rr17common,global,coverage_patterns:Object.entries(rows.reduce((a,r)=>{const k=[...rr1ids,...rr17ids].map(id=>!r.effects[id]?"M":r.effects[id].eligible?"1":"0").join("");a[k]=(a[k]||0)+1;return a;},{})).map(([pattern,n])=>({pattern,n})),limitations:["M=exact feature absent; 0=present below filter; 1=eligible. Exact IDs only; no annotation harmonization.","Native scores use differing feature sets; common scores are complete-case descriptive comparisons, not a new panel.","Same data already examined, no independent validation or causal inference.","Animal-token matches not source-verified, no cage independence established."]};
const out=await mkdtemp(join(root,"coverage-audit-")),raw=JSON.stringify({...result,rows},null,2)+"\n";await writeFile(join(out,"coverage.json"),raw,{flag:"wx",mode:0o600});console.log(JSON.stringify({...result,output_sha256:createHash("sha256").update(raw).digest("hex")},null,2));console.log("OUTPUT="+out);
