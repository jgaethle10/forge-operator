// RR1 multi-tissue frozen RR7 panel: new eye and tibialis anterior comparators.
// Exact shared animal-name tokens; not independently established identities.
import {readFile,writeFile,mkdtemp} from "node:fs/promises";
import {join} from "node:path";
import {createHash} from "node:crypto";
function validateTable(x) {
  if (!x || !Array.isArray(x.columns) || !Array.isArray(x.data) || !x.columns.length || !x.data.length) throw Error("missing or empty table");
  if (!x.columns.every(c=>typeof c==="string" && c.length) || new Set(x.columns).size!==x.columns.length) throw Error("invalid or duplicate columns");
  if (!x.data.every(r=>Array.isArray(r)&&r.length===x.columns.length)) throw Error("row width mismatch");
  return {rows:x.data.length,columns:x.columns.length};
}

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
process.umask(0o077);
const [root,transferDir]=process.argv.slice(2);if(!root||!transferDir)throw Error("usage: node rr1-multitissue.mjs acquisition-dir rr7-transfer-dir");
const out=await mkdtemp(join(root,"rr1-multitissue-"));
const receipts=[];
const base="https://visualization.osdr.nasa.gov/biodata/api/v2/query/";
async function retrieve(id,kind){
  const url=new URL(kind+"/",base);
  url.searchParams.set("id.accession",id);
  url.searchParams.set("file.data type","unnormalized counts");
  url.searchParams.set("format","json.split");
  if(kind==="metadata"){
    url.searchParams.set("study.characteristics","");
    url.searchParams.set("study.factor value","");
  }
  const record={id,kind,url:url.href,utc:new Date().toISOString(),status:"FAILED"};
  const limit=kind==="metadata"?8*1024*1024:64*1024*1024;
  try{
    const res=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(120000)});
    record.http=res.status;
    if(!res.ok||!res.body) throw Error("HTTP "+res.status);
    const reader=res.body.getReader(),chunks=[];let size=0;
    while(true){
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;
      if(size>limit){await reader.cancel();throw Error("response exceeds byte cap")}
      chunks.push(Buffer.from(value));
    }
    const bytes=Buffer.concat(chunks);
    const rawName=id+"-"+kind+".json";
    await writeFile(join(out,rawName),bytes,{flag:"wx",mode:0o600});
    record.file=rawName;record.bytes=bytes.length;
    record.sha256=createHash("sha256").update(bytes).digest("hex");
    Object.assign(record,validateTable(JSON.parse(bytes.toString("utf8"))));
    record.status="TABLE_ACQUIRED_UNQUALIFIED";
  }catch(e){record.error=String(e)}
  receipts.push(record);
  await writeFile(join(out,"receipts.json"),JSON.stringify(receipts,null,2)+"\n",{mode:0o600});
  console.log(JSON.stringify(record));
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



