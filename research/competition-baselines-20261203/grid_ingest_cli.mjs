// Local operator CLI. Keep the licensed data repo outside forge-operator.
import {spawn} from "node:child_process";
import {realpath,stat} from "node:fs/promises";
import {resolve,dirname,basename,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {joinCastStreams,fixtureChecks} from "./grid_ingest.mjs";

async function* compressedRows(path, maxLine=32*1024*1024) {
 const cp=spawn("zstd",["-dc","--",path],{stdio:["ignore","pipe","ignore"]});
 const result=new Promise(resolve=>{cp.once("error",()=>resolve(false));cp.once("close",code=>resolve(code===0));});
 let pending=Buffer.alloc(0);
 try {
  for await(const chunk of cp.stdout){
   let start=0;
   for(let i=0;i<chunk.length;i++)if(chunk[i]===10){
    const tail=chunk.subarray(start,i);
    if(pending.length+tail.length>maxLine)throw Error("JSONL line budget exceeded");
    const line=Buffer.concat([pending,tail]);pending=Buffer.alloc(0);start=i+1;
    if(line.length)yield JSON.parse(line.toString("utf8"));
   }
   const tail=chunk.subarray(start);
   if(pending.length+tail.length>maxLine)throw Error("JSONL line budget exceeded");
   pending=Buffer.concat([pending,tail]);
  }
  if(pending.length)yield JSON.parse(pending.toString("utf8"));
  if(!await result)throw Error("zstd decompression failed");
 }finally{
  if(cp.exitCode===null&&cp.signalCode===null)cp.kill();
  await result;
 }
}
async function main(){
 const args=process.argv.slice(2);
 if(args.length===1&&args[0]==="--self-test"){
  const r=await fixtureChecks();console.log(JSON.stringify(r,null,2));process.exitCode=Number(r.passed!==r.total);return;
 }
 if(args.length!==2)throw Error("Usage: node grid_ingest_cli.mjs /external/data/val/events_ID_grid.jsonl.zst /external/data/val-ability-supplements/ID.jsonl.zst");
 const project=await realpath(resolve(dirname(fileURLToPath(import.meta.url)),"../.."));
 const paths=await Promise.all(args.map(p=>realpath(p)));
 for(const p of paths){
  if(p===project||p.startsWith(project+sep))throw Error("Licensed data must be stored outside the project");
  const st=await stat(p);
  if(!st.isFile()||!p.endsWith(".zst")||st.size>5*1024*1024)throw Error("Expected bounded compressed regular file");
 }
 const feed=basename(paths[0]).match(/^events_(\d+)_grid\.jsonl\.zst$/);
 const supp=basename(paths[1]).match(/^(\d+)\.jsonl\.zst$/);
 if(!feed||!supp||feed[1]!==supp[1])throw Error("Mismatched feed/supplement filenames");
 const report=await joinCastStreams(compressedRows(paths[1]),compressedRows(paths[0]));
 console.log(JSON.stringify(report,null,2));
}
main().catch(err=>{console.error("GRID preflight failed; inspect local source and inputs. "+(err instanceof SyntaxError?"Invalid JSONL.":String(err.message).startsWith("spawn ")? "Decoder unavailable.": "Input or runtime gate failed."));process.exitCode=1;});
