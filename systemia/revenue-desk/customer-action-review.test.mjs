import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {projectCustomerActions} from './customer-action-review.mjs';
const now=new Date('2026-11-29T01:30:00Z'),at='2026-11-29T01:00:00Z',hash=x=>createHash('sha256').update(x).digest('hex');
const row=(id,recipient,state='current_request_review',excerpt='Can you provide a quote?')=>({message_id:id,thread_id:'thread'+id,recipient,state,observed_at:at,evidence_ref:'gmail-message:'+id,excerpt,excerpt_sha256:hash(excerpt),hypotheses:[],qualified:false,contact_authorized:false,payment_verified:false});
const packet=rows=>({schema:'evercraft.systemia.owned-reply-review.v1',observed_at:at,review_only:true,external_effects_authorized:false,send_authority:false,provider_write_performed:false,rows});
test('unmatched explicit request becomes actionable private interpretation, replay deduped',()=>{
 const x=row('1','buyer@example.test');const p=packet([x]);const r=projectCustomerActions([p,p],{now});
 assert.equal(r.counts.unmatched_requests,1);assert.equal(r.counts.replays,1);assert.equal(r.actions[0].contact_authorized,false);
});
test('positive suppression overrides same recipient across threads and no quote is generated',()=>{
 const x=row('1','buyer@example.test'),y=row('2','buyer@example.test','suppression_review','Not interested');
 const r=projectCustomerActions([packet([x,y])],{now});
 assert.equal(r.counts.unmatched_requests,0);assert.equal(r.counts.suppression_reviews,2);
 assert.ok(r.actions.every(a=>a.offer_keys.length===0&&!a.contact_authorized));
});
test('tampered, conflicting and authority-bearing records held',()=>{
 const x=row('1','buyer@example.test'),y=row('1','buyer@example.test','current_request_review','Different request');
 const r=projectCustomerActions([packet([x,y,{...row('2','buyer2@example.test'),excerpt:'tamper'},{...row('3','buyer3@example.test'),qualified:true}])],{now});
 assert.equal(r.actions.length,0);assert.equal(r.counts.conflicts,1);assert.equal(r.counts.rejected,2);
});

test('old false-positive employment notification removed from commercial actions',()=>{
 const x=row('1','alerts@indeed.com','current_request_review','Your background is a match. If interested in applying, apply now.\nJob type: Freelance\nSalary: $20 per hour');
 const r=projectCustomerActions([packet([x])],{now});
 assert.equal(r.counts.nonbuyer_messages_excluded,1);assert.equal(r.counts.unmatched_requests,0);
});
