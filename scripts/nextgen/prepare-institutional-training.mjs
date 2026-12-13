// Owner-local commissioning inventory; does not grant authority or dispatch.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const pin='24880115b818a61896fe7bcadcffc063ead30129';
const home=os.userInfo().homedir;
const source=path.join(home,'.local/share/evercraft/releases/forge-operator',pin);
const state=path.join(home,'.local/state/evercraft');
const run=(file,args)=>execFileSync(file,args,{encoding:'utf8',timeout:5000,maxBuffer:65536}).trim();
const pid=()=>Number(run('systemctl',['--user','show','evercraft-local-organism.service','-p','MainPID','--value']));
const hash=b=>'sha256:'+createHash('sha256').update(b).digest('hex');
assert.equal(os.hostname(),'NextGen');
const before=pid();
assert.ok(before>1);
assert.equal(fs.readlinkSync('/proc/'+before+'/cwd'),source);
assert.equal(run('git',['-C',source,'rev-parse','HEAD']),pin);
assert.equal(run('git',['-C',source,'status','--porcelain']),'');
assert.equal(run('systemctl',['--user','is-active','evercraft-local-organism-health.timer']),'active');
const h=await fetch('http://127.0.0.1:4322/health',{redirect:'error',signal:AbortSignal.timeout(3000)});
const health=await h.json();
assert.ok(h.ok&&health.ok===true&&health.service==='raven-inference-gateway');
assert.equal(health.provider,'ollama');
assert.equal(health.model,'qwen2.5:1.5b');
assert.equal(health.loopback_only,true);
assert.equal(health.local_only_constraint_supported,true);
assert.equal(health.university_training_profile,'university-training-json-v1');
assert.equal(health.external_side_effects_authorized,false);
const {prepareLocalTrainingHandoff,localTrainingLeaseBinding}=await import(pathToFileURL(path.join(source,'systemia/boardroom/local-training-handoff.mjs')).href);
const missionPath=path.join(source,'systemia/university/fixtures/academy-experimental-design-001.mission.json');
const missionBytes=fs.readFileSync(missionPath);
const roundId='commissioning-'+randomUUID();
const handoff=prepareLocalTrainingHandoff({mission:JSON.parse(missionBytes),agentId:'research-candidate',roundId,repoRoot:source});
const b=localTrainingLeaseBinding({handoff,repoRoot:source});
assert.equal(handoff.dispatchAuthorized,false);
assert.equal(handoff.workerRequest.maxCalls,1);
assert.equal(handoff.workerRequest.contextAccess,false);
const routeStatus={public_ledger_registered:false,private_ledgers_examined:0,private_registered_matches:0,scan_bounded:false};
function checkLedger(file,isPublic=false){
 try{
  const s=fs.lstatSync(file);
  if(!s.isFile()||s.isSymbolicLink()||s.uid!==process.getuid()||s.size>2*1024*1024||(s.mode&0o022)!==0)return;
  const o=JSON.parse(fs.readFileSync(file,'utf8'));
  if(typeof o.schema!=='string'||!o.schema.startsWith('evercraft.direct-door-readiness.')||!Array.isArray(o.products))return;
  const rows=o.products.filter(x=>x.slug==='university-training');
  const matches=rows.length===1&&rows[0].preferred_route?.registered_dispatcher==='university-training';
  if(isPublic)routeStatus.public_ledger_registered=matches;
  else{routeStatus.private_ledgers_examined++;if(matches)routeStatus.private_registered_matches++;}
 }catch{}
}
checkLedger(path.join(source,'public/.well-known/evercraft-direct-door-readiness.json'),true);
let count=0;
const roots={passport:0,identity:0,gate:0,meter:0};
function walk(dir,depth){
 if(depth>9||routeStatus.scan_bounded)return;
 let entries;
 try{const s=fs.lstatSync(dir);if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid())return;entries=fs.readdirSync(dir,{withFileTypes:true});}catch{return}
 for(const e of entries){
  if(++count>20000){routeStatus.scan_bounded=true;return}
  if(e.isSymbolicLink())continue;
  const p=path.join(dir,e.name);
  if(e.isDirectory()){
   if(['.git','node_modules','blobs','objects','cache','history','archives'].includes(e.name))continue;
   for(const [key,re] of Object.entries({passport:/passport/i,identity:/identity/i,gate:/execution[-_]gate/i,meter:/meter/i}))if(re.test(e.name))roots[key]++;
   walk(p,depth+1);
  }else if(e.isFile()&&/^(?:routes|route[-_]ledger|(?:evercraft[-_])?direct[-_]door[-_]readiness)\.json$/i.test(e.name))checkLedger(p);
 }
}
walk(state,0);
const root=path.join(home,'.local/share/evercraft/storage/research/superteam');
const st=fs.lstatSync(root);
assert.ok(st.isDirectory()&&!st.isSymbolicLink()&&st.uid===process.getuid());
assert.equal(fs.realpathSync(root),root);
const out=fs.mkdtempSync(path.join(root,'institutional-first-round.'));
fs.chmodSync(out,0o700);
function write(name,value){
 const file=path.join(out,name),fd=fs.openSync(file,'wx',0o600);
 try{fs.writeFileSync(fd,JSON.stringify(value,null,2)+'\n');fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
write('handoff.private.json',handoff);
const report={schema:'evercraft.university.commissioning-preparation.v1',release:pin,round_id:roundId,mission_sha256:hash(missionBytes),packet_hash:handoff.workerRequest.packetHash,prompt_hash:handoff.workerRequest.promptHash,request_fingerprint:b.fingerprint,lease_id:b.leaseId,resource_ref:b.resource,model:health.model,structured_profile:health.university_training_profile,route_inventory:routeStatus,state_directory_counts:roots,source_fixture:'public_synthetic_reproducibility',status:'held_pending_registered_worker_and_execution_gate',actual_route_binding_verified:false,passport_grant_verified:false,owned_allocation_verified:false,execution_authorized:false,model_calls:0};
assert.equal(pid(),before);
write('commissioning.json',report);
console.log(JSON.stringify({...report,workspace:out},null,2));
