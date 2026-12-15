import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {reconcileResidentEstate} from './resident-estate-reconciliation.mjs';
const hash=v=>'sha256:'+createHash('sha256').update(JSON.stringify(v)).digest('hex');
const stamp=(data)=>({...data,receipt_hash:hash(data)});
const verifyReceipt=r=>{const {receipt_hash,...body}=r;return receipt_hash===hash(body)};
const start='2026-12-14T20:00:00Z',now='2026-12-14T20:10:00Z',at='2026-12-14T20:09:00Z';
function fixture(){
 const r=stamp({schema:'evercraft.systemia.resident-supervisor-receipt.v1',type:'cycle.completed',service_key:'company',at,exit_code:0});
 return {services:[{service_key:'company',manifest:'manifest',mode:'cycle',cadence_seconds:300}],
 manifests:[{path:'manifest',schema:'evercraft.systemia.workflow-manifest.v1',mission_key:'m'}],
 health:{schema:'evercraft.systemia.resident-supervisor-health.v1',running:true,observed_at:now,service_count:1,
 services:[{service_key:'company',mode:'cycle',status:'idle',last_receipt_hash:r.receipt_hash,last_completed_at:at,last_exit_code:0}]},
 receipts:[r],startupAt:start,now,verifyReceipt};
}
test('fresh exact receipt is a process completion, not admission or independent work proof',()=>{
 const r=reconcileResidentEstate(fixture());
 assert.equal(r.rows[0].status,'fresh_cycle_completion_observed');
 assert.equal(r.rows[0].fresh_successful_cycle,true);
 assert.equal(r.rows[0].work_outcome_verified,false);
 assert.equal(r.rows[0].admission_verified,false);
 assert.equal(r.execution_authorized,false);
 assert.equal(r.coverage_verified,false);
});
test('tampered or mismatched receipt never becomes successful completion',()=>{
 const a=fixture();a.receipts[0].exit_code=1;
 assert.equal(reconcileResidentEstate(a).invalid_receipts,1);
 assert.equal(reconcileResidentEstate(a).rows[0].receipt_matched,false);
 const b=fixture();const {receipt_hash,...body}=b.receipts[0];b.receipts=[stamp({...body,service_key:'other'})];
 b.health.services[0].last_receipt_hash=b.receipts[0].receipt_hash;
 assert.equal(reconcileResidentEstate(b).rows[0].receipt_matched,false);
});
test('duplicate receipt identity and prior release receipt are not current evidence',()=>{
 const a=fixture();a.receipts.push(a.receipts[0]);
 assert.equal(reconcileResidentEstate(a).ambiguous_receipt_hashes,1);
 assert.equal(reconcileResidentEstate(a).rows[0].receipt_matched,false);
 const b=fixture();const {receipt_hash,...body}=b.receipts[0];b.receipts=[stamp({...body,at:'2026-12-14T19:59:00Z'})];
 b.health.services[0].last_receipt_hash=b.receipts[0].receipt_hash;
 assert.equal(reconcileResidentEstate(b).prior_release_receipts_ignored,1);
 assert.equal(reconcileResidentEstate(b).rows[0].receipt_matched,false);
});
test('stale completion and missing service/mission associations remain explicit',()=>{
 const a=fixture();a.now='2026-12-14T20:30:00Z';
 assert.equal(reconcileResidentEstate(a).rows[0].status,'cycle_completion_stale');
 const b=fixture();delete b.manifests[0].mission_key;b.health.services=[];b.health.service_count=0;
 const r=reconcileResidentEstate(b);
 assert.equal(r.unassociated_service_count,1);
 assert.equal(r.rows[0].status,'source_service_not_observed');
});

test('receipt verifier exceptions and nonboolean success fail closed',()=>{
 for(const verify of [()=>{throw Error('verifier unavailable')},()=>({ok:true}),()=>1]){
  const a=fixture();a.verifyReceipt=verify;
  const r=reconcileResidentEstate(a);
  assert.equal(r.invalid_receipts,1);
  assert.equal(r.rows[0].receipt_matched,false);
 }
});
test('a valid receipt after the health snapshot cannot establish snapshot completion',()=>{
 const a=fixture();a.health.observed_at='2026-12-14T20:08:00Z';
 const r=reconcileResidentEstate(a);
 assert.equal(r.post_snapshot_receipts_ignored,1);
 assert.equal(r.rows[0].receipt_matched,false);
});
test('malformed receipt type and cross-mode status do not establish liveness',()=>{
 const a=fixture();const {receipt_hash,...body}=a.receipts[0];
 a.receipts=[stamp({...body,type:null})];a.health.services[0].last_receipt_hash=a.receipts[0].receipt_hash;
 assert.equal(reconcileResidentEstate(a).invalid_receipts,1);
 const b=fixture();b.receipts=[stamp({...body,type:'resident.disabled'})];
 Object.assign(b.health.services[0],{status:'disabled',last_receipt_hash:b.receipts[0].receipt_hash});
 assert.equal(reconcileResidentEstate(b).rows[0].status,'receipt_state_mismatch');
 const c=fixture();c.health.services[0].status='failed';
 assert.equal(reconcileResidentEstate(c).rows[0].status,'receipt_state_mismatch');
});
