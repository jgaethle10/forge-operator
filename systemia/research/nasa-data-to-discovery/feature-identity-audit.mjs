// Critical feature identity and synthetic spike-in audit; local read-only inputs.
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





function kind(id){if(/^ERCC[-_]\d+(?:\.\d+)?$/i.test(id))return "ERCC_CONTROL";if(/^ENSMUSG\d+(?:\.\d+)?$/.test(id))return "MOUSE_ENSEMBL_GENE";return "UNCLASSIFIED";}
function tally(ids){const t={ERCC_CONTROL:0,MOUSE_ENSEMBL_GENE:0,UNCLASSIFIED:0};for(const id of ids)t[kind(id)]++;return t;}
function diff(a,b){return [...a].filter(x=>!b.has(x));}
function stats(v){return {min:Math.min(...v),max:Math.max(...v),mean:v.reduce((a,b)=>a+b,0)/v.length};}
process.umask(0o077);
const [root,transfer,rr1,heart,coverage]=process.argv.slice(2);
if(!root||!transfer||!rr1||!heart||!coverage)throw Error("five run directories required");
async function pinned(dir,file,sha){const b=await readFile(join(dir,file));if(createHash("sha256").update(b).digest("hex")!==sha)throw Error("pinned hash mismatch "+file);return JSON.parse(b);}
const lock=await pinned(transfer,"feature-overlap.json","c9fa12c8d2b4e00415429bff3b9db4863b451d1ed1005f66c3cca2fd1f310635");
const cov=await pinned(coverage,"coverage.json","7636fce14929759eeea3ccaa2c53d955e6101b90607d0115ae909d05a435d7aa");
const sel=lock.tiers.find(t=>t.k===2).rows,ids=sel.map(r=>r.feature);
if(ids.length!==41||new Set(ids).size!==41||cov.rows.length!==41||cov.rows.some(r=>!ids.includes(r.feature)))throw Error("panel mismatch");
const datasets=[],sets=new Map();
for(const [dir,id] of [[root,"OSD-102"],[root,"OSD-163"],[root,"OSD-253"],[root,"OSD-457"],[root,"OSD-771"],[heart,"OSD-580"],[rr1,"OSD-100"],[rr1,"OSD-105"]]){
 const receipts=JSON.parse(await readFile(join(dir,"receipts.json"),"utf8"));
 const m=await load(dir,receipts,id,"metadata"),c=await load(dir,receipts,id,"data"),q=inspect(m,c,id);
 if(q.report.status!=="STRUCTURAL_QC_PASS")throw Error(id+" structural QC failed");
 const all=new Set(c.data.map(r=>r[q.feature]));sets.set(id,all);
 const sums=Array(q.pos.length).fill(0),mouse=Array(q.pos.length).fill(0);
 for(const r of c.data){const k=kind(r[q.feature]);if(k==="ERCC_CONTROL"||k==="MOUSE_ENSEMBL_GENE")for(let i=0;i<q.pos.length;i++)(k==="ERCC_CONTROL"?sums:mouse)[i]+=r[q.pos[i]];}
 datasets.push({id,samples:q.pos.length,features:all.size,classes:tally(all),panel_present:tally(ids.filter(x=>all.has(x))),panel_absent:tally(ids.filter(x=>!all.has(x))),ercc_fraction:stats(sums.map((v,i)=>v/q.sums[i])),mouse_ensembl_fraction:stats(mouse.map((v,i)=>v/q.sums[i])),unclassified_examples:[...all].filter(x=>kind(x)==="UNCLASSIFIED").slice(0,12)});
}
const rr1base=sets.get("OSD-102"),rr7=sets.get("OSD-253"),rr17=sets.get("OSD-771");
const missing=ids.filter(x=>["OSD-102","OSD-100","OSD-105"].every(id=>!sets.get(id).has(x)));
if(missing.length!==24)throw Error("coverage mismatch");
const patterns=cov.rows.map(r=>({feature:r.feature,class:kind(r.feature),pattern:["OSD-102","OSD-100","OSD-105","OSD-771-YNG","OSD-771-OLD","OSD-580-YNG","OSD-580-OLD"].map(id=>!r.effects[id]?"M":r.effects[id].eligible?"1":"0").join("")}));
if(patterns.filter(r=>r.pattern==="MMM1111").length!==24)throw Error("pattern mismatch");
const result={status:"FEATURE_IDENTITY_AUDIT_ONLY",panel_classes:tally(ids),tiers:lock.tiers.map(t=>({k:t.k,classes:tally(t.rows.map(r=>r.feature))})),missing_rr1_panel_classes:tally(missing),all_seven_eligible_classes:tally(patterns.filter(r=>r.pattern==="1111111").map(r=>r.feature)),datasets,reference_set_differences:[{a:"OSD-253",b:"OSD-102",only_a:tally(diff(rr7,rr1base)),only_b:tally(diff(rr1base,rr7))},{a:"OSD-771",b:"OSD-102",only_a:tally(diff(rr17,rr1base)),only_b:tally(diff(rr1base,rr17))}],biological_panel_gate:ids.every(x=>kind(x)==="MOUSE_ENSEMBL_GENE")?"IDENTIFIER_PATTERN_PASS_ANNOTATION_PENDING":"BLOCKED_NON_MOUSE_OR_UNCLASSIFIED_FEATURES",limitations:["Classification uses exact ID patterns, not authoritative gene annotation mapping; unknown IDs remain unknown.","ERCC controls are synthetic RNA spike-ins and must not be interpreted as endogenous molecular responses.","All previous scores used full library sums including any controls; if contamination exists, rerun selection and normalization from source, not just delete controls from final panel.","No independent validation or biological interpretation from this audit."]};
const out=await mkdtemp(join(root,"feature-identity-audit-"));const raw=JSON.stringify({...result,patterns,missing_rr1:missing},null,2)+"\n";await writeFile(join(out,"identity.json"),raw,{flag:"wx",mode:0o600});console.log(JSON.stringify({...result,output_sha256:createHash("sha256").update(raw).digest("hex")},null,2));console.log("OUTPUT="+out);
