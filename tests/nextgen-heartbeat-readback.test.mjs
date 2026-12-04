import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {inspectNextgenHeartbeat} from '../systemia/organism/nextgen-heartbeat-readback.mjs';

const NOW=Date.parse('2026-12-04T17:15:00Z');
const COMPANY='kaidance-company-heartbeat',WORLDS='kaidance-worlds-saban-review';
const sha=v=>'sha256:'+createHash('sha256').update(JSON.stringify(v)).digest('hex');
function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'nextgen-readback-proof-'));
 const put=(rel,value)=>{
  const file=path.join(root,rel);
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  fs.writeFileSync(file,typeof value==='string'?value:JSON.stringify(value),{mode:0o600});
  return file;
 };
 const supervisor='compute/services/systemia-core/supervisor/';
 const row=key=>({service_key:key,status:'idle',last_exit_code:0,run_count:2,
   last_completed_at:new Date(NOW-60_000).toISOString()});
 const health=put(supervisor+'health.json',{
  schema:'evercraft.systemia.resident-supervisor-health.v1',running:true,
  observed_at:new Date(NOW-10_000).toISOString(),deployment_receipt:'binding-1',
  services:[row(COMPANY),row(WORLDS)]
 });
 put(supervisor+'deployment-receipt.json',{
  schema:'evercraft.systemia.core-deployment-binding.v1',receipt_ref:'binding-1'
 });
 const receipts=[];
 for(const key of [COMPANY,WORLDS])for(const ago of [360_000,60_000]){
  const v={schema:'evercraft.systemia.resident-supervisor-receipt.v1',
   type:'cycle.completed',service_key:key,at:new Date(NOW-ago).toISOString(),exit_code:0};
  receipts.push({...v,receipt_hash:sha(v)});
 }
 const receiptsFile=put(supervisor+'receipts.jsonl',
  receipts.map(v=>JSON.stringify(v)).join('\n')+'\n');
 const base='compute/services/systemia-core/workspace/kaidance-company-heartbeat/';
 const observed_at=new Date(NOW-60_000).toISOString();
 const tick=Math.floor((NOW-60_000)/300_000);
 const latest=put(base+'latest.json',{
  schema:'evercraft.kaidance.company-heartbeat.v1',heartbeat_seconds:300,observed_at,tick
 });
 put(base+'state.json',{schema:'evercraft.kaidance.company-heartbeat-state.v1',tick});
 return {root,put,receipts,receiptsFile,latest,health,
  close:()=>fs.rmSync(root,{recursive:true,force:true})};
}

