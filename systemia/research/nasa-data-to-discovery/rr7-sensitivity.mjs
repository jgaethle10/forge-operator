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


function median(a){const b=[...a].sort((x,y)=>x-y);return b.length%2?b[(b.length-1)/2]:(b[b.length/2-1]+b[b.length/2])/2;}
function mean(a){return a.reduce((s,x)=>s+x,0)/a.length;}
function stable(a,b,minEffect){
 const d=mean(a)-mean(b);if(Math.abs(d)<minEffect||!d)return false;
 const sign=Math.sign(d);
 for(let i=0;i<a.length;i++)if(Math.sign(mean(a.filter((_,j)=>j!==i))-mean(b))!==sign)return false;
 for(let i=0;i<b.length;i++)if(Math.sign(mean(a)-mean(b.filter((_,j)=>j!==i)))!==sign)return false;
 return true;
}
function effects(f,o,b,w,threshold){
 const F=mean(f),O=mean(o),B=mean(b),W=mean(w);
 const fw=F-W,fo=F-O,light=W-B,batch=O-B;
 const same=Math.sign(fw)===Math.sign(fo)&&fw!==0&&fo!==0;
 return {fw,fo,light,batch,closure:(fw-fo)-(batch-light),same,stableBoth:same&&stable(f,w,threshold)&&stable(f,o,threshold)};
}
function summary(rows){
 if(!rows.length)throw Error("empty shared universe");
 let same=0,stableBoth=0,flip=0,zero=0,maxClosure=0;
 const names=["fw","fo","light","batch"];
 const metrics=Object.fromEntries(names.map(k=>[k,{median:median(rows.map(r=>r[k])),median_absolute:median(rows.map(r=>Math.abs(r[k])))}]));
 for(const r of rows){if(r.same)same++;else if(!r.fw||!r.fo)zero++;else flip++;if(r.stableBoth)stableBoth++;maxClosure=Math.max(maxClosure,Math.abs(r.closure));}
 return {features:rows.length,same_direction:same,opposite_direction:flip,zero,stable_both:stableBoth,agreement_nonzero:same+flip?same/(same+flip):null,max_algebra_closure_error:maxClosure,metrics};
}

process.umask(0o077);
const root=process.argv[2];if(!root)throw Error("usage: node rr7-sensitivity.mjs /path/to/run");
const receipts=JSON.parse(await readFile(join(root,"receipts.json"),"utf8"));
const out=await mkdtemp(join(root,"rr7-sensitivity-"));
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


const id="OSD-253",m=await load(id,"metadata"),c=await load(id,"data"),q=inspect(m,c,id);
if(q.report.status!=="STRUCTURAL_QC_PASS")throw Error("QC blocked");
const fv="study.factor value.";
const result={status:"RETROSPECTIVE_EXPLORATORY_ONLY",threshold:0.5,filter:"CPM >= 1 in at least half the samples of EACH of the four groups",normalizations:["log2(CPM+1)","log2(CPM+1) minus per-sample median across fixed filtered universe"],strata:[],limitations:["Threshold and normalization sensitivity chosen after preliminary analysis; not preregistered confirmation","No independent-animal/cage proof; leave-one-record-out is a sensitivity check, not uncertainty estimation","Original-vs-rerun blue contrast includes cohort, batch and other differences, not pure batch effect","White-vs-blue rerun contrast not necessarily causal lighting effect; verify assignment and protocol","No gene annotation, formal significance, multiple testing or novel discovery claim"]};
for(const [strain,tag] of [["C3H/HeJ","C3H"],["C57BL/6J","C57"]])for(const day of [25,75]){
 const specs=[["Space Flight","White light"],["Ground Control","Blue Light"],["Ground Control Rerun","Blue Light"],["Ground Control Rerun","White light"]];
 const groups=specs.map(([group,light])=>m.data.flatMap((row,i)=>{const r=Object.fromEntries(m.columns.map((k,j)=>[k,row[j]]));return r[fv+"strain"]===strain&&r[fv+"duration"]==="~"+day+" {day}"&&r[fv+"spaceflight"]===group&&r[fv+"treatment"]===light?[i]:[];}));
 if(groups.some(g=>g.length<3)||new Set(groups.flat()).size!==groups.flat().length)throw Error("invalid group assignment");
 const all=groups.flat(), lengths=groups.map(g=>g.length);
 const universe=[];
 for(const row of c.data){
  const cpm=groups.map(g=>g.map(i=>row[q.pos[i]]*1e6/q.sums[i]));
  if(!cpm.every(g=>g.filter(x=>x>=1).length>=Math.ceil(g.length/2)))continue;
  universe.push({feature:row[q.feature],v:cpm.map(g=>g.map(x=>Math.log2(1+x))).flat()});
 }
 if(!universe.length)throw Error("empty filtered universe");
 const centers=all.map((_,i)=>median(universe.map(r=>r.v[i])));
 const strata={strain,day,group_sizes:Object.fromEntries(["flight_white","original_blue","rerun_blue","rerun_white"].map((k,i)=>[k,lengths[i]])),normalizations:[]};
 for(const centered of [false,true]){
 const rows=universe.map(r=>{const v=r.v.map((x,i)=>centered?x-centers[i]:x);let offset=0;const g=lengths.map(n=>{const a=v.slice(offset,offset+n);offset+=n;return a;});return {feature:r.feature,...effects(...g,result.threshold)}});
 const name=tag+"-"+day+"-"+(centered?"median-centered":"logcpm")+".json";
 const raw=JSON.stringify(rows)+"\n";await writeFile(join(out,name),raw,{flag:"wx",mode:0o600});
 strata.normalizations.push({name:centered?"median-centered":"logcpm",...summary(rows),file:name,sha256:createHash("sha256").update(raw).digest("hex")});
 }
 result.strata.push(strata);
}
await writeFile(join(out,"sensitivity-summary.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx",mode:0o600});
console.log(JSON.stringify(result,null,2));console.log("OUTPUT="+out);
