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

function mean(a){return a.reduce((s,x)=>s+x,0)/a.length}
function sd(a){const m=mean(a);return Math.sqrt(mean(a.map(v=>(v-m)**2)))}
function metrics(panel){
 const n=panel.length;if(!n)throw Error("empty panel");
 const a=panel.map(r=>r.dir*r.effects[0]),b=panel.map(r=>r.dir*r.effects[1]);
 return {young:mean(a),old:mean(b),both_positive:a.filter((v,i)=>v>0&&b[i]>0).length,both_ge_0_5:a.filter((v,i)=>v>=0.5&&b[i]>=0.5).length};
}
function rng(seed){let s=seed>>>0;return ()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return (s>>>0)/4294967296}}
function matchPools(targets,background,k){
 if(background.length<k)throw Error("insufficient background");
 const scales=targets[0].match.map((_,i)=>sd(background.map(r=>r.match[i]))||1);
 return targets.map(t=>background.map(r=>({r,d:r.match.reduce((s,v,i)=>s+((v-t.match[i])/scales[i])**2,0)})).sort((a,b)=>a.d-b.d||(a.r.feature<b.r.feature?-1:a.r.feature>b.r.feature?1:0)).slice(0,k));
}
function draw(targets,pools,rand){
 const used=new Set(),panel=[];
 for(let i=0;i<targets.length;i++){
  const options=pools[i].filter(x=>!used.has(x.r.feature));
  if(!options.length)throw Error("matching pool exhausted");
  const x=options[Math.floor(rand()*options.length)];
  used.add(x.r.feature);panel.push({...x.r,dir:targets[i].dir,distance:x.d});
 }
 return panel;
}

process.umask(0o077);
const [root,transferDir,lockedDir]=process.argv.slice(2);if(!root||!transferDir||!lockedDir)throw Error("usage: node rr17-matched-panels.mjs acquisition-dir rr7-transfer-dir rr17-dir");
const receipts=JSON.parse(await readFile(join(root,"receipts.json"),"utf8"));
const out=await mkdtemp(join(lockedDir,"matched-panels-"));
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


async function pinned(dir,file,hash){const b=await readFile(join(dir,file));if(createHash("sha256").update(b).digest("hex")!==hash)throw Error("pinned receipt mismatch "+file);return JSON.parse(b);}
const selection=await pinned(transferDir,"feature-overlap.json","c9fa12c8d2b4e00415429bff3b9db4863b451d1ed1005f66c3cca2fd1f310635");
const locked=await pinned(lockedDir,"locked-transfer.json","8029f3b79503b1ef65b52067c8a888ac08e332f24ff7424f998eef62bf84b5d7");
const selected=selection.tiers.find(t=>t.k===2).rows,excluded=new Set(selection.tiers.find(t=>t.k===1).rows.map(r=>r.feature)),universe=new Set(selection.feature_rows.filter(r=>r.available===4).map(r=>r.feature));
if(selected.length!==41||universe.size!==12132||excluded.size!==296||new Set(selected.map(r=>r.feature)).size!==41||selected.some(r=>!excluded.has(r.feature)||!universe.has(r.feature)||r.up*r.down!==0||Math.max(r.up,r.down)<2||r.normalizationConflict!==0))throw Error("selection mismatch");
const dirs=new Map(selected.map(r=>[r.feature,r.up>0?1:-1]));
const id="OSD-771",m=await load(id,"metadata"),c=await load(id,"data"),q=inspect(m,c,id);if(q.report.status!=="STRUCTURAL_QC_PASS")throw Error("QC blocked");
const fv="study.factor value.",meta=m.data.map((row,i)=>{const r=Object.fromEntries(m.columns.map((k,j)=>[k,row[j]]));return {i,...assessName(r["id.sample name"],r[fv+"age"],r[fv+"spaceflight"],r[fv+"euthanasia location"])}});
const groups=["YNG","OLD"].map(age=>["FLT","GC"].map(g=>{const a=meta.filter(r=>r.arm==="ISS-T"&&r.age===age&&r.group===g);if(a.length!==5||a.some(r=>r.issues.length))throw Error("group mismatch");return a.map(r=>r.i)}));
const targets=[],background=[];
for(const row of c.data){
 const feature=row[q.feature];if(!universe.has(feature)||(!dirs.has(feature)&&excluded.has(feature)))continue;
 const cpm=i=>row[q.pos[i]]*1e6/q.sums[i];
 if(!groups.every(g=>g.flat().filter(i=>cpm(i)>=1).length>=5))continue;
 const logs=groups.map(g=>g.map(a=>a.map(i=>Math.log2(1+cpm(i)))));
 const match=logs.flatMap(g=>[mean(g.flat()),sd(g.flat())]); // ignores flight/ground labels for matching
 const effects=logs.map(g=>mean(g[0])-mean(g[1]));
 const item={feature,match,effects};
 if(dirs.has(feature))targets.push({...item,dir:dirs.get(feature)});else background.push(item);
}
if(targets.length!==41)throw Error("locked panel coverage changed");
targets.sort((a,b)=>a.feature<b.feature?-1:a.feature>b.feature?1:0);
const observed=metrics(targets);
if(Math.abs(observed.young-locked.strata[0].score_delta)>1e-10||Math.abs(observed.old-locked.strata[1].score_delta)>1e-10||observed.both_positive!==28||observed.both_ge_0_5!==12)throw Error("locked score reconciliation failed");
const trials=1000,seed=7712026,k=100,pools=matchPools(targets,background,k),rand=rng(seed),runs=[];
for(let i=0;i<trials;i++){const panel=draw(targets,pools,rand);runs.push({trial:i,...metrics(panel),mean_squared_standardized_match_distance:mean(panel.map(r=>r.distance)),features:panel.map(r=>({feature:r.feature,dir:r.dir}))});}
const tol=1e-12;
const counts={young_at_least:runs.filter(r=>r.young>=observed.young-tol).length,old_at_least:runs.filter(r=>r.old>=observed.old-tol).length,both_scores_at_least:runs.filter(r=>r.young>=observed.young-tol&&r.old>=observed.old-tol).length,both_positive_count_at_least:runs.filter(r=>r.both_positive>=observed.both_positive).length,both_ge_0_5_count_at_least:runs.filter(r=>r.both_ge_0_5>=observed.both_ge_0_5).length};
const detail=JSON.stringify({targets,observed,runs})+"\n";await writeFile(join(out,"matched-panels.json"),detail,{flag:"wx",mode:0o600});
const result={status:"RETROSPECTIVE_MATCHED_BACKGROUND_BENCHMARK_ONLY",trials,seed,nearest_neighbors:k,background_eligible:background.length,selected:41,positive_signs:targets.filter(r=>r.dir>0).length,negative_signs:targets.filter(r=>r.dir<0).length,observed,counts,mean_random_panel_match_distance:mean(runs.map(r=>r.mean_squared_standardized_match_distance)),detail_sha256:createHash("sha256").update(detail).digest("hex"),limitations:["Retrospective benchmark using OSD771 pooled label-blind expression means and SDs within age; no independent confirmation","Excludes all RR7 tier1 features, preserves sign counts, no replacement within a panel; panels can overlap across trials","Nearest-neighbor matching does not preserve gene correlation, pathway composition or annotation","Exceedance fractions are descriptive and not calibrated p-values; no animal/cage exchangeability established","LAR excluded; no clinical or age-interaction inference"]};
await writeFile(join(out,"summary.json"),JSON.stringify(result,null,2)+"\n",{flag:"wx",mode:0o600});console.log(JSON.stringify(result,null,2));console.log("OUTPUT="+out);