test('verifies both receipt-backed cycles without any source execution',()=>{
 const x=fixture();try{
  const before=fs.statSync(x.latest).mtimeMs;
  const result=inspectNextgenHeartbeat({root:x.root,now:NOW});
  assert.equal(result.state,'COMPANY_HEARTBEAT_VERIFIED');
  assert.equal(result.worlds_review_cycle_state,'RECENT_RECEIPTED_CYCLES');
  assert.equal(result.checks[COMPANY].completed_in_tail,2);
  assert.equal(result.boundaries.source_execution,false);
  assert.equal(fs.statSync(x.latest).mtimeMs,before);
  assert.ok(!JSON.stringify(result).includes(x.root));
 }finally{x.close()}
});
test('missing private ledger never becomes a healthy claim',()=>{
 const x=fixture();try{
  fs.unlinkSync(x.receiptsFile);
  const r=inspectNextgenHeartbeat({root:x.root,now:NOW});
  assert.equal(r.state,'HOLD');
  assert.equal(r.checks.supervisor.ok,false);
 }finally{x.close()}
});
test('stale heartbeat and supervisor refuse ungrounded liveness',()=>{
 const x=fixture();try{
  const r=inspectNextgenHeartbeat({root:x.root,now:NOW+30*60_000});
  assert.equal(r.state,'HOLD');
 }finally{x.close()}
});
test('mismatched company tick is a hold even with healthy cycles',()=>{
 const x=fixture();try{
  const v=JSON.parse(fs.readFileSync(x.latest,'utf8'));v.tick++;
  fs.writeFileSync(x.latest,JSON.stringify(v));
  const r=inspectNextgenHeartbeat({root:x.root,now:NOW});
  assert.equal(r.state,'HOLD');
  assert.equal(r.checks[COMPANY].ok,true);
  assert.equal(r.checks.company_latest.ok,false);
 }finally{x.close()}
});
test('modified private receipt fails closed on SHA mismatch',()=>{
 const x=fixture();try{
  x.receipts[3].exit_code=1;
  fs.writeFileSync(x.receiptsFile,x.receipts.map(v=>JSON.stringify(v)).join('\n')+'\n');
  const r=inspectNextgenHeartbeat({root:x.root,now:NOW});
  assert.equal(r.state,'HOLD');
  assert.equal(r.checks.supervisor.ok,false);
 }finally{x.close()}
});
test('private file symlink refused and raw path never revealed',()=>{
 const x=fixture();try{
  fs.renameSync(x.latest,x.latest+'.old');
  fs.symlinkSync(x.latest+'.old',x.latest);
  const r=inspectNextgenHeartbeat({root:x.root,now:NOW});
  assert.equal(r.state,'HOLD');
  assert.equal(r.checks.company_latest.ok,false);
  assert.ok(!JSON.stringify(r).includes(x.root));
 }finally{x.close()}
});
test('Worlds hold remains separate from verified company cycles',()=>{
 const x=fixture();try{
  const h=JSON.parse(fs.readFileSync(x.health,'utf8'));
  h.services=h.services.filter(s=>s.service_key!==WORLDS);
  fs.writeFileSync(x.health,JSON.stringify(h));
  const r=inspectNextgenHeartbeat({root:x.root,now:NOW});
  assert.equal(r.state,'COMPANY_HEARTBEAT_VERIFIED');
  assert.equal(r.worlds_review_cycle_state,'HOLD_SEPARATE_GATE');
 }finally{x.close()}
});

test('receipted optional unconfigured Worlds cycle is not a crash or success',()=>{
 const x=fixture();try{
  const health=JSON.parse(fs.readFileSync(x.health,'utf8'));
  const service=health.services.find(v=>v.service_key===WORLDS);
  const v={schema:'evercraft.systemia.resident-supervisor-receipt.v1',
   type:'cycle.disabled',service_key:WORLDS,
   reason:'optional_environment_not_configured',
   at:new Date(NOW-30_000).toISOString()};
  const disabled={...v,receipt_hash:sha(v)};
  x.receipts.push(disabled);
  fs.writeFileSync(x.receiptsFile,x.receipts.map(a=>JSON.stringify(a)).join('\\n')+'\\n');
  Object.assign(service,{status:'disabled',last_exit_code:null,run_count:0,
   last_completed_at:null,last_receipt_hash:disabled.receipt_hash,
   hold_reason:'optional_environment_not_configured'});
  fs.writeFileSync(x.health,JSON.stringify(health));
  const r=inspectNextgenHeartbeat({root:x.root,now:NOW});
  assert.equal(r.state,'COMPANY_HEARTBEAT_VERIFIED');
  assert.equal(r.worlds_review_cycle_state,'OPTIONAL_NOT_ADMITTED');
  assert.equal(r.checks[WORLDS].ok,false);
  assert.equal(r.checks[WORLDS].state,'OPTIONAL_NOT_ADMITTED');
  assert.equal(r.checks[WORLDS].completed_in_tail,0);
 }finally{x.close()}
});
test('optional-disabled classification requires matching signed-looking local receipt hash',()=>{
 const x=fixture();try{
  const health=JSON.parse(fs.readFileSync(x.health,'utf8'));
  const service=health.services.find(v=>v.service_key===WORLDS);
  Object.assign(service,{status:'disabled',last_exit_code:null,run_count:0,
   last_completed_at:null,last_receipt_hash:'sha256:'+'0'.repeat(64),
   hold_reason:'optional_environment_not_configured'});
  fs.writeFileSync(x.health,JSON.stringify(health));
  const r=inspectNextgenHeartbeat({root:x.root,now:NOW});
  assert.equal(r.state,'COMPANY_HEARTBEAT_VERIFIED');
  assert.equal(r.worlds_review_cycle_state,'HOLD_SEPARATE_GATE');
  assert.equal(r.checks[WORLDS].ok,false);
 }finally{x.close()}
});
