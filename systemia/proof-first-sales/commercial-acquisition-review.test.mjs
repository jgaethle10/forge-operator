import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planCommercialAcquisition,runCommercialAcquisition} from '../saban/commercial-acquisition-review.mjs';
const now=new Date('2026-11-29T11:00:00Z'),observed_at=now.toISOString();
const flags={review_only:true,payment_verified:false};
const freelance={schema:'evercraft.systemia.freelance-demand-review.v1',observed_at,...flags,contact_authorized:false,send_authority:false,coverage_complete:false,state:'observed',rows:[],counts:{comments_read:30,comments_listed:133,read_holds:0,buyer_request_clues:0,scope_matches:0},comment_sample_truncated:true};
const external={schema:'evercraft.systemia.external-buyer-review.v1',observed_at,...flags,contact_authorized:false,execution_authorized:false,send_performed:false,coverage_complete:false,mode:'seed',counts:{reviewed:1,scope_matches:1},rows:[{state:'scope_review_required',hypotheses:[{key:'website-launch-service-v1'}],deadline:'2026-12-02T05:59:00Z',contact_authorized:false,execution_authorized:false,payment_verified:false}]};
const customer={schema:'evercraft.systemia.owned-reply-review.v1',observed_at,...flags,lane:'desk_history',external_effects_authorized:false,send_authority:false,provider_write_performed:false,full_history_confirmed:false,target_history:[{recipient:'private@example.test',outbound_messages_seen:2,current_reply_candidates:0}],desk_target_map:[],rows:[]};
test('bounded zero-yield sample defers repeat while P0 and live scope review remain protected',()=>{
 const r=planCommercialAcquisition({receipts:{freelance,external,customer},now});
 assert.deepEqual(r.recommendations.map(x=>x.lane),['findmypart_direct','first_party_requests','fresh_operational_demand']);
 assert.equal(r.lanes.find(x=>x.key==='freelance_board').next_action,'defer_repeat_sample_until_new_evidence');
 assert.equal(r.attributed_settled_revenue_cents,null);assert.equal(r.compute_consumption,null);assert.equal(r.execution_authorized,false);
 assert.ok(!JSON.stringify(r).includes('private@example.test'));
});
test('expired source deadline and stale or inconsistent sample cannot prioritize commercial work',()=>{
 const expired={...external,rows:[{...external.rows[0],deadline:'2026-11-28T00:00:00Z'}]};
 const r=planCommercialAcquisition({receipts:{freelance:{...freelance,counts:{...freelance.counts,scope_matches:2}},external:expired,customer:{...customer,observed_at:'2026-11-27T00:00:00Z'}},now});
 assert.deepEqual(r.recommendations.map(x=>x.lane),['findmypart_direct','fresh_operational_demand']);
 assert.equal(r.lanes.find(x=>x.key==='freelance_board').state,'stale_or_invalid');
 assert.equal(r.lanes.find(x=>x.key==='existing_customer').state,'stale_or_invalid');
 assert.equal(r.lanes.find(x=>x.key==='first_party_requests').scope_matches,0);
});
test('existing customer request precedes new exploration; no source access when disabled',()=>{
 const x={...customer,rows:[{state:'current_request_review',hypotheses:[{match_score:102}],qualified:false,contact_authorized:false,payment_verified:false}]};
 const r=planCommercialAcquisition({receipts:{freelance,external,customer:x},now});
 assert.deepEqual(r.recommendations.map(x=>x.lane),['findmypart_direct','existing_customer','first_party_requests']);
 assert.equal(runCommercialAcquisition({enabled:false,paths:{freelance:'/nonexistent'}}).state,'not_admitted');
 assert.deepEqual(runCommercialAcquisition({enabled:true,paths:{freelance:'/nonexistent'},now}).input_read_holds,['freelance']);
});

const short_cycle={schema:'evercraft.systemia.short-cycle-demand-review.v1',observed_at,...flags,external_effects_authorized:false,coverage_complete:false,
 sources:[{state:'observed'},{state:'held'},{state:'held'},{state:'held'}],
 counts:{index_pointers:2,distinct_research_signals:1,matched:1},original_source_checks:{attempted:1,verified:1,closed_or_ineligible:0,held:0,unprocessed:1},
 rows:[{prospect_key:'hn:12345',source_ref:'https://news.ycombinator.com/item?id=12345',source_observed_at:observed_at,original_source_verified:true,contact_authorized:false,paid_order_confirmed:false,hypotheses:[{key:'website-launch-service-v1'}]}]};
test('fresh original-source short-cycle opportunities outrank speculative exploration and long-cycle requests without displacing P0 or existing customers',()=>{
 const x={...customer,rows:[{state:'current_request_review',hypotheses:[{match_score:102}],qualified:false,contact_authorized:false,payment_verified:false}]};
 const r=planCommercialAcquisition({receipts:{freelance,external,customer:x,short_cycle},now});
 assert.deepEqual(r.recommendations.map(x=>x.lane),['findmypart_direct','existing_customer','short_cycle_requests']);
 assert.equal(r.lanes.find(x=>x.key==='short_cycle_requests').scope_matches,1);
 assert.equal(r.execution_authorized,false);
 assert.equal(r.attributed_settled_revenue_cents,null);
 assert.ok(!JSON.stringify(r).includes('12345'));
});
test('unverified original, mismatched counts and expired source never get a short-cycle review slot',()=>{
 for(const receipt of [
 {...short_cycle,rows:[{...short_cycle.rows[0],original_source_verified:false}]},
 {...short_cycle,counts:{...short_cycle.counts,matched:2}},
 {...short_cycle,rows:[{...short_cycle.rows[0],source_observed_at:'2026-11-21T00:00:00Z'}]},
 {...short_cycle,rows:[{...short_cycle.rows[0],source_ref:'https://example.test/12345'}]}
 ]){
 const r=planCommercialAcquisition({receipts:{short_cycle:receipt},now});
 assert.equal(r.lanes.find(x=>x.key==='short_cycle_requests').state,'stale_or_invalid');
 assert.ok(!r.recommendations.some(x=>x.lane==='short_cycle_requests'));
 }
});
