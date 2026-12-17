import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {startFabricLocalRuntime} from '../systemia/mcp/fabric-local-runtime.mjs';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint} from '../systemia/mcp/fabric-visual-recovery.mjs';
import {materializeVisualBundle} from '../systemia/mcp/fabric-visual-materialization.mjs';
const origin='https://fixture.invalid/visuals';
const campaign=JSON.parse(fs.readFileSync(new URL('../systemia/graphics-command/campaigns/website-audit-attention.json',import.meta.url),'utf8'));
function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-fabric-startup-'));
 const auth=path.join(root,'authority');fs.mkdirSync(auth);fs.chmodSync(auth,0o755);
 const lockPath=path.join(auth,'visual.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
 const stateDir=path.join(root,'state');fs.mkdirSync(stateDir,{mode:0o700});
 fs.writeFileSync(path.join(stateDir,'index.html'),'historical landing');
 fs.writeFileSync(path.join(stateDir,'index.json'),'{"count":0}');
 const lockOptions={lockPath,ownerUid:process.getuid()};
 const inventory=()=>inspectVisualCustody({stateDir,origin});
 const seed=materializeVisualBundle({stateDir,origin,lockOptions,kind:'campaign',input:campaign,expectedFingerprint:visualCustodyFingerprint(inventory(),origin)});
 assert.equal(seed.status,'materialized',JSON.stringify(seed));
 const before=inventory();
 const options={host:'127.0.0.1',port:0,catalog:[],commercialIntakeMode:'standby',faieSurfaceEnabled:false,
  visualWriterMode:'recovered_readonly',visualStateDir:stateDir,visualOrigin:origin,
  visualExpectedFingerprint:seed.candidateFingerprint,visualWriterLockOptions:lockOptions,visualIngestToken:'x'.repeat(40)};
 return {root,stateDir,options,inventory,before};
}
const health=async r=>(await fetch(r.url+'/health')).json();
async function blocked(r){
 for(const route of ['/visuals/','/visuals/index.json','/visuals/website-audit-attention/poster-feed.svg','/api/visuals/ingest']){
  const response=await fetch(r.url+route,route.endsWith('/ingest')?{method:'POST',headers:{authorization:'Bearer '+'x'.repeat(40),'content-type':'application/json'},body:'{}'}:{});
  assert.equal(response.status,503,route);
  assert.equal((await response.json()).error,'visual_surface_not_admitted');
 }
}
test('Fabric recovers existing Visual custody without rebuilding, serving or accepting writes; successor is explicit',{timeout:20000},async()=>{
 const f=fixture();let a,b,c;
 try{
  a=await startFabricLocalRuntime(f.options);
  const h=await health(a);
  assert.equal(h.ok,true);assert.equal(h.visual_writer_mode,'recovered_readonly');
  assert.equal(h.visual_writer_authority,'held');assert.equal(h.visual_recovered_bundle_count,1);
  assert.equal(h.visual_desk_ready,false);assert.equal(h.visual_desk_ingest_ready,false);
  await blocked(a);
  b=await startFabricLocalRuntime({...f.options,visualStateDir:path.join(f.root,'alternate')});
  assert.equal((await health(b)).visual_writer_authority,'contended');
  assert.equal((await health(b)).visual_writer_mode,'standby');await blocked(b);
  assert.equal(fs.existsSync(path.join(f.root,'alternate')),false);
  await Promise.all([a.close(),a.close()]);await blocked(b);
  c=await startFabricLocalRuntime(f.options);
  assert.equal((await health(c)).visual_recovered_bundle_count,1);
  assert.deepEqual(f.inventory().files,f.before.files);
 }finally{try{await Promise.all([a?.close(),b?.close(),c?.close()]);}finally{fs.rmSync(f.root,{recursive:true,force:true});}}
});
test('Fabric Visual missing witness, explicit standby and invalid mode fail closed without provisioning',{timeout:20000},async()=>{
 const f=fixture();let a,b;
 try{
  const absent=path.join(f.root,'absent');
  a=await startFabricLocalRuntime({...f.options,visualExpectedFingerprint:undefined,visualStateDir:absent});
  assert.equal((await health(a)).visual_custody_admission,'witness_required');await blocked(a);
  b=await startFabricLocalRuntime({...f.options,visualWriterMode:'standby',visualStateDir:absent});
  assert.equal((await health(b)).visual_writer_authority,'not_requested');await blocked(b);
  assert.equal(fs.existsSync(absent),false);
  await assert.rejects(startFabricLocalRuntime({...f.options,visualWriterMode:'invalid'}),/visual_writer_mode_invalid/);
  assert.deepEqual(f.inventory().files,f.before.files);
 }finally{try{await Promise.all([a?.close(),b?.close()]);}finally{fs.rmSync(f.root,{recursive:true,force:true});}}
});
test('failed Fabric bind releases recovered Visual authority without changing historical files',{timeout:20000},async()=>{
 const f=fixture(),server=net.createServer();let successor;
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  await assert.rejects(startFabricLocalRuntime({...f.options,port:server.address().port}),{code:'EADDRINUSE'});
  successor=await startFabricLocalRuntime(f.options);
  assert.equal((await health(successor)).visual_writer_authority,'held');
  assert.deepEqual(f.inventory().files,f.before.files);
 }finally{try{await successor?.close();}finally{if(server.listening)await new Promise(resolve=>server.close(resolve));fs.rmSync(f.root,{recursive:true,force:true});}}
});
