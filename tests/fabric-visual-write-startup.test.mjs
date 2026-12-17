import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {startFabricLocalRuntime} from '../systemia/mcp/fabric-local-runtime.mjs';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint} from '../systemia/mcp/fabric-visual-recovery.mjs';
import {materializeVisualBundle} from '../systemia/mcp/fabric-visual-materialization.mjs';
import {visualWitnessSigningBytes} from '../systemia/mcp/fabric-visual-witness-transition.mjs';
const origin='https://fixture.invalid/visuals',storeId='fixture-fabric-write';
const campaign=JSON.parse(fs.readFileSync(new URL('../systemia/graphics-command/campaigns/website-audit-attention.json',import.meta.url),'utf8'));
async function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-fabric-write-')),sessions=[];
 try{
  const auth=path.join(root,'authority');fs.mkdirSync(auth);fs.chmodSync(auth,0o755);
  const lockPath=path.join(auth,'visual.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
  const stateDir=path.join(root,'state');fs.mkdirSync(stateDir,{mode:0o700});
  fs.writeFileSync(path.join(stateDir,'index.html'),'historical landing');
  fs.writeFileSync(path.join(stateDir,'index.json'),'{"count":0}');
  const lockOptions={lockPath,ownerUid:process.getuid()};
  const inventory=()=>inspectVisualCustody({stateDir,origin});
  const seed=materializeVisualBundle({stateDir,origin,lockOptions,kind:'campaign',input:{...campaign,id:'historical-fixture',slug:'historical-fixture'},expectedFingerprint:visualCustodyFingerprint(inventory(),origin)});
  assert.equal(seed.status,'materialized',JSON.stringify(seed));
  const before=inventory();
  const prior={storeId,origin,sequence:8,fingerprint:seed.candidateFingerprint};
  const trustDir=path.join(root,'trusted');fs.mkdirSync(trustDir,{mode:0o700});
  const checkpointPath=path.join(trustDir,'checkpoint.json');fs.writeFileSync(checkpointPath,JSON.stringify(prior),{mode:0o600});
  const keys=crypto.generateKeyPairSync('ed25519');
  const trust={storeId,prior,checkpointPath,publicKeyPem:keys.publicKey.export({type:'spki',format:'pem'})};
  const options={host:'127.0.0.1',port:0,catalog:[],commercialIntakeMode:'standby',faieSurfaceEnabled:false,visualWriterMode:'trusted_write',
   visualStateDir:stateDir,visualOrigin:origin,visualWriterLockOptions:lockOptions,visualWriteTrust:trust,visualIngestToken:'x'.repeat(40)};
  const start=async overrides=>{const s=await startFabricLocalRuntime({...options,...overrides});sessions.push(s);return s;};
  const sign=nextFingerprint=>{
   const body={schema:'evercraft.visual-witness-transition.v1',storeId,origin,sequence:9,previousFingerprint:prior.fingerprint,nextFingerprint};
   return {body,signature:crypto.sign(null,visualWitnessSigningBytes(body),keys.privateKey).toString('base64')};
  };
  const external=()=>spawnSync('/usr/bin/flock',['--exclusive','--nonblock','--conflict-exit-code','75',lockPath,'true']).status;
  const readCheckpoint=()=>JSON.parse(fs.readFileSync(checkpointPath,'utf8'));
  return await fn({root,options,trust,prior,before,inventory,start,sign,external,readCheckpoint});
 }finally{try{await Promise.all(sessions.map(s=>s.close()));}finally{fs.rmSync(root,{recursive:true,force:true});}}
}
const health=async s=>(await fetch(s.url+'/health',{signal:AbortSignal.timeout(5000)})).json();
async function blocked(s){
 for(const route of ['/visuals/','/visuals/index.json','/api/visuals/ingest','/api/visuals/commit']){
  const response=await fetch(s.url+route,{signal:AbortSignal.timeout(5000),...(route.startsWith('/api/')?{method:'POST',headers:{authorization:'Bearer '+'x'.repeat(40),'content-type':'application/json'},body:'{}'}:{})});
  assert.equal(response.status,503,route);assert.equal((await response.json()).error,'visual_surface_not_admitted');
 }
}
test('trusted Fabric writes only via in-process capability and retains ownership until signed commit and close',{timeout:20000},()=>fixture(async f=>{
 const a=await f.start();const h=await health(a);
 assert.equal(h.visual_writer_mode,'trusted_write');assert.equal(h.visual_writer_authority,'held');
 assert.equal(h.visual_write_phase,'ready');assert.equal(h.visual_write_in_process_only,true);
 assert.equal(h.visual_desk_ingest_ready,false);assert.equal(h.visual_desk_ready,false);
 for(const secret of [f.trust.prior.fingerprint,f.trust.checkpointPath,f.trust.publicKeyPem])assert.ok(!JSON.stringify(h).includes(secret));
 await blocked(a);assert.equal(f.external(),75);
 const m=a.visualWrite.materialize({kind:'campaign',input:campaign});assert.equal(m.status,'awaiting_signed_approval',JSON.stringify(m));
 const next=m.materialization.candidateFingerprint;assert.equal(f.external(),75);
 assert.equal((await health(a)).visual_write_phase,'awaiting_signed_approval');
 assert.deepEqual(f.readCheckpoint(),f.prior);
 const b=await f.start();assert.equal((await health(b)).visual_writer_mode,'standby');assert.equal(b.visualWrite,undefined);
 await blocked(b);
 const signed=f.sign(next),c=a.visualWrite.commit(signed);assert.equal(c.status,'committed');
 assert.equal((await health(a)).visual_write_phase,'committed');
 assert.equal(f.external(),75);assert.deepEqual(f.readCheckpoint(),c.checkpoint.nextCheckpoint);
 assert.deepEqual(f.inventory().files.filter(x=>!x.path.startsWith(campaign.slug+'/')),f.before.files);
 const closing=a.close();assert.equal(a.visualWrite.materialize({kind:'campaign',input:campaign}).status,'runtime_closing');await closing;
 assert.equal(f.external(),0);await blocked(b);
 const successor=await f.start({visualWriteTrust:{...f.trust,prior:c.checkpoint.nextCheckpoint}});
 assert.equal((await health(successor)).visual_write_phase,'ready');
}));
test('missing write trust, explicit standby and nonloopback binding cannot create write capability',{timeout:20000},()=>fixture(async f=>{
 await assert.rejects(startFabricLocalRuntime({...f.options,host:'0.0.0.0'}),/visual_trusted_write_loopback_required/);
 const absent=path.join(f.root,'absent');
 const a=await f.start({visualWriteTrust:undefined,visualStateDir:absent});
 assert.equal((await health(a)).visual_writer_mode,'standby');assert.equal(a.visualWrite,undefined);await blocked(a);
 const b=await f.start({visualWriterMode:'standby',visualStateDir:absent});
 assert.equal(b.visualWrite,undefined);await blocked(b);
 assert.equal(fs.existsSync(absent),false);assert.equal(f.external(),0);
 assert.deepEqual(f.inventory().files,f.before.files);
}));
test('uncheckpointed close leaves candidate preserved and denies stale successor',{timeout:20000},()=>fixture(async f=>{
 const a=await f.start();const m=a.visualWrite.materialize({kind:'campaign',input:campaign});
 assert.equal(m.status,'awaiting_signed_approval');
 const after=f.inventory();await a.close();assert.equal(f.external(),0);
 const b=await f.start();const h=await health(b);
 assert.equal(h.visual_writer_mode,'standby');assert.equal(h.visual_write_admission,'candidate_mismatch');
 assert.equal(b.visualWrite,undefined);await blocked(b);
 assert.deepEqual(f.inventory().files,after.files);assert.deepEqual(f.readCheckpoint(),f.prior);
}));
test('failed Fabric bind releases trusted write ownership and preserves prior storage',{timeout:20000},()=>fixture(async f=>{
 const server=net.createServer();
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  await assert.rejects(startFabricLocalRuntime({...f.options,port:server.address().port}),{code:'EADDRINUSE'});
  assert.equal(f.external(),0);const a=await f.start();assert.equal((await health(a)).visual_write_phase,'ready');
  assert.deepEqual(f.inventory().files,f.before.files);assert.deepEqual(f.readCheckpoint(),f.prior);
 }finally{if(server.listening)await new Promise(resolve=>server.close(resolve));}
}));
