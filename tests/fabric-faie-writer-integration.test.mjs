import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawnSync} from 'node:child_process';
import {startFabricLocalRuntime} from '../systemia/mcp/fabric-local-runtime.mjs';

function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'fabric-faie-integration-'));
 const dir=path.join(root,'authority');fs.mkdirSync(dir);fs.chmodSync(dir,0o755);
 const lockPath=path.join(dir,'faie.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
 return {root,lockPath,ownerUid:process.getuid()};
}
const options=(f,name)=>({host:'127.0.0.1',port:0,catalog:[],
 commercialIntakeMode:'standby',faieWriterMode:'exclusive',faieWriterLockOptions:f,
 faieStateDir:path.join(f.root,'state'),faieCollectorConfig:{enabled:false},
 visualStateDir:path.join(f.root,'visual-'+name)});
const external=f=>spawnSync('/usr/bin/flock',['-xn','-E','75',f.lockPath,'/bin/true'],{stdio:'ignore'}).status;
const health=async r=>(await fetch(r.url+'/health')).json();
const blocked=async r=>{
 for(const route of ['/faie/','/api/faie/health','/mcp/faie']){
  const res=await fetch(r.url+route);
  assert.equal(res.status,503);
  assert.equal((await res.json()).error,'faie_writer_standby');
 }
};
test('Fabric FAIE ownership excludes alternate resident without disabling the organism or commercial policy', {timeout:20000},async()=>{
 const f=fixture();let a,b,c;
 try{
  a=await startFabricLocalRuntime(options(f,'active'));
  const ah=await health(a);
  assert.equal(ah.faie_writer_authority,'held');
  assert.equal(ah.faie_writer_mode,'exclusive');
  assert.equal(ah.commercial_intake_mode,'standby');
  assert.equal((await fetch(a.url+'/api/faie/health')).status,200);
  assert.equal(external(f),75);
  const alternate=path.join(f.root,'alternate');
  b=await startFabricLocalRuntime({...options(f,'standby'),faieStateDir:alternate});
  const bh=await health(b);
  assert.equal(bh.ok,true);assert.equal(bh.faie_native_surface,false);
  assert.equal(bh.faie_writer_authority,'contended');assert.equal(bh.faie_writer_mode,'standby');
  await blocked(b);assert.equal(fs.existsSync(alternate),false);
  await Promise.all([a.close(),a.close()]);assert.equal(external(f),0);
  await blocked(b);
  c=await startFabricLocalRuntime(options(f,'successor'));
  assert.equal((await health(c)).faie_writer_authority,'held');
  const archive=await (await fetch(c.url+'/api/faie/health')).json();
  assert.equal(archive.land_history_archive.status,'active');
 }finally{
  try{await Promise.all([a?.close(),b?.close(),c?.close()]);}
  finally{fs.rmSync(f.root,{recursive:true,force:true});}
 }
});
test('missing FAIE authority and explicit standby do not construct state; invalid policy fails closed', {timeout:20000},async()=>{
 const f=fixture();let a,b;
 try{
  fs.unlinkSync(f.lockPath);
  a=await startFabricLocalRuntime(options(f,'missing'));
  assert.equal((await health(a)).faie_writer_authority,'unavailable');
  await blocked(a);
  b=await startFabricLocalRuntime({...options(f,'explicit'),faieWriterMode:'standby'});
  assert.equal((await health(b)).faie_writer_authority,'not_requested');await blocked(b);
  assert.equal(fs.existsSync(path.join(f.root,'state')),false);
  await assert.rejects(startFabricLocalRuntime({...options(f,'invalid'),faieWriterMode:'invalid'}),/faie_writer_mode_invalid/);
  assert.equal(fs.existsSync(f.lockPath),false);
 }finally{
  try{await Promise.all([a?.close(),b?.close()]);}
  finally{fs.rmSync(f.root,{recursive:true,force:true});}
 }
});
test('failed Fabric HTTP binding closes fenced FAIE and releases ownership', {timeout:20000},async()=>{
 const f=fixture(),server=net.createServer();let successor;
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  await assert.rejects(startFabricLocalRuntime({...options(f,'failed'),port:server.address().port}),{code:'EADDRINUSE'});
  assert.equal(external(f),0);
  successor=await startFabricLocalRuntime(options(f,'successor'));
  assert.equal((await health(successor)).faie_writer_authority,'held');
 }finally{
  try{await successor?.close();}
  finally{if(server.listening)await new Promise(resolve=>server.close(resolve));fs.rmSync(f.root,{recursive:true,force:true});}
 }
});
