import test from 'node:test';
import assert from 'node:assert/strict';
import {projectAdvisoryMemory as project,prioritizeRecoveryCandidates as prioritize} from '../systemia/findmypart/advisory-memory.mjs';
const now=Date.parse('2026-12-17T12:00:00Z');
const identity={complete:true,reviewed:true,fingerprint:'a'.repeat(64)};
const row={memory_key:'memory_a',candidate_identifier:'candidate_a',identity_fingerprint:identity.fingerprint,active:true,decision:'accepted',advisory_action:'PRIORITIZE',fact_class:'FITMENT_IDENTITY',freshness_policy:'DURABLE_REVALIDATE_ON_IDENTITY_CHANGE',freshness_state:'fresh',source_checked_at:'2026-12-01T12:00:00Z',evidence_reviewed:true,evidence_receipt_ref:'receipt_a'};
const run=(records=[row],target=identity)=>project(target,records,{now});
test('exact complete reviewed identity prioritizes only an existing candidate',()=>{
 const p=run();
 assert.equal(p.suggestions[0].action,'PRIORITIZED');
 assert.equal(p.suggestions[0].fresh_compatibility_check_required,true);
 assert.equal(p.fitment_verified,false);
 const c=[{candidate_identifier:'candidate_b'},{candidate_identifier:'candidate_a'}];
 assert.deepEqual(prioritize(c,p).map(x=>x.candidate_identifier),['candidate_a','candidate_b']);
 assert.deepEqual(prioritize(c.slice(0,1),p),c.slice(0,1));
});
test('near miss and incomplete or unreviewed identities get no memory suggestions',()=>{
 for(const target of [{...identity,fingerprint:'b'.repeat(64)},{...identity,complete:false},{...identity,reviewed:false}]){
  const p=run([row],target);
  assert.equal(p.suggestions.length,0);
  assert.equal(p.audit[0].action,'IGNORED_IDENTITY_MISMATCH');
 }
});
test('price stock and supplier availability always require fresh evidence',()=>{
 for(const fact_class of ['PRICE','INVENTORY','VENDOR_AVAILABILITY']){
  const p=run([{...row,fact_class,source_checked_at:new Date(now).toISOString()}]);
  assert.equal(p.suggestions[0].action,'FORCED_REVALIDATION');
  assert.equal(p.inventory_verified,false);
 }
});
test('expired supersession, future timestamps, unreviewed evidence and bad dates cannot prioritize',()=>{
 for(const changes of [{fact_class:'SUPERSESSION',source_checked_at:'2026-10-01T00:00:00Z'},{revalidate_after:'2026-12-16T00:00:00Z'},{source_checked_at:'2027-01-01T00:00:00Z'},{evidence_reviewed:false},{revalidate_after:'bad'},{freshness_state:'identity_changed'},{evidence_receipt_ref:null}]){
  assert.equal(run([{...row,...changes}]).suggestions[0].action,'FORCED_REVALIDATION');
 }
});
test('negative and conflicting memories never delete a search branch',()=>{
 const negative={...row,memory_key:'memory_b',decision:'rejected',advisory_action:'SUPPRESS_REDUNDANT_BRANCH'};
 const p=run([row,negative]);
 const c=[{candidate_identifier:'candidate_a'},{candidate_identifier:'candidate_b'}];
 assert.deepEqual(prioritize(c,p).map(x=>x.candidate_identifier),['candidate_b','candidate_a']);
 assert.equal(p.external_search_lanes_removed,0);
 assert.equal(p.purchase_authorized,false);
});
test('duplicate records and malformed references fail closed',()=>{
 assert.throws(()=>run([row,row]));
 assert.throws(()=>run([{...row,memory_key:'raw email@example.test'}]));
});
