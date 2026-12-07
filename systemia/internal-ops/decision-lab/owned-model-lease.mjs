// Single bounded owner-local model lease, invoked only by the admitted company cycle.
// Not a scheduler, resident service, or general-purpose inference gateway.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {createHash,randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {runLocalReview} from './local-review.mjs';
const expected='7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5';
const minKiB=4194304;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export function checkMemory(text){
 const v=/^MemAvailable:\s+(\d+)\s+kB/m.exec(text);
 return !!v&&Number(v[1])>=minKiB;
}
function privateDirectory(p){
 fs.mkdirSync(p,{recursive:true,mode:0o700});
 const s=fs.lstatSync(p);
 if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid()||(s.mode&0o077)!==0||fs.realpathSync(p)!==p)throw Error('lease_private_root_held');
}
function asset(p,executable=false){
 const s=fs.lstatSync(p);
 if(!s.isFile()||s.isSymbolicLink()||s.uid!==process.getuid())throw Error('lease_asset_held');
 if(executable)fs.accessSync(p,fs.constants.X_OK);
 return s;
}
function digest(file){
 return new Promise((resolve,reject)=>{
  const h=createHash('sha256'),r=fs.createReadStream(file);
  r.on('data',b=>h.update(b));r.on('error',reject);r.on('end',()=>resolve(h.digest('hex')));
 });
}
async function portFree(){
 return new Promise((resolve,reject)=>{
  const s=net.createServer();
  s.once('error',()=>reject(Error('lease_port_occupied')));
  s.listen(8080,'127.0.0.1',()=>s.close(e=>e?reject(Error('lease_port_occupied')):resolve()));
 });
}
export function acquireLease(root){
 privateDirectory(root);
 const lock=path.join(root,'model.lock');
 try{fs.mkdirSync(lock,{mode:0o700});}catch(e){if(e?.code==='EEXIST')throw Error('lease_busy');throw e;}
 return lock;
}
export function releaseLease(lock){
 fs.rmdirSync(lock);
}
async function stop(child){
 if(!child?.pid||child.exitCode!==null||child.signalCode!==null)return;
 const done=new Promise(resolve=>child.once('exit',resolve));
 try{process.kill(-child.pid,'SIGTERM');}catch(e){if(e.code!=='ESRCH')throw e;}
 await Promise.race([done,sleep(5000)]);
 if(child.exitCode===null&&child.signalCode===null){
  try{process.kill(-child.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}
  await Promise.race([done,sleep(3000)]);
 }
 if(child.exitCode===null&&child.signalCode===null)throw Error('lease_cleanup_held');
}
export async function runOwnedLease(){
 if(process.env.SYSTEMIA_INTERNAL_OPS_ON_DEMAND_MODEL!=='true')throw Error('lease_not_admitted');
 // Prefer an already-admitted shared endpoint. Never launch a competing provider.
 if(process.env.SYSTEMIA_INTERNAL_OPS_MODEL_KEY_FILE)return runLocalReview();
 if(!checkMemory(fs.readFileSync('/proc/meminfo','utf8')))throw Error('lease_memory_held');
 const home=os.homedir();
 const root=path.join(home,'.local/state/evercraft/shared-model-lease');
 const lock=acquireLease(root);
 let child=null,keyFile=null,log=null,stopped=false,interrupted=false;
 const abort=()=>{interrupted=true;if(child?.pid){try{process.kill(-child.pid,'SIGTERM');}catch{}}};
 process.once('SIGTERM',abort);process.once('SIGINT',abort);
 try{
  const ai=path.join(home,'.local/state/evercraft/eo001-sovereign-staging/verified-3zjvwku2/stage-root/opt/evercraft-ai');
  const model=path.join(ai,'models/node001/Qwen3-4B-Q4_K_M.gguf');
  const runtime=path.join(ai,'runtime/llama.cpp-b10751-x86_64/payload/llama-b10751');
  const server=path.join(runtime,'llama-server');
  if(asset(model).size!==2497280256||await digest(model)!==expected)throw Error('lease_model_integrity_held');
  asset(server,true);
  if(interrupted)throw Error('lease_interrupted');
  await portFree();
  if(!checkMemory(fs.readFileSync('/proc/meminfo','utf8')))throw Error('lease_memory_held');
  keyFile=path.join(lock,'key');const key=randomBytes(32).toString('hex');
  fs.writeFileSync(keyFile,key+'\n',{flag:'wx',mode:0o600});
  log=fs.openSync(path.join(lock,'server.log'),'wx',0o600);
  child=spawn(server,['--api-key-file',keyFile,'--model',model,'--alias','leiland-qwen3-4b','--host','127.0.0.1','--port','8080','--ctx-size','2048','--threads','2','--parallel','1','--n-gpu-layers','0','--no-webui'],{cwd:runtime,env:{PATH:process.env.PATH||'/usr/bin:/bin',HOME:home,LD_LIBRARY_PATH:runtime},stdio:['ignore',log,log],detached:true});
  let failed=false;child.once('error',()=>{failed=true;});
  const deadline=Date.now()+45000;
  let ready=false;
  while(Date.now()<deadline&&!interrupted&&!failed&&child.exitCode===null){
   try{
    const r=await fetch('http://127.0.0.1:8080/v1/models',{headers:{authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(1500)});
    const b=r.ok?await r.json():null;
    if(b?.data?.some(m=>m.id==='leiland-qwen3-4b')){ready=true;break;}
   }catch{}
   await sleep(500);
  }
  if(!ready||interrupted||failed||child.exitCode!==null)throw Error('lease_readiness_held');
  const noAuth=await fetch('http://127.0.0.1:8080/v1/chat/completions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({model:'leiland-qwen3-4b',messages:[{role:'user',content:'test'}],max_tokens:1}),redirect:'error',signal:AbortSignal.timeout(3000)});
  if(![401,403].includes(noAuth.status))throw Error('lease_auth_held');
  const result=await runLocalReview({keyFile});
  if(interrupted||child.exitCode!==null)throw Error('lease_interrupted');
  return result;
 }finally{
  try{await stop(child);stopped=true;}finally{
   if(log!==null)fs.closeSync(log);
   if(stopped){
    if(keyFile&&fs.existsSync(keyFile))fs.unlinkSync(keyFile);
    const lf=path.join(lock,'server.log');
    if(fs.existsSync(lf))fs.unlinkSync(lf);
    releaseLease(lock);
   }
   process.removeListener('SIGTERM',abort);process.removeListener('SIGINT',abort);
  }
 }
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{console.log(JSON.stringify(await runOwnedLease()));}
 catch(e){const m=String(e?.message||'');console.error(/^(lease|model|llama|local)_[a-z_]{1,70}$/.test(m)?m:'lease_held');process.exitCode=1;}
}
