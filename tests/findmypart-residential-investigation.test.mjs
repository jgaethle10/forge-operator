import test from 'node:test';
import assert from 'node:assert/strict';
import {planResidentialInvestigation as plan} from '../systemia/findmypart/residential-investigation.mjs';
const record={schema:'evercraft.findmypart.customer-inquiry.v1',state:'NEW_FREE_PILOT_REVIEW_REQUIRED',consent:true,payment_created:false,agent_execution_authorized:false,part_description:'Broken shower fixture cartridge',equipment_context:'Unknown fixture',email:'private@example.test',pilot:{photo_consent:true,research_fee_cents:0,photos:[{data_b64:'private-image'}]}};
const observation={reviewed:true,photo_index:1,kind:'cartridge',brand:'Delta',family:'1300/1400 legacy valve'};
test('legacy Delta valve reference excludes incompatible newer model',()=>{
 const r=plan(record,observation);
 assert.deepEqual(r.candidates.map(x=>x.part),['RP19804']);
 assert.equal(r.candidates[0].fitment,'unverified');
 assert.equal(r.candidates[0].availability,'unverified');
 assert.equal(r.summary.source_count,1);
 assert.equal(r.live_supplier_search_completed,false);
 assert.doesNotMatch(JSON.stringify(r),/private@example|private-image/);
});
test('MultiChoice family produces different candidate',()=>{
 assert.deepEqual(plan(record,{...observation,family:'MultiChoice 13/14 valve'}).candidates.map(x=>x.part),['RP46074']);
});
test('uncertain family or unreviewed photos abstain',()=>{
 for(const obs of [{},{...observation,reviewed:false},{...observation,photo_index:2},{...observation,family:'unknown'},{...observation,kind:'showerhead'}]){
  const r=plan(record,obs);
  assert.equal(r.state,'more_evidence_required');
  assert.equal(r.candidates.length,0);
  assert.ok(r.questions.length);
 }
});
test('nonconsented or paid case cannot enter pilot',()=>{
 assert.throws(()=>plan({...record,consent:false},observation));
 assert.throws(()=>plan({...record,pilot:{...record.pilot,research_fee_cents:1900}},observation));
});
