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
function baseline(m,c,q){
 if(q.report.status!=="STRUCTURAL_QC_PASS")throw Error("QC blocked");
 const f=m.columns.indexOf("study.factor value.spaceflight");
 if(f<0)throw Error("spaceflight field missing");
 const a=[],b=[];m.data.forEach((r,i)=>{if(r[f]==="Space Flight")a.push(i);if(r[f]==="Ground Control")b.push(i)});
 if(a.length!==6||b.length!==6)throw Error("unexpected group sizes");
 const records=[];
 for(const row of c.data){
 const cpm=i=>row[q.pos[i]]*1e6/q.sums[i];
 const logmean=xs=>xs.reduce((s,i)=>s+Math.log2(1+cpm(i)),0)/xs.length;
 // Symmetric, prespecified within-study expression filter; not significance testing.
 if([...a,...b].filter(i=>cpm(i)>=1).length<6)continue;
 records.push({feature:row[q.feature],effect:logmean(a)-logmean(b)});
 }
 return {flight:a.length,ground:b.length,filter:"CPM >= 1 in at least 6 of 12 selected samples",effect:"mean log2(CPM+1) flight minus ground",records};
}
process.umask(0o077);
const root=process.argv[2];if(!root)throw Error("usage: node qualify-osdr.mjs /path/to/run");
const receipts=JSON.parse(await readFile(join(root,"receipts.json"),"utf8"));
const out=await mkdtemp(join(root,"qualification-"));
const report=[],effects=new Map();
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
for(const id of ["OSD-102","OSD-163","OSD-253","OSD-457","OSD-771"]){
 const item={id};
 try{
 const m=await load(id,"metadata"),c=await load(id,"data"),q=inspect(m,c,id);
 Object.assign(item,q.report);
 if(["OSD-102","OSD-163"].includes(id)&&q.report.status==="STRUCTURAL_QC_PASS"){
 const b=baseline(m,c,q);await writeFile(join(out,id+"-exploratory-effects.json"),JSON.stringify(b)+"\n",{flag:"wx",mode:0o600});effects.set(id,b.records);
 item.exploratory={flight:b.flight,ground:b.ground,expressed_features:b.records.length,filter:b.filter,effect:b.effect};
 }
 }catch(e){item.status="BLOCKED";item.error=String(e)}
 report.push(item);
}
let concordance=null;
if(effects.size===2){
 const a=effects.get("OSD-102"),b=new Map(effects.get("OSD-163").map(x=>[x.feature,x.effect]));
 let same=0,opposite=0,zero=0;
 for(const x of a){if(!b.has(x.feature))continue;const y=b.get(x.feature);if(x.effect===0||y===0)zero++;else if(Math.sign(x.effect)===Math.sign(y))same++;else opposite++;}
 concordance={shared_exact_feature_ids:same+opposite+zero,same_direction:same,opposite_direction:opposite,zero_effect:zero,agreement_nonzero:same+opposite?same/(same+opposite):null,interpretation:"descriptive only; no inference, no independent-animal verification, mission and strain confounded"};
}
const result={status:"EXPLORATORY_ONLY",datasets:report,concordance,excluded:[{id:"OSD-462",reason:"empty acquisition"}],limitations:["RSEM fractional values may be expected; no rounding","exact feature identifier overlap is not annotation harmonization","no animal/cage independence proof","no formal differential expression, multiple-testing correction, organ specificity or discovery claim"]};
await writeFile(join(out,"qualification.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx",mode:0o600});
console.log(JSON.stringify(result,null,2));console.log("OUTPUT="+out);
if(report.some(r=>r.status!=="STRUCTURAL_QC_PASS"))process.exitCode=1;
