import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {runNextgenHandoff} from './kaidance-nextgen-handoff.mjs';
const payload=Buffer.from('inert test payload');
const hash=createHash('sha256').update(payload).digest('hex');
function fixture(t,{bad=false,duplicate=false}={}){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'handoff-test-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const companyOutDir=path.join(home,'kaidance-company-heartbeat');
 fs.mkdirSync(companyOutDir,{mode:0o700});
 const calls=[];
 const spawn=(cmd,args)=>{
  assert.equal(cmd,'/usr/bin/rclone');calls.push(args[0]);
  if(args[0]==='lsjson'){
   const rows=[{Name:'test.py',Size:payload.length},{Name:'test.py.sha256',Size:74}];
   if(duplicate)rows.push(rows[0]);
   return {status:0,stdout:JSON.stringify(rows)};
  }
  if(args[0]==='cat')return {status:0,stdout:hash+'  test.py\n'};
  if(args[0]==='copyto'){
   fs.writeFileSync(args[2],bad?Buffer.alloc(payload.length):payload);
   return {status:0,stdout:''};
  }
  assert.fail('unexpected subprocess');
 };
 return {home,companyOutDir,spawn,calls,enabled:true,tick:1};
}
test('opt-in, CI and duplicate ticks are inert',t=>{
 const o=fixture(t);
 for(const args of [{enabled:false},{githubActions:true},{companyDuplicate:true}]){
  assert.equal(runNextgenHandoff({...o,...args}).status,'not_admitted');
 }
 assert.deepEqual(o.calls,[]);
});
test('verified receipt, inert custody, idempotent reuse',t=>{
 const o=fixture(t);
 assert.equal(runNextgenHandoff(o).status,'received_verified');
 const root=path.join(o.home,'.local/share/evercraft/handoff/verified',hash);
 assert.deepEqual(fs.readFileSync(path.join(root,'test.py')),payload);
 assert.equal(fs.statSync(path.join(root,'test.py')).mode&0o777,0o600);
 const receipt=JSON.parse(fs.readFileSync(path.join(root,'test.py.custody.json')));
 assert.equal(receipt.execution_authorized,false);
 assert.equal(receipt.sender_authenticated,false);
 assert.equal(runNextgenHandoff({...o,tick:2}).status,'already_verified');
 assert.equal(o.calls.filter(x=>x==='copyto').length,1);
});
test('digest mismatch holds without payload admission',t=>{
 const o=fixture(t,{bad:true});
 assert.equal(runNextgenHandoff(o).status,'digest_hold');
 assert.equal(fs.existsSync(path.join(o.home,'.local/share/evercraft/handoff/verified',hash,'test.py')),false);
});
test('ambiguous remote name never fetched',t=>{
 const o=fixture(t,{duplicate:true});
 assert.equal(runNextgenHandoff(o).status,'no_eligible_pairs');
 assert.deepEqual(o.calls,['lsjson']);
});
test('unsafe company permissions fail before network',t=>{
 const o=fixture(t);
 fs.chmodSync(o.companyOutDir,0o755);
 assert.equal(runNextgenHandoff(o).status,'unsafe_company_root');
 assert.deepEqual(o.calls,[]);
});
