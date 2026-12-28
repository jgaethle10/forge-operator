import test from 'node:test';
import assert from 'node:assert/strict';
import {assessGravityDraftEvidence as audit} from '../organism/gravity-draft-quality.mjs';
const packet={excerpts:[
 {excerpt_id:'excerpt-0',untrusted_text:'The fictional engineer prepared test plans for a bench experiment.&nbsp;'},
 {excerpt_id:'excerpt-1',untrusted_text:'A separate fictional analyst evaluated a trajectory simulation.'},
 {excerpt_id:'excerpt-2',untrusted_text:'A third fictional researcher reviewed manufacturing options.'}
]};
const valid={schema:'evercraft.gravity.extractive-review-draft.v1',rows:packet.excerpts.map(e=>({excerpt_id:e.excerpt_id,quote:e.untrusted_text.replace('&nbsp;',''),review_question:'What independent evidence establishes the date?'}))};
test('complete literal matches remain unverified reported material',()=>{
 const v=audit(packet,JSON.stringify(valid));
 assert.equal(v.matched,3);assert.equal(v.state,'LITERAL_REFERENCES_MATCH_REVIEW_REQUIRED');
 assert.equal(v.independent_claim_verification,false);assert.equal(v.publication_authority,false);
});
test('real canary failure class: adjacent excerpt citation drift',()=>{
 const d=structuredClone(valid);d.rows[1].quote=d.rows[2].quote;
 const v=audit(packet,JSON.stringify(d));
 assert.equal(v.state,'HOLD');assert.equal(v.reason,'source_quote_mismatch');assert.equal(v.matched,2);
 assert.equal(v.rows[1].quote_match,false);
});
test('omitted, duplicated, extra fields, and unstructured drafts hold',()=>{
 const omit=structuredClone(valid);omit.rows.pop();
 const duplicate=structuredClone(valid);duplicate.rows[1].excerpt_id='excerpt-0';
 const inflate=structuredClone(valid);inflate.rows[0].verified=true;
 for(const d of [omit,duplicate,inflate])assert.equal(audit(packet,JSON.stringify(d)).state,'HOLD');
 assert.equal(audit(packet,'Plausible prose with citations').reason,'unstructured_model_output');
});
