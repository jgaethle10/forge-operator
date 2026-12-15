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

function contrast(m,c,q,filterA,filterB){
 const a=[],b=[];m.data.forEach((row,i)=>{const r=Object.fromEntries(m.columns.map((k,j)=>[k,row[j]]));if(filterA(r))a.push(i);if(filterB(r))b.push(i)});
 if(a.length<3||b.length<3||a.some(i=>b.includes(i)))throw Error("insufficient or overlapping contrast");
 const records=[];
 for(const row of c.data){
 const cpm=i=>row[q.pos[i]]*1e6/q.sums[i];
 if([...a,...b].filter(i=>cpm(i)>=1).length<Math.ceil((a.length+b.length)/2))continue;
 const mean=xs=>xs.reduce((s,i)=>s+Math.log2(1+cpm(i)),0)/xs.length;
 records.push([row[q.feature],mean(a)-mean(b)]);
 }
 return {nA:a.length,nB:b.length,records};
}
function compare(a,b){
 const map=new Map(b.records);let same=0,opposite=0,zero=0,n=0,sx=0,sy=0,sxx=0,syy=0,sxy=0;
 for(const [g,x] of a.records){if(!map.has(g))continue;const y=map.get(g);n++;sx+=x;sy+=y;sxx+=x*x;syy+=y*y;sxy+=x*y;if(!x||!y)zero++;else if(Math.sign(x)===Math.sign(y))same++;else opposite++;}
 const den=Math.sqrt(Math.max(0,n*sxx-sx*sx)*Math.max(0,n*syy-sy*sy));
 return {shared:n,same,opposite,zero,directional_agreement:same+opposite?same/(same+opposite):null,pearson:den?(n*sxy-sx*sy)/den:null};
}

process.umask(0o077);
const root=process.argv[2];if(!root)throw Error("usage: node contrast-osdr.mjs /path/to/run");
const receipts=JSON.parse(await readFile(join(root,"receipts.json"),"utf8"));
const out=await mkdtemp(join(root,"contrasts-"));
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

const fv="study.factor value.",ch="study.characteristics.";
const summary={status:"EXPLORATORY_ONLY",contrasts:[],comparisons:[],limitations:["No inference or causal attribution; animal/cage identities unverified","RR7 rerun differs in cohort/batch; white-light comparison does not remove all confounding","OSD457 tissue contrasts may share animals; do not treat as independent replication","Feature IDs matched exactly; annotation versions unverified","No claims of differential expression, kidney specificity or clinical risk"]};
const contrasts=new Map();
async function run(id,build){
 const m=await load(id,"metadata"),c=await load(id,"data"),q=inspect(m,c,id);if(q.report.status!=="STRUCTURAL_QC_PASS")throw Error(id+" QC blocked");
 async function add(name,a,b){const k=contrast(m,c,q,a,b);const file=name+".json";const raw=JSON.stringify(k)+"\n";await writeFile(join(out,file),raw,{flag:"wx",mode:0o600});contrasts.set(name,k);summary.contrasts.push({id,name,nA:k.nA,nB:k.nB,features:k.records.length,file,sha256:createHash("sha256").update(raw).digest("hex")});}
 await build(add);
}
function compareNamed(a,b){summary.comparisons.push({a,b,...compare(contrasts.get(a),contrasts.get(b))});}
for(const id of ["OSD-102","OSD-163"])await run(id,async add=>{await add(id+"-flight-ground",r=>r[fv+"spaceflight"]==="Space Flight",r=>r[fv+"spaceflight"]==="Ground Control")});
await run("OSD-253",async add=>{
 for(const [strain,tag] of [["C3H/HeJ","C3H"],["C57BL/6J","C57"]])for(const day of [25,75]){
  const name="RR7-"+tag+"-"+day;
  const s=r=>r[fv+"strain"]===strain&&r[fv+"duration"]==="~"+day+" {day}";
  const select=(group,light)=>r=>s(r)&&r[fv+"spaceflight"]===group&&r[fv+"treatment"]===light;
  const flight=select("Space Flight","White light"),white=select("Ground Control Rerun","White light"),blue=select("Ground Control Rerun","Blue Light"),original=select("Ground Control","Blue Light");
  await add(name+"-flight-white-rerun",flight,white);
  await add(name+"-flight-original-blue",flight,original);
  await add(name+"-white-blue-rerun",white,blue);
  compareNamed(name+"-flight-white-rerun",name+"-flight-original-blue");
  compareNamed(name+"-flight-original-blue",name+"-white-blue-rerun");
 }
});
await run("OSD-457",async add=>{
 for(const [tissue,tag] of [["Kidney","kidney"],["Temporal Bone","temporal-bone"],["Mandibular bone","mandible"],["Spleen","spleen"],["Liver","liver"],["white adipose tissue","white-adipose"],["brown adipose tissue","brown-adipose"],["thymus","thymus"],["Cerebrum","cerebrum"]]){
 for(const [gt,gtag] of [["Wild Type","WT"],["Nrf2KO","KO"]]){
  const name="MHU3-"+tag+"-"+gtag;
  const s=r=>r[fv+"tissue"]===tissue&&r[fv+"genotype"]===gt;
  await add(name,r=>s(r)&&r[fv+"spaceflight"]==="Space Flight",r=>s(r)&&r[fv+"spaceflight"]==="Ground control");
 }
 compareNamed("MHU3-"+tag+"-WT","MHU3-"+tag+"-KO");
 if(tag!=="kidney")compareNamed("MHU3-kidney-WT","MHU3-"+tag+"-WT");
 }
});
compareNamed("OSD-102-flight-ground","OSD-163-flight-ground");
for(const id of ["OSD-102","OSD-163"])for(const tag of ["C3H","C57"])for(const day of [25,75])compareNamed(id+"-flight-ground","RR7-"+tag+"-"+day+"-flight-white-rerun");
await writeFile(join(out,"contrast-summary.json"),JSON.stringify(summary,null,2)+"\n",{flag:"wx",mode:0o600});
console.log(JSON.stringify(summary,null,2));console.log("OUTPUT="+out);
