import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {createHash} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {startFabricLocalRuntime} from '../systemia/mcp/fabric-local-runtime.mjs';

function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'fabric-writer-recovery-'));
 const dir=path.join(root,'authority');fs.mkdirSync(dir,{mode:0o755});fs.chmodSync(dir,0o755);
 const lockPath=path.join(dir,'writer.lock');fs.writeFileSync(lockPath,'',{mode:0o644});fs.chmodSync(lockPath,0o644);
 return {root,lockPath,ownerUid:process.getuid()};
}
function options(f,name){
 return {host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false,
  commercialIntakeMode:'exclusive',commercialWriterLockOptions:f,
  findMyPartLeadsDir:path.join(f.root,'leads'),findMyPartIntakeKey:Buffer.alloc(32,8),
  websiteAuditLeadsDir:path.join(f.root,'audit'),visualStateDir:path.join(f.root,'visual-'+name)};
}
const external=f=>spawnSync('/usr/bin/flock',['-xn','-E','75',f.lockPath,'/bin/true'],{stdio:'ignore'}).status;
const health=async url=>(await fetch(url+'/health')).json();
const send=(url,description)=>fetch(url+'/api/findmypart/inquiry',{method:'POST',
 headers:{origin:'https://fabric.systemiacommandcenters.com','content-type':'application/json'},
 body:JSON.stringify({part_description:description,equipment_context:'Synthetic equipment',email:'fixture@example.test',consent:true})});
const encrypted=f=>fs.readdirSync(path.join(f.root,'leads')).filter(x=>x.endsWith('.enc')).sort();
const digest=(f,name)=>createHash('sha256').update(fs.readFileSync(path.join(f.root,'leads',name))).digest('hex');

test('independent Fabric process death releases authority without losing acknowledged fixture intake', {timeout:30000}, async()=>{
 const f=fixture();let child,exited,standby,successor;
 try{
  const moduleUrl=new URL('../systemia/mcp/fabric-local-runtime.mjs',import.meta.url).href;
  const source=`
    const {startFabricLocalRuntime}=await import(process.argv[1]);
    const options=JSON.parse(process.argv[2]);
    options.findMyPartIntakeKey=Buffer.alloc(32,8);
    const runtime=await startFabricLocalRuntime(options);
    process.send({url:runtime.url});
  `;
  child=spawn(process.execPath,['--input-type=module','-e',source,moduleUrl,JSON.stringify(options(f,'child'))],
    {stdio:['ignore','ignore','ignore','ipc'],env:{PATH:process.env.PATH,HOME:f.root,TMPDIR:f.root}});
  exited=once(child,'exit');exited.catch(()=>{});
  let timer;
  const ready=await Promise.race([
   once(child,'message').then(([message])=>message),
   exited.then(([code,signal])=>{throw Error('fixture_child_exited:'+code+':'+signal);}),
   new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('fixture_child_ready_timeout')),12000);})
  ]).finally(()=>clearTimeout(timer));
  assert.equal((await health(ready.url)).commercial_writer_authority,'held');
  assert.equal(external(f),75);
  assert.equal((await send(ready.url,'Synthetic bearing before crash')).status,201);
  const before=encrypted(f);assert.equal(before.length,1);
  const beforeDigest=digest(f,before[0]);
  standby=await startFabricLocalRuntime(options(f,'standby'));
  assert.equal((await health(standby.url)).commercial_intake_mode,'standby');
  assert.equal((await send(standby.url,'Synthetic blocked bearing')).status,503);
  assert.deepEqual(encrypted(f),before);
  assert.equal(child.kill('SIGKILL'),true);
  assert.deepEqual(await exited,[null,'SIGKILL']);
  assert.equal(external(f),0);
  assert.equal((await health(standby.url)).commercial_intake_mode,'standby');
  assert.equal((await send(standby.url,'Synthetic still blocked bearing')).status,503);
  assert.deepEqual(encrypted(f),before);
  successor=await startFabricLocalRuntime(options(f,'successor'));
  assert.equal((await health(successor.url)).commercial_writer_authority,'held');
  assert.equal((await send(successor.url,'Synthetic bearing after crash')).status,201);
  const after=encrypted(f);assert.equal(after.length,2);assert.ok(after.includes(before[0]));
  assert.equal(digest(f,before[0]),beforeDigest);
 }finally{
  if(child&&child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');
  if(exited)await exited.catch(()=>{});
  try{await Promise.all([standby?.close(),successor?.close()]);}
  finally{fs.rmSync(f.root,{recursive:true,force:true});}
 }
});

test('failed HTTP bind releases acquired commercial authority for explicit successor', {timeout:20000},async()=>{
 const f=fixture(),blocker=net.createServer();let successor;
 try{
  await new Promise((resolve,reject)=>{blocker.once('error',reject);blocker.listen(0,'127.0.0.1',resolve);});
  await assert.rejects(startFabricLocalRuntime({...options(f,'failed'),port:blocker.address().port}),{code:'EADDRINUSE'});
  assert.equal(external(f),0);
  successor=await startFabricLocalRuntime(options(f,'successor'));
  assert.equal((await health(successor.url)).commercial_writer_authority,'held');
  assert.equal(external(f),75);
 }finally{
  try{await successor?.close();}
  finally{if(blocker.listening)await new Promise(resolve=>blocker.close(resolve));fs.rmSync(f.root,{recursive:true,force:true});}
 }
});
