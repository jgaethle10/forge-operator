// RRRM-2 heart acquisition and matched-token cross-tissue comparison. Node 20+.
import {mkdir,readFile,writeFile,mkdtemp} from "node:fs/promises";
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

function parseName(name){
 const m=/^RRRM2_R-KDN_(BSL|GC|VIV|FLT)_(ISS-T|LAR)_(OLD|YNG)_([A-Za-z0-9]+)$/.exec(name);
 if(!m)throw Error("unknown sample-name format");
 return {group:m[1],arm:m[2],age:m[3],animalToken:m[4]};
}
function assessName(name,age,group,loc){
 const p=parseName(name),expected={BSL:"Basal Control",GC:"Ground Control",VIV:"Vivarium Control",FLT:"Space Flight"};
 return {...p,issues:[...(age!==(p.age==="OLD"?"29 {week}":"12 {week}")?["age"]:[]),...(group!==expected[p.group]?["group"]:[]),...(loc!==(p.group==="FLT"&&p.arm==="ISS-T"?"On ISS":"On Earth")?["location"]:[])]};
}

function mean(a){return a.reduce((s,v)=>s+v,0)/a.length;}
function pairedKeys(metaK,metaH,age,group){
 const keys=m=>{const rows=m.filter(r=>r.age===age&&r.group===group&&r.arm==="ISS-T");if(rows.some(r=>r.issues.length))throw Error("metadata conflict");const map=new Map(rows.map(r=>[r.animalToken,r.i]));if(map.size!==rows.length)throw Error("duplicate token");return map;};
 const k=keys(metaK),h=keys(metaH);
 return {kidney:k.size,heart:h.size,pairs:[...k].filter(([token])=>h.has(token)).sort((a,b)=>a[0].localeCompare(b[0])).map(([token,ki])=>({token,ki,hi:h.get(token)}))};
}
function tissueContrast(rows,groups){
 const metrics=rows.map(r=>{const d=(v,k)=>mean(groups[0].pairs.map(p=>v[p[k]]))-mean(groups[1].pairs.map(p=>v[p[k]]));const k=r.dir*d(r.k,"ki"),h=r.dir*d(r.h,"hi");return {feature:r.feature,kidney:k,heart:h,difference:k-h};});
 return {features:metrics.length,kidney_score:metrics.length?mean(metrics.map(r=>r.kidney)):null,heart_score:metrics.length?mean(metrics.map(r=>r.heart)):null,kidney_minus_heart:metrics.length?mean(metrics.map(r=>r.difference)):null,both_positive:metrics.filter(r=>r.kidney>0&&r.heart>0).length,kidney_positive_heart_nonpositive:metrics.filter(r=>r.kidney>0&&r.heart<=0).length,metrics};
}
process.umask(0o077);
const [root,transferDir]=process.argv.slice(2);if(!root||!transferDir)throw Error("usage: node rr17-heart-comparator.mjs acquisition-dir rr7-transfer-dir");
const out=await mkdtemp(join(root,"heart-comparator-"));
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


const locked=await readFile(join(transferDir,"feature-overlap.json"));
if(createHash("sha256").update(locked).digest("hex")!=="c9fa12c8d2b4e00415429bff3b9db4863b451d1ed1005f66c3cca2fd1f310635")throw Error("panel hash mismatch");
const chosen=JSON.parse(locked).tiers.find(t=>t.k===2)?.rows;
if(!Array.isArray(chosen)||chosen.length!==41||new Set(chosen.map(r=>r.feature)).size!==41||chosen.some(r=>r.available!==4||r.normalizationConflict!==0||Math.max(r.up,r.down)<2||r.up*r.down!==0))throw Error("panel mismatch");
const dirs=new Map(chosen.map(r=>[r.feature,r.up>0?1:-1]));
await retrieve("OSD-580","metadata");
if(receipts.at(-1).status!=="TABLE_ACQUIRED_UNQUALIFIED")throw Error("heart metadata failed; see "+out);
await retrieve("OSD-580","data");
if(receipts.at(-1).status!=="TABLE_ACQUIRED_UNQUALIFIED")throw Error("heart counts failed; see "+out);
const original=JSON.parse(await readFile(join(root,"receipts.json"),"utf8"));
const datasets=[];
for(const [id,dir,rs,tag] of [["OSD-771",root,original,"R-KDN"],["OSD-580",out,receipts,"HRT"]]){
 const m=await load(dir,rs,id,"metadata"),c=await load(dir,rs,id,"data"),q=inspect(m,c,id);
 if(q.report.status!=="STRUCTURAL_QC_PASS")throw Error(id+" structural QC blocked");
 const fv="study.factor value.";
 const meta=m.data.map((row,i)=>{const r=Object.fromEntries(m.columns.map((k,j)=>[k,row[j]]));const n=r["id.sample name"];if(typeof n!=="string"||!n.startsWith("RRRM2_"+tag+"_"))throw Error("unexpected tissue sample name "+n);const canonical=n.replace("RRRM2_"+tag+"_","RRRM2_R-KDN_");return {i,name:n,...assessName(canonical,r[fv+"age"],r[fv+"spaceflight"],r[fv+"euthanasia location"])}});
 const features=new Map();
 for(const row of c.data){const feature=row[q.feature];if(dirs.has(feature)){const cpm=q.pos.map((p,i)=>row[p]*1e6/q.sums[i]);features.set(feature,{cpm,log:cpm.map(x=>Math.log2(1+x))});}}
 datasets.push({id,report:q.report,meta,features});
}
const [k,h]=datasets,ages=["YNG","OLD"];
const allGroups=ages.map(age=>["FLT","GC"].map(g=>pairedKeys(k.meta,h.meta,age,g)));
if(allGroups.some(g=>g.some(r=>r.pairs.length<3)))throw Error("insufficient candidate matched sample tokens; see acquisition receipts");
const rows=[];
for(const [feature,dir] of dirs){const a=k.features.get(feature),b=h.features.get(feature);if(!a||!b)continue;
 if(!allGroups.every(g=>{const ps=g.flatMap(r=>r.pairs);return ps.filter(p=>a.cpm[p.ki]>=1).length>=Math.ceil(ps.length/2)&&ps.filter(p=>b.cpm[p.hi]>=1).length>=Math.ceil(ps.length/2)}))continue;
 rows.push({feature,dir,k:a.log,h:b.log});
}
const result={status:"EXPLORATORY_MATCHED_TOKEN_CROSS_TISSUE_ONLY",locked_features:41,shared_eligible_features:rows.length,heart_structural_qc:h.report,groups:allGroups,strata:ages.map((age,i)=>({age,...tissueContrast(rows,allGroups[i])})),limitations:["Token equality is a candidate animal match, not independently verified animal identity; source manifest and cage assignment required","Same mission, not independent replication; tissues differ in expression and processing","Common feature filter may reduce original panel; report coverage and do not retune signs","Descriptive contrasts only; no statistical inference or organ-specificity claim; LAR excluded"]};
const raw=JSON.stringify(result,null,2)+"\n";await writeFile(join(out,"heart-comparison.json"),raw,{flag:"wx",mode:0o600});
console.log(JSON.stringify({...result,groups:allGroups.map(g=>g.map(({pairs,...r})=>({...r,matched_tokens:pairs.length}))),strata:result.strata.map(({metrics,...r})=>r),output_sha256:createHash("sha256").update(raw).digest("hex")},null,2));console.log("OUTPUT="+out);
