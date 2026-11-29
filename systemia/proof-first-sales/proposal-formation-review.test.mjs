import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOCOMOMO,formProposalReview} from './proposal-formation-review.mjs';
const pages=Array.from({length:4},(_,i)=>[...DOCOMOMO.tasks,...DOCOMOMO.requirements,...DOCOMOMO.submission].filter(r=>r.page===i+1).flatMap(r=>r.anchors).join('\n'));
const args={pages,sourceSha:'a'.repeat(64),now:new Date('2026-11-29T01:00:00Z'),portfolio:{schema:'evercraft.saban.scoped-portfolio-review.v1',review_only:true,candidates:[{source:'machine_offer',key:'website-launch-service-v1'}]}};
test('source-bound work packages and required response sections are held without price or authority',()=>{
 const r=formProposalReview(args);
 assert.equal(r.counts.missing_anchors,0);assert.equal(r.tasks.length,4);assert.equal(r.requirements.length,9);assert.equal(r.submission.length,5);
 assert.equal(r.economics,null);assert.ok(r.tasks.every(t=>t.fee_cents===null&&!t.delivery_verified));assert.equal(r.bid_authorized,false);
});
test('changed document and expired deadline hold; invalid source shape rejected',()=>{
 const r=formProposalReview({...args,pages:['','','',''],now:new Date('2026-12-03')});
 assert.equal(r.counts.matched_anchors,0);assert.ok(r.gates.includes('submission_deadline_passed'));assert.ok(r.gates.includes('missing_or_changed_document_anchor'));
 assert.throws(()=>formProposalReview({...args,pages:['one']}));
});
test('operator supplied cost scenario uses cents, no quote; incomplete assumptions fail closed',()=>{
 const costs={hourly_cost_cents:5000,tasks:Object.fromEntries(DOCOMOMO.tasks.map(t=>[t.key,{hours:50,external_cost_cents:10000}]))};
 const r=formProposalReview({...args,costs});
 assert.equal(r.economics.total_cost_cents,1040000);assert.equal(r.economics.headroom_at_budget_min_cents,860000);assert.equal(r.economics.not_a_quote,true);
 assert.throws(()=>formProposalReview({...args,costs:{...costs,tasks:{}}}));
});

test('cost reserve is included in planning headroom and invalid reserve is held',()=>{
 const costs={hourly_cost_cents:5000,reserve_bps:2000,tasks:Object.fromEntries(DOCOMOMO.tasks.map(t=>[t.key,{hours:50,external_cost_cents:10000}]))};
 const r=formProposalReview({...args,costs});
 assert.equal(r.economics.reserve_cents,208000);assert.equal(r.economics.planning_cost_cents,1248000);assert.equal(r.economics.headroom_at_budget_min_cents,652000);
 assert.throws(()=>formProposalReview({...args,costs:{...costs,reserve_bps:-1}}));
});
