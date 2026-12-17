import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {acquireCommercialWriter} from '../systemia/mcp/commercial-writer-authority.mjs';
import {startFabricLocalRuntime} from '../systemia/mcp/fabric-local-runtime.mjs';
function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'fabric-commercial-owner-'));
 const dir=path.join(root,'authority');fs.mkdirSync(dir);fs.chmodSync(dir,0o755);
 const lockPath=path.join(dir,'writer.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
 return {root,lockPath,ownerUid:process.getuid()};
}
const external=(lockPath)=>spawnSync('/usr/bin/flock',['-xn','-E','75',lockPath,'/bin/true'],{stdio:'ignore'}).status;
test('retained Node descriptor excludes independent process and releases explicitly',()=>{
 const f=fixture();let a,b;
 try{
  a=acquireCommercialWriter(f);assert.equal(a.state,'held');assert.equal(external(f.lockPath),75);
  b=acquireCommercialWriter(f);assert.equal(b.state,'contended');
  a.release();a.release();assert.equal(external(f.lockPath),0);
  b=acquireCommercialWriter(f);assert.equal(b.acquired,true);
 }finally{a?.release?.();b?.release?.();fs.rmSync(f.root,{recursive:true,force:true});}
});
test('invalid and missing authority fail closed without provisioning',()=>{
 const f=fixture();
 try{
  const missing=path.join(f.root,'absent');
  assert.equal(acquireCommercialWriter({...f,lockPath:missing}).state,'unavailable');
  assert.equal(fs.existsSync(missing),false);
  fs.chmodSync(f.lockPath,0o666);assert.equal(acquireCommercialWriter(f).state,'unavailable');
  fs.chmodSync(f.lockPath,0o644);
  const alias=f.lockPath+'.alias';fs.symlinkSync(f.lockPath,alias);
  assert.equal(acquireCommercialWriter({...f,lockPath:alias}).state,'unavailable');
  fs.unlinkSync(alias);fs.linkSync(f.lockPath,alias);
  assert.equal(acquireCommercialWriter(f).state,'unavailable');
 }finally{fs.rmSync(f.root,{recursive:true,force:true});}
});
test('two cooperating Fabric runtimes keep health available but only lock owner accepts intake', {timeout:20000},async()=>{
 const f=fixture(),stores=path.join(f.root,'findmypart'),key=Buffer.alloc(32,8);
 const options={host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false,commercialIntakeMode:'exclusive',
  commercialWriterLockOptions:f,findMyPartLeadsDir:stores,findMyPartIntakeKey:key,
  websiteAuditLeadsDir:path.join(f.root,'audit')};
 const lead={part_description:'Synthetic replacement bearing',equipment_context:'Synthetic equipment',email:'fixture@example.test',consent:true};
 const send=r=>fetch(r.url+'/api/findmypart/inquiry',{method:'POST',headers:{origin:'https://fabric.systemiacommandcenters.com','content-type':'application/json'},body:JSON.stringify(lead)});
 const health=async r=>(await fetch(r.url+'/health')).json();
 let a,b,c;
 try{
  a=await startFabricLocalRuntime(options);b=await startFabricLocalRuntime(options);
  assert.equal((await health(a)).commercial_writer_authority,'held');
  assert.equal((await health(b)).commercial_writer_authority,'contended');
  assert.equal((await health(b)).commercial_intake_mode,'standby');
  assert.equal((await health(b)).ok,true);
  assert.equal(external(f.lockPath),75);
  assert.equal((await send(a)).status,201);
  const before=fs.readdirSync(stores).sort();
  assert.equal((await send(b)).status,503);
  assert.deepEqual(fs.readdirSync(stores).sort(),before);
  await Promise.all([a.close(),a.close()]);
  assert.equal(external(f.lockPath),0);
  // Standby does not silently promote after the previous owner exits.
  assert.equal((await send(b)).status,503);
  c=await startFabricLocalRuntime(options);
  assert.equal((await health(c)).commercial_writer_authority,'held');
  assert.equal((await send(c)).status,201);
  assert.equal(fs.readdirSync(stores).filter(x=>x.endsWith('.enc')).length,2);
 }finally{for(const r of [a,b,c])if(r)await r.close();fs.rmSync(f.root,{recursive:true,force:true});}
});
test('missing lock keeps Fabric healthy in explicit standby',async()=>{
 const f=fixture();let r;
 try{
  r=await startFabricLocalRuntime({host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false,commercialIntakeMode:'exclusive',
   commercialWriterLockOptions:{...f,lockPath:path.join(f.root,'absent')}});
  const h=await(await fetch(r.url+'/health')).json();
  assert.equal(h.ok,true);assert.equal(h.commercial_intake_mode,'standby');assert.equal(h.commercial_writer_authority,'unavailable');
 }finally{if(r)await r.close();fs.rmSync(f.root,{recursive:true,force:true});}
});
