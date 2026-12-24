import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {inspectSupervisorEvidence} from './read-only-systemia-gate.mjs';

const hash=body=>'sha256:'+createHash('sha256').update(JSON.stringify(body)).digest('hex');
const NOW=Date.parse('2026-12-07T17:00:00.000Z');
const keys=['kaidance-company-heartbeat','kaidance-worlds-saban-review'];
function fixture(t,{stale=false}={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'nextgen-proof-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const dir=path.join(root,'compute','services','systemia-core','supervisor');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const records=[];
  const services=[];
  for(const key of keys){
    const previous=stale?NOW-60*60*1000:NOW-7*60*1000;
    const latest=stale?NOW-55*60*1000:NOW-2*60*1000;
    let lastHash='';
    for(const at of [previous,latest]){
      const body={schema:'evercraft.systemia.resident-supervisor-receipt.v1',type:'cycle.completed',at:new Date(at).toISOString(),service_key:key,exit_code:0};
      lastHash=hash(body);
      records.push({...body,receipt_hash:lastHash});
    }
    services.push({service_key:key,status:'idle',run_count:2,last_exit_code:0,last_completed_at:new Date(latest).toISOString(),last_receipt_hash:lastHash});
  }
  const health={schema:'evercraft.systemia.resident-supervisor-health.v1',running:true,observed_at:new Date(NOW).toISOString(),deployment_receipt:'owned-test-deployment',service_count:2,services};
  const bind={schema:'evercraft.systemia.core-deployment-binding.v1',receipt_ref:'owned-test-deployment'};
  const write=(name,content)=>fs.writeFileSync(path.join(dir,name),content,{mode:0o600});
  write('health.json',JSON.stringify(health));
  write('deployment-receipt.json',JSON.stringify(bind));
  write('receipts.jsonl',records.map(r=>JSON.stringify(r)).join('\n')+'\n');
  return {root,dir};
}
test('real fixture with private matching receipts yields local cycle proof, never full host proof',t=>{
  const {root}=fixture(t);
  const result=inspectSupervisorEvidence({organismRoot:root,now:NOW});
  assert.equal(result.supervisor,'FRESH_BOUND_LOCAL_STATE');
  assert.equal(result.local_supervisor_cycles_verified,true);
  assert.equal(result.private_heartbeat_evidence,'NOT_FULLY_VERIFIED');
  for(const key of keys)assert.equal(result.services[key].status,'LOCAL_CYCLE_RECEIPTS_VERIFIED');
});
test('stale receipts reject successful cycle claim',t=>{
  const {root}=fixture(t,{stale:true});
  const result=inspectSupervisorEvidence({organismRoot:root,now:NOW});
  assert.equal(result.local_supervisor_cycles_verified,false);
});
test('any tampered hash rejects receipt validation',t=>{
  const {root,dir}=fixture(t);
  const file=path.join(dir,'receipts.jsonl');
  fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('\"exit_code\":0','\"exit_code\":1'),{mode:0o600});
  const result=inspectSupervisorEvidence({organismRoot:root,now:NOW});
  assert.equal(result.reason,'receipt_hash_mismatch');
  assert.notEqual(result.local_supervisor_cycles_verified,true);
});
test('missing private supervisor files are held without disclosure',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'nextgen-proof-missing-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const result=inspectSupervisorEvidence({organismRoot:root,now:NOW});
  assert.equal(result.supervisor,'HOLD');
  assert.equal(result.reason,'private_supervisor_files_unavailable_or_unsafe');
});
test('world-readable private state is held',t=>{
  const {root,dir}=fixture(t);
  fs.chmodSync(path.join(dir,'health.json'),0o644);
  const result=inspectSupervisorEvidence({organismRoot:root,now:NOW});
  assert.equal(result.supervisor,'HOLD');
});
test('fails closed on invalid root or clock',()=>{
  assert.throws(()=>inspectSupervisorEvidence({organismRoot:'relative/path',now:NOW}),/absolute_root/);
  assert.throws(()=>inspectSupervisorEvidence({organismRoot:'/tmp',now:NaN}),/absolute_root/);
});
