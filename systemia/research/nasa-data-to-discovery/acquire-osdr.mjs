// NASA public data acquisition only. No production changes or biological claims.
// Node 20+. Usage: node acquire-osdr.mjs [--counts] [OSD-102 ...]
// Output is a fresh private run directory beneath EVERCRAFT_NASA_DATA_DIR or ~/.local/state/evercraft/nasa-data-to-discovery.
import {mkdir,writeFile,mkdtemp} from "node:fs/promises";
import {homedir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
function validateTable(x) {
  if (!x || !Array.isArray(x.columns) || !Array.isArray(x.data) || !x.columns.length || !x.data.length) throw Error("missing or empty table");
  if (!x.columns.every(c=>typeof c==="string" && c.length) || new Set(x.columns).size!==x.columns.length) throw Error("invalid or duplicate columns");
  if (!x.data.every(r=>Array.isArray(r)&&r.length===x.columns.length)) throw Error("row width mismatch");
  return {rows:x.data.length,columns:x.columns.length};
}
const permitted=new Set(["OSD-102","OSD-163","OSD-253","OSD-462","OSD-457","OSD-771","OSD-100","OSD-105"]);
const args=process.argv.slice(2),counts=args.includes("--counts");
const ids=args.filter(x=>x!=="--counts");
if(ids.some(x=>!permitted.has(x))) throw Error("accession not in reviewed candidate inventory");
const chosen=[...new Set(ids.length?ids:["OSD-102","OSD-163","OSD-253","OSD-462","OSD-457","OSD-771"])];
process.umask(0o077);
const root=process.env.EVERCRAFT_NASA_DATA_DIR||join(homedir(),".local/state/evercraft/nasa-data-to-discovery");
await mkdir(root,{recursive:true,mode:0o700});
const out=await mkdtemp(join(root,"run-"));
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
for(const id of chosen){await retrieve(id,"metadata");if(counts&&receipts.at(-1).status==="TABLE_ACQUIRED_UNQUALIFIED")await retrieve(id,"data");}
console.log("OUTPUT="+out);
if(receipts.some(r=>r.status==="FAILED"))process.exitCode=1;
// A successful receipt is not sample qualification. Review animal IDs, assay, treatment,
// habitat/cage, timing, lighting, strain, age, sex and matching controls before analysis.
