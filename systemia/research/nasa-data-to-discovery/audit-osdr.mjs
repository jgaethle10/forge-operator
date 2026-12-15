// Read-only raw data audit; no statistical or biological conclusions.
import {readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {createHash} from "node:crypto";
function audit(meta, counts) {
  const n=meta.data.length;
  const labels=counts.columns;
  const exact=[];
  const candidates=[["index",meta.index],...meta.columns.map((c,i)=>[c,meta.data.map(r=>r[i])])];
  for(const [field,values] of candidates){
    if(!Array.isArray(values)||values.length!==n)continue;
    if(values.some(v=>typeof v!=="string"&&typeof v!=="number"))continue;
    const keys=values.map(String);
    if(new Set(keys).size!==n)continue;
    const matched=keys.filter(k=>labels.includes(k)).length;
    if(matched)exact.push({field,matched,total:n,full:matched===n,extra_columns:labels.filter(k=>!keys.includes(k))});
  }
  const summaries=meta.columns.map((field,i)=>{
    const freq=new Map();
    for(const row of meta.data){const k=JSON.stringify(row[i])??"undefined";freq.set(k,(freq.get(k)||0)+1)}
    return {field,distinct:freq.size,values:freq.size<=30?[...freq]:null};
  });
  const full=exact.filter(x=>x.full);
  let invalid=0, fractional=0, zeroLibraries=null, duplicateFeatureIds=null;
  if(full.length && labels.length===n+1 && full.every(x=>JSON.stringify(x.extra_columns)===JSON.stringify(full[0].extra_columns))){
    const feature=labels.indexOf(full[0].extra_columns[0]), totals=Array(labels.length).fill(0),seen=new Set();
    duplicateFeatureIds=0;
    for(const row of counts.data){
      const key=row[feature]; if(seen.has(key))duplicateFeatureIds++;seen.add(key);
      for(let i=0;i<row.length;i++)if(i!==feature){
        const v=row[i];
        if(typeof v!=="number"||!Number.isFinite(v)||v<0){invalid++;continue;}
        if(!Number.isInteger(v))fractional++;
        totals[i]+=v;
      }
    }
    zeroLibraries=totals.filter((v,i)=>i!==feature&&v===0).length;
  }
  return {metadata_rows:n,count_rows:counts.data.length,count_columns:labels.length,exact_candidates:exact,metadata_fields:summaries,metadata_examples:meta.data.slice(0,2),metadata_index_examples:meta.index?.slice(0,2),count_column_examples:labels.slice(0,5),invalid_count_cells:full.length&&zeroLibraries!==null?invalid:null,fractional_count_cells:full.length&&zeroLibraries!==null?fractional:null,zero_libraries:zeroLibraries,duplicate_feature_ids:duplicateFeatureIds};
}
const root=process.argv[2];if(!root)throw Error("usage: node audit-osdr.mjs /path/to/run");
const receipts=JSON.parse(await readFile(join(root,"receipts.json"),"utf8"));
const results=[];
async function read(r){
  if(r.file!==r.id+"-"+r.kind+".json"||!/^OSD-\d+$/.test(r.id))throw Error("unexpected file name");
  const bytes=await readFile(join(root,r.file));
  if(bytes.length!==r.bytes||createHash("sha256").update(bytes).digest("hex")!==r.sha256)throw Error("receipt mismatch");
  const x=JSON.parse(bytes);
  if(r.status==="TABLE_ACQUIRED_UNQUALIFIED"&&(!Array.isArray(x.columns)||!Array.isArray(x.data)||x.columns.length!==r.columns||x.data.length!==r.rows||!x.data.every(row=>Array.isArray(row)&&row.length===x.columns.length)))throw Error("table mismatch");
  return x;
}
for(const r of receipts.filter(x=>x.kind==="metadata")){
  const entry={id:r.id,acquisition_status:r.status};
  try{
    const m=await read(r);
    if(r.status!=="TABLE_ACQUIRED_UNQUALIFIED"){entry.failed_payload=m;results.push(entry);continue;}
    const cr=receipts.find(x=>x.id===r.id&&x.kind==="data"&&x.status==="TABLE_ACQUIRED_UNQUALIFIED");
    if(!cr)throw Error("count receipt missing");
    Object.assign(entry,audit(m,await read(cr)));
    entry.status="AUDITED_NOT_BIOLOGICALLY_QUALIFIED";
  }catch(e){entry.error=String(e);entry.status="AUDIT_FAILED";}
  results.push(entry);
}
const path=join(root,"schema-audit-"+Date.now()+".json");
await writeFile(path,JSON.stringify(results,null,2)+"\n",{flag:"wx",mode:0o600});
console.log(JSON.stringify(results,null,2));console.log("AUDIT="+path);
if(results.some(x=>x.status==="AUDIT_FAILED"))process.exitCode=1;
