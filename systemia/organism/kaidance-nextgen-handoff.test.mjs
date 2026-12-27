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

test('quota hold persists sanitized reason and backs off across invocations',t=>{
 const o=fixture(t);
 const original=o.spawn;
 const bad={...o,spawn:(cmd,args)=>{
  o.calls.push(args[0]);return {status:1,stderr:'403 Quota exceeded private credential text'};
 }};
 const file=path.join(o.companyOutDir,'nextgen-handoff-status.json');
 assert.equal(runNextgenHandoff(bad).status,'rate_limited');
 let x=JSON.parse(fs.readFileSync(file,'utf8'));
 assert.equal(x.phase,'lsjson');
 assert.equal(x.next_tick,4);
 assert.equal(x.failure_streak,1);
 assert.equal(fs.statSync(file).mode&0o777,0o600);
 assert.ok(!fs.readFileSync(file,'utf8').includes('credential'));
 assert.equal(runNextgenHandoff({...bad,tick:2}).status,'transport_backoff');
 assert.equal(runNextgenHandoff({...bad,tick:3}).status,'transport_backoff');
 assert.deepEqual(o.calls,['lsjson']);
 assert.equal(runNextgenHandoff({...bad,tick:4}).status,'rate_limited');
 x=JSON.parse(fs.readFileSync(file,'utf8'));
 assert.equal(x.next_tick,10);
 assert.equal(x.failure_streak,2);
 assert.equal(runNextgenHandoff({...o,tick:10,spawn:original}).status,'received_verified');
 x=JSON.parse(fs.readFileSync(file,'utf8'));
 assert.equal(x.failure_streak,0);
 assert.equal(x.next_tick,11);
 assert.equal(x.execution_authorized,false);
});
test('timeout and auth error are classified without raw diagnostic content',t=>{
 const o=fixture(t);
 assert.equal(runNextgenHandoff({...o,spawn:()=>({error:{code:'ETIMEDOUT'},status:null})}).status,'transport_timeout');
 assert.equal(runNextgenHandoff({...o,tick:3,spawn:()=>({status:1,stderr:'401 unauthorized'})}).status,'auth_hold');
});
test('corrupt status holds before any remote calls',t=>{
 const o=fixture(t);
 fs.writeFileSync(path.join(o.companyOutDir,'nextgen-handoff-status.json'),'{}',{mode:0o600});
 assert.equal(runNextgenHandoff(o).status,'held_status_or_root_error');
 assert.deepEqual(o.calls,[]);
});
test('same or older tick cannot cause a second transport attempt',t=>{
 const o=fixture(t);
 assert.equal(runNextgenHandoff(o).status,'received_verified');
 const count=o.calls.length;
 assert.equal(runNextgenHandoff(o).status,'duplicate_or_clock_rollback');
 assert.equal(runNextgenHandoff({...o,tick:0}).status,'duplicate_or_clock_rollback');
 assert.equal(o.calls.length,count);
});
