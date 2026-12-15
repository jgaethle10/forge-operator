import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {acquireVisualWriterAdmission} from '../systemia/mcp/fabric-visual-writer-admission.mjs';

function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-writer-fixture-'));
 const authority=path.join(root,'authority');fs.mkdirSync(authority);fs.chmodSync(authority,0o755);
 const lockPath=path.join(authority,'visual.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
 const stateDir=path.join(root,'visual');fs.mkdirSync(stateDir,{mode:0o700});
 return {root,stateDir,lockOptions:{lockPath,ownerUid:process.getuid()}};
}
const external=f=>spawnSync('/usr/bin/flock',['-xn','-E','75',f.lockOptions.lockPath,'/bin/true'],{stdio:'ignore'}).status;
const digest=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
test('empty Visual root requires one held authority; contender cannot initialize alternate root',()=>{
 const f=fixture();let a,b,c;
 try{
  a=acquireVisualWriterAdmission(f);
  assert.equal(a.authority,'held');assert.equal(a.canInitialize,true);
  a.assertEmpty();assert.equal(external(f),75);
  const alternate=path.join(f.root,'alternate');
  b=acquireVisualWriterAdmission({...f,stateDir:alternate});
  assert.equal(b.authority,'contended');assert.equal(b.canInitialize,false);
  assert.equal(fs.existsSync(alternate),false);
  a.close();a.close();assert.equal(external(f),0);
  assert.throws(()=>a.assertEmpty(),/visual_initialization_not_admitted/);
  assert.equal(b.canInitialize,false);
  c=acquireVisualWriterAdmission(f);assert.equal(c.authority,'held');c.assertEmpty();
 }finally{a?.close();b?.close();c?.close();fs.rmSync(f.root,{recursive:true,force:true});}
});
test('populated Visual root remains byte-identical and cannot enter destructive initialization',()=>{
 const f=fixture();let a;
 try{
  const slug=path.join(f.stateDir,'synthetic-story');fs.mkdirSync(slug);
  const story=path.join(slug,'story.json'),index=path.join(f.stateDir,'index.json');
  fs.writeFileSync(story,'{"synthetic":true}');fs.writeFileSync(index,'{"count":1}');
  const before=[digest(story),digest(index)];
  a=acquireVisualWriterAdmission(f);
  assert.equal(a.admission,'existing_state_hold');assert.equal(a.canInitialize,false);
  assert.deepEqual([digest(story),digest(index)],before);assert.equal(external(f),0);
 }finally{a?.close();fs.rmSync(f.root,{recursive:true,force:true});}
});
test('Visual admission rejects missing, symlinked, nonprivate and relative roots without provisioning',()=>{
 const f=fixture();
 try{
  const absent=path.join(f.root,'absent');
  const missing=acquireVisualWriterAdmission({...f,stateDir:absent});
  assert.equal(missing.canInitialize,false);assert.equal(fs.existsSync(absent),false);
  const link=path.join(f.root,'link');fs.symlinkSync(f.stateDir,link);
  assert.equal(acquireVisualWriterAdmission({...f,stateDir:link}).admission,'unsafe_root');
  assert.equal(acquireVisualWriterAdmission({...f,stateDir:'relative'}).admission,'unsafe_root');
  assert.equal(acquireVisualWriterAdmission({...f,stateDir:'/'}).admission,'unsafe_root');
  fs.chmodSync(f.stateDir,0o755);
  assert.equal(acquireVisualWriterAdmission(f).admission,'unsafe_root');assert.equal(external(f),0);
 }finally{fs.rmSync(f.root,{recursive:true,force:true});}
});
test('Visual startup recheck denies nonempty root while retaining lease; missing authority fails closed',()=>{
 const f=fixture();let a;
 try{
  a=acquireVisualWriterAdmission(f);a.assertEmpty();
  const late=path.join(f.stateDir,'late.json');fs.writeFileSync(late,'{}');
  assert.throws(()=>a.assertEmpty(),/visual_initialization_not_admitted/);
  assert.equal(external(f),75);assert.equal(fs.existsSync(late),true);
  a.close();assert.equal(external(f),0);
  fs.unlinkSync(f.lockOptions.lockPath);
  const b=acquireVisualWriterAdmission(f);
  assert.equal(b.authority,'unavailable');assert.equal(b.canInitialize,false);
  assert.equal(fs.existsSync(f.lockOptions.lockPath),false);
 }finally{a?.close();fs.rmSync(f.root,{recursive:true,force:true});}
});