const lock=await readFile(join(transferDir,"feature-overlap.json"));
if(createHash("sha256").update(lock).digest("hex")!=="c9fa12c8d2b4e00415429bff3b9db4863b451d1ed1005f66c3cca2fd1f310635")throw Error("panel hash mismatch");
const selected=JSON.parse(lock).tiers.find(t=>t.k===2)?.rows;
if(!Array.isArray(selected)||selected.length!==41||new Set(selected.map(r=>r.feature)).size!==41||selected.some(r=>r.available!==4||r.normalizationConflict!==0||Math.max(r.up,r.down)<2||r.up*r.down!==0))throw Error("panel mismatch");
const dirs=new Map(selected.map(r=>[r.feature,r.up>0?1:-1]));
for(const id of ["OSD-100","OSD-105"]){
 await retrieve(id,"metadata");if(receipts.at(-1).status!=="TABLE_ACQUIRED_UNQUALIFIED")throw Error(id+" metadata failed; see "+out);
 await retrieve(id,"data");if(receipts.at(-1).status!=="TABLE_ACQUIRED_UNQUALIFIED")throw Error(id+" counts failed; see "+out);
}
const original=JSON.parse(await readFile(join(root,"receipts.json"),"utf8"));
const datasets=[];
for(const [id,dir,rs,tag,tissue] of [["OSD-102",root,original,"KDN","kidney"],["OSD-100",out,receipts,"EYE","eye"],["OSD-105",out,receipts,"TA","tibialis anterior"]]){
 const m=await load(dir,rs,id,"metadata"),c=await load(dir,rs,id,"data"),q=inspect(m,c,id);
 if(q.report.status!=="STRUCTURAL_QC_PASS")throw Error(id+" structural QC failed");
 const map=new Map();
 for(let i=0;i<m.data.length;i++){
 const r=Object.fromEntries(m.columns.map((k,j)=>[k,m.data[i][j]]));
 if(r["study.characteristics.sex"]!=="Female"||r["study.characteristics.strain"]!=="C57BL/6J"||r["study.characteristics.age at launch"]!=="16 {week}")throw Error(id+" unexpected cohort");
 const key=rr1Key(r["id.sample name"],tag,r["study.factor value.spaceflight"]);
 if(map.has(key))throw Error("duplicate animal-name token");map.set(key,i);
 }
 const features=new Map();
 for(const row of c.data){if(!dirs.has(row[q.feature]))continue;const cp=new Map([...map].map(([k,i])=>[k,row[q.pos[i]]*1e6/q.sums[i]]));features.set(row[q.feature],{cp,log:new Map([...cp].map(([k,v])=>[k,Math.log2(1+v)]))});}
 datasets.push({id,tissue,map,features,qc:q.report});
}
const groups=["FLT","GC"].map(g=>commonKeys(datasets.map(d=>d.map),g));
if(groups.some(g=>g.length<3))throw Error("insufficient common tokens; see "+out);
const rows=[];
for(const [feature,dir] of dirs){
 const hits=datasets.map(d=>d.features.get(feature));
 if(hits.some(h=>!h)||!hits.every(h=>groups.flat().filter(k=>h.cp.get(k)>=1).length>=Math.ceil(groups.flat().length/2)))continue;
 rows.push({feature,dir,...Object.fromEntries(datasets.map((d,i)=>[d.id,signedEffects(hits[i].log,groups,dir)]))});
}
const scores=datasets.map(d=>({id:d.id,tissue:d.tissue,signed_score:rows.length?mean(rows.map(r=>r[d.id])):null,expected_direction:rows.filter(r=>r[d.id]>0).length,expected_ge_0_5:rows.filter(r=>r[d.id]>=0.5).length,opposite_direction:rows.filter(r=>r[d.id]<0).length}));
const result={status:"EXPLORATORY_CROSS_MISSION_TISSUE_COMPARATOR",locked_features:41,shared_eligible_features:rows.length,matched_flight_tokens:groups[0].length,matched_ground_tokens:groups[1].length,scores,all_three_positive:rows.filter(r=>datasets.every(d=>r[d.id]>0)).length,kidney_positive_both_nonrenal_nonpositive:rows.filter(r=>r["OSD-102"]>0&&r["OSD-100"]<=0&&r["OSD-105"]<=0).length,structural_qc:datasets.map(d=>({id:d.id,...d.qc})),limitations:["RR1 kidney already examined; new tissues not previously analyzed by this workflow, not independent confirmation of RR1 kidney","Animal-name tokens not independently verified source-level identity or cage assignment","Common expression eligibility may reduce panel; signs fixed; no optimization","No calibrated inference, cross-tissue causal or clinical conclusions; annotation harmonization pending"]};
const raw=JSON.stringify({...result,groups,rows},null,2)+"\n";await writeFile(join(out,"comparison.json"),raw,{flag:"wx",mode:0o600});
console.log(JSON.stringify({...result,output_sha256:createHash("sha256").update(raw).digest("hex")},null,2));console.log("OUTPUT="+out);
