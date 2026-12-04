import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {runHandoffCustody,parseHandoffIndex} from '../systemia/organism/kaidance-handoff-custody.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
test('default, CI and duplicate stay inert',()=>{
 const spawn=()=>{throw Error('must not call')};
 for(const options of [{},{remote:'demo:folder',githubActions:true},{remote:'demo:folder',duplicate:true}])
  assert.equal(runHandoffCustody({...options,spawn}).status,'not_admitted');
});
test('reject path traversal and oversized entries',()=>{
 for(const name of ['../x','a/b','handoff-index.json']){
  assert.throws(()=>parseHandoffIndex(Buffer.from(JSON.stringify({schema:'evercraft.handoff.index.v1',files:[{name,sha256:'a'.repeat(64),bytes:1}]}))));
 }
});
test('read-only verified custody, deduplication and corruption hold',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'handoff-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const b=Buffer.from('not executable');const entry={name:'sample.py',bytes:b.length,sha256:hash(b)};
 const index=Buffer.from(JSON.stringify({schema:'evercraft.handoff.index.v1',files:[entry]}));
 let downloads=0;
 const spawn=(cmd,args)=>{
  assert.equal(cmd,'rclone');assert.equal(args[0],'copyto');
  if(args[1].endsWith('/handoff-index.json'))fs.writeFileSync(args[2],index);
  else {downloads++;fs.writeFileSync(args[2],b);}
  return {status:0};
 };
 const options={remote:'demo:folder',companyOutDir:path.join(dir,'kaidance-company-heartbeat'),spawn};
 const first=runHandoffCustody(options);
 assert.equal(first.status,'custody_verified');assert.equal(first.execution_authorized,false);
 assert.equal(runHandoffCustody(options).status,'up_to_date');assert.equal(downloads,1);
 const stored=path.join(dir,'nextgen-handoff-custody','objects',entry.sha256);
 fs.writeFileSync(stored,'bad');
 assert.equal(runHandoffCustody(options).reason,'existing_object_mismatch');
});
test('mismatched payload is not admitted',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'handoff-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const index=JSON.stringify({schema:'evercraft.handoff.index.v1',files:[{name:'sample.py',bytes:3,sha256:hash('abc')}]});
 const r=runHandoffCustody({remote:'demo:folder',companyOutDir:path.join(dir,'kaidance-company-heartbeat'),spawn:(cmd,args)=>{fs.writeFileSync(args[2],args[1].endsWith('/handoff-index.json')?index:'xyz');return {status:0};}});
 assert.equal(r.reason,'digest_mismatch');assert.equal(r.files_received,0);
});
