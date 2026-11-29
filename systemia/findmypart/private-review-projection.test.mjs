import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildClarificationReview} from './private-review-projection.mjs';
const record={consent:true,state:'NEW_HUMAN_REVIEW_REQUIRED',agent_execution_authorized:false,payment_created:false,part_description:'Need replacement front light assembly',equipment_context:'Example make model 2015',email:'private@example.test',reference:'FMP-AAAAAAAAAAAAAAAAAAAAAAAA'};
test('unknown and test inquiries do not form commercial drafts',()=>{
 assert.equal(buildClarificationReview(record).state,'confirm_inquiry_provenance');
 assert.equal(buildClarificationReview(record,{provenance:'test'}).draft,null);
});
test('owner assessed real inquiry receives free clarification only; private text never copied',()=>{
 const r=buildClarificationReview(record,{provenance:'real'});
 assert.equal(r.checklist.length,4);assert.equal(r.state,'owner_review_clarification');
 assert.equal(r.contact_authorized,false);assert.equal(r.provenance_verified,false);assert.equal(r.payment_created,false);
 assert.ok(!JSON.stringify(r).includes(record.email));assert.ok(!JSON.stringify(r).includes(record.reference));assert.ok(!JSON.stringify(r).includes(record.part_description));
});
test('consent, state and authority fail closed; safety clue never grants sourcing permission',()=>{
 assert.throws(()=>buildClarificationReview({...record,consent:false},{provenance:'real'}));
 assert.throws(()=>buildClarificationReview({...record,agent_execution_authorized:true},{provenance:'real'}));
 assert.throws(()=>buildClarificationReview(record,{provenance:'guessed'}));
 const r=buildClarificationReview({...record,part_description:'Need a replacement brake assembly'},{provenance:'real'});
 assert.equal(r.safety_review_required,true);assert.equal(r.quote_authorized,false);
});
