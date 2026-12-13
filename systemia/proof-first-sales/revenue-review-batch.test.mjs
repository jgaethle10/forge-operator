import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRevenueReviewBatch} from './revenue-review-batch.mjs';
const row=(i,over={})=>({prospect_key:'synthetic:'+i,source_ref:'https://example.com/notice/'+i,deadline_at:'2027-01-15T12:00:00Z',deadline_evidence:{original_deadline_verified:false},hypotheses:[],contact_authorized:false,checkout_authorized:false,paid_order_confirmed:false,...over});
const report=rows=>({schema:'evercraft.systemia.checkpoint-portfolio-review.v1',review_only:true,external_effects_authorized:false,rows});
test('400-review batch, continuation exclusions and no dispatch authority',()=>{
 const input=report(Array.from({length:650},(_,i)=>row(i)));
 const a=buildRevenueReviewBatch(input);
 assert.equal(a.selected,400);assert.equal(a.remaining,250);
 const b=buildRevenueReviewBatch(input,{reviewedKeys:a.candidates.map(c=>c.work_key)});
 assert.equal(b.selected,250);assert.equal(b.already_reviewed,400);assert.equal(b.remaining,0);
 assert.equal(new Set([...a.candidates,...b.candidates].map(c=>c.work_key)).size,650);
 for(const c of [...a.candidates,...b.candidates])for(const flag of ['execution_authorized','outreach_authorized','application_authorized','payment_verified'])assert.equal(c[flag],false);
});
test('FindMyPart and scoped fit precede other candidates',()=>{
 const a=buildRevenueReviewBatch(report([row(1),row(2,{hypotheses:[{key:'website-audit'}]}),row(3,{parts_source_clue:true})]));
 assert.deepEqual(a.candidates.map(c=>c.source_ref),['https://example.com/notice/3','https://example.com/notice/2','https://example.com/notice/1']);
});
test('unsafe, authorized or incomplete rows are held',()=>{
 const a=buildRevenueReviewBatch(report([row(1,{source_ref:'http://example.com'}),row(2,{contact_authorized:true}),row(3,{paid_order_confirmed:true}),row(4,{deadline_at:'bad'}),row(5)]));
 assert.equal(a.held,4);assert.equal(a.selected,1);
});
test('duplicate checkpoint identity and invalid controls fail closed',()=>{
 assert.throws(()=>buildRevenueReviewBatch(report([row(1),row(1)])),/duplicate_checkpoint_identity/);
 assert.throws(()=>buildRevenueReviewBatch(report([]),{limit:401}),/invalid_review_batch/);
 assert.throws(()=>buildRevenueReviewBatch(report([]),{reviewedKeys:['fake']}),/invalid_review_batch/);
});
