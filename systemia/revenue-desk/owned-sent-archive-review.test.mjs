import test from 'node:test';
import assert from 'node:assert/strict';
import {projectSentArchiveReview,readOwnedSentArchiveReview} from './owned-sent-archive-review.mjs';
const at='2026-12-17T04:09:09.216Z',now=new Date('2026-12-17T04:11:00Z');
function fixture(){
 return {now,listing:{schema:'evercraft.systemia.gmail-history-checkpoint.v1',scope:'sent',
 query:'in:anywhere -in:drafts in:sent',listing_exhausted:true,next_page:null,pages:1,
 mailbox_binding_ref:'a'.repeat(64),started_at:'2026-12-17T02:25:40.487Z',ids:['m1','m2']},
 rows:[{message_id:'m1',thread_id:'t1',direction:'outbound',occurred_at:'2026-12-16T00:00:00Z',
 from_address:'owner@example.test',to_addresses:['known@example.test']}],
 receipt:{schema:'evercraft.systemia.gmail-archive-heartbeat.v1',status:'checkpoint_saved',
 provider_requests:1,send_authority:false,coverage_verified:false,provider_send_performed:false,
 tick:Math.floor(Date.parse(at)/300000),at,reason:null,listed_ids:2,metadata_saved:1,
 listing_exhausted:true,checkpoint_saved:true,full_history_confirmed:false,provider_quota_verified:false},
 prospects:[{prospect_key:'p1',business_email:'known@example.test'},{prospect_key:'p2',business_email:'unseen@example.test'}]};
}
test('partial checkpoint establishes positive prior contact only; no identifiers or clearance',()=>{
 const r=projectSentArchiveReview(fixture());
 assert.equal(r.observed_prior_contact_rows,1);
 assert.equal(r.unresolved_candidate_rows,1);
 assert.equal(r.archive_rows,1);
 assert.equal(r.contact_clearance,false);
 assert.equal(r.send_authority,false);
 assert.equal(r.verified_cash_usd,null);
 assert.ok(!JSON.stringify(r).includes('example.test'));
 assert.ok(!JSON.stringify(r).includes('m1'));
});
test('explicit organization routes can observe prior organization contact without inferring aliases',()=>{
 const f=fixture();
 f.organizationRegistry=[{organization_key:'o1',state:'review_required',evidence_ref:'fixture',
 contact_emails:['known@example.test','unseen@example.test']}];
 const r=projectSentArchiveReview(f);
 assert.equal(r.observed_prior_organization_rows,2);
 assert.equal(r.observed_prior_contact_rows,1);
 assert.equal(r.contact_clearance,false);
});
test('durable completed archive still is not full coverage',()=>{
 const f=fixture();f.rows.push({...f.rows[0],message_id:'m2'});
 f.receipt.metadata_saved=2;f.receipt.status='listed_archive_collected';
 const r=projectSentArchiveReview(f);
 assert.equal(r.full_history_confirmed,false);assert.equal(r.provider_quota_verified,false);
 assert.equal(r.send_authority,false);assert.equal(r.archive_rows,2);
});
test('held, in-progress, mismatched, false authority and malformed checkpoints reject',()=>{
 for(const change of [f=>f.receipt.status='attempt_in_progress',f=>f.receipt.status='held',
 f=>f.receipt.metadata_saved=0,f=>f.receipt.send_authority=true,f=>f.receipt.coverage_verified=true,
 f=>f.receipt.tick++,f=>f.receipt.status='listed_archive_collected',f=>f.listing.ids.reverse(),
 f=>f.rows[0].direction='inbound',f=>f.listing.ids.push('m1'),f=>f.receipt.provider_requests=51,
 f=>f.listing.scope='all',f=>f.receipt.reason='provider_hold']){
  const f=fixture();change(f);assert.throws(()=>projectSentArchiveReview(f),/commercial_sent_archive_review_hold/);
 }
});
test('CI never accesses the actual owner archive',()=>{
 const prior=process.env.GITHUB_ACTIONS;
 try{process.env.GITHUB_ACTIONS='true';assert.throws(()=>readOwnedSentArchiveReview({prospects:[]}),/commercial_sent_archive_review_hold/)}
 finally{if(prior===undefined)delete process.env.GITHUB_ACTIONS;else process.env.GITHUB_ACTIONS=prior}
});
