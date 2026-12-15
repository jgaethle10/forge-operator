import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {projectCommercialContinuity,commercialContinuityPulse} from './commercial-continuity-review.mjs';
const now=new Date('2026-12-15T07:43:00Z'),at='2026-12-15T07:40:00Z';
function fixture(){return {now,historical:{observed_at:at,full_history_confirmed:false,exact_body_verified:false,send_authority:false,results:[
{local_id:1,state:'unique_metadata_match',matches:[{message_id:'id1',occurred_at:at}]},
{local_id:2,state:'ambiguous',matches:[{message_id:'id2',occurred_at:at},{message_id:'id3',occurred_at:at}]}
]},recent:{schema:'evercraft.systemia.gmail-owned-metadata-snapshot.v1',source:'authenticated_gmail_readonly_api',observed_at:at,provider_send_performed:false,listing_exhausted:true,full_history_confirmed:false,mailbox_scope:'lookback_hours_30',messages:[
{message_id:'id1',direction:'outbound',occurred_at:at,from_address:'private@example.test'},
{message_id:'id4',direction:'inbound',occurred_at:at}
]}}}
test('separate overlapping scopes; unknown cash and customer counts; no personal data',()=>{
 const r=projectCommercialContinuity(fixture());
 assert.equal(r.historical_rows,2);assert.equal(r.metadata_matches,1);assert.equal(r.historical_review_required,1);
 assert.equal(r.recent_provider_messages,2);assert.equal(r.recent_outbound,1);assert.equal(r.recent_inbound,1);
 assert.equal(r.verified_cash_usd,null);assert.equal(r.verified_customer_outreach,null);
 assert.equal(r.send_authority,false);assert.equal(r.full_history_confirmed,false);
 assert.ok(!JSON.stringify(r).includes('private@example.test'));assert.ok(!JSON.stringify(r).includes('id1'));
});
test('duplicate provider and local claims fail closed',()=>{
 const f=fixture();f.recent.messages.push(f.recent.messages[0]);assert.throws(()=>projectCommercialContinuity(f),/evidence_hold/);
 const g=fixture();g.historical.results.push({...g.historical.results[0],local_id:3});assert.throws(()=>projectCommercialContinuity(g),/evidence_hold/);
});
test('false authority, malformed ambiguity, and future observations held',()=>{
 for(const change of [f=>f.historical.send_authority=true,f=>f.recent.full_history_confirmed=true,f=>f.historical.results[1].matches.pop(),f=>f.recent.observed_at='2027-01-01T00:00:00Z']){
  const f=fixture();change(f);assert.throws(()=>projectCommercialContinuity(f),/evidence_hold/);
 }
});
test('owned private inputs produce one review task, never a sender',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'commercial-review-'));
 try{
  const f=fixture(),historicalFile=path.join(dir,'history.json'),recentFile=path.join(dir,'recent.json');
  fs.writeFileSync(historicalFile,JSON.stringify(f.historical),{mode:0o600});fs.writeFileSync(recentFile,JSON.stringify(f.recent),{mode:0o600});
  const args={root:dir,historicalFile,recentFile,now};
  assert.equal(commercialContinuityPulse(args).candidates.length,0);
  const r=commercialContinuityPulse({...args,enabled:true});
  assert.equal(r.summary.state,'partial_history_reconciled');assert.equal(r.candidates.length,1);assert.equal(r.candidates[0].outreach_authorized,false);
  assert.ok(r.summary.source_fingerprints.historical.startsWith('sha256:'));
  fs.chmodSync(recentFile,0o644);
  assert.equal(commercialContinuityPulse({...args,enabled:true}).summary.state,'commercial_continuity_binding_or_evidence_hold');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
