import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {reviewFieldEvidence} from '../systemia/organism/kaidance-field-intelligence-review.mjs';
const registry=JSON.parse(fs.readFileSync(new URL('../registry/kaidance-global-opportunity-sources.v1.json',import.meta.url)));
const sources=registry.future_sources_review_only.filter(x=>x.mission==='FIELD-001');
const now=new Date('2026-11-30T23:30:00.000Z');
const source=mode=>sources.find(s=>s.fulfillment===mode);
const obs=(s,over={})=>({source_url:s.url,reviewed_at:'2026-11-30T23:00:00.000Z',
 status:s.category==='contractor_listing'?'open_on_review':'intake_on_review',
 source_excerpt:'Synthetic fixture: contractor opportunity description.',evidence_ref:'fixture:synthetic-001',...over});
const run=observations=>reviewFieldEvidence({registry,observations,now});
test('remote opportunities prioritized, source descriptions preserved, no buyers or revenue inferred',()=>{
 const remote=obs(source('remote_media')),local=obs(source('local_field'));
 const r=run([local,remote,remote]);
 assert.equal(r.candidates.length,2);
 assert.equal(r.candidates[0].fulfillment,'remote_media');
 assert.equal(r.candidates[0].source_excerpt,remote.source_excerpt);
 assert.match(r.candidates[0].evidence_hash,/^sha256:[0-9a-f]{64}$/);
 for(const c of r.candidates){
  assert.equal(c.buyer_verified,false);assert.equal(c.execution_authorized,false);
  assert.equal(c.outreach_authorized,false);assert.equal(c.rate_usd,null);
  assert.equal(c.revenue_usd,null);assert.equal(c.application_authorized,false);
 }
 assert.equal(r.qualified_buyers,0);assert.equal(r.earned_revenue_usd,0);
});
test('latest closure supersedes prior open evidence regardless of input order',()=>{
 const s=source('remote_media');
 const closed=obs(s,{status:'closed',reviewed_at:'2026-11-30T23:10:00.000Z'});
 for(const rows of [[closed,obs(s)],[obs(s),closed]]){
  const r=run(rows);assert.equal(r.candidates.length,0);assert.equal(r.held[0].reason,'closed');
 }
});
test('same-time contradictory evidence fails closed',()=>{
 const s=source('remote_media');
 const r=run([obs(s),obs(s,{status:'closed'})]);
 assert.equal(r.candidates.length,0);assert.equal(r.held[0].reason,'conflicting_same_time_evidence');
});
test('stale evidence and public records are not demand',()=>{
 const r=run([obs(source('remote_media'),{reviewed_at:'2026-11-26T23:00:00.000Z'}),
  obs(source('remote_research'),{status:'reference_only'})]);
 assert.equal(r.candidates.length,0);
 assert.deepEqual(r.held.map(x=>x.reason).sort(),['reference_not_demand','stale_evidence']);
});
test('unapproved source, future evidence and invalid date hold the batch',()=>{
 const s=source('remote_media');
 for(const change of [{source_url:'https://example.com/'},{reviewed_at:'2026-12-01T00:00:00.000Z'},
 {reviewed_at:'2026-11-31T23:00:00.000Z'}]){
  const r=run([obs(s),obs(s,change)]);
  assert.equal(r.rejected.length,1);assert.equal(r.candidates.length,0);
 }
});
test('registry cannot authorize outreach or make a source a qualified buyer',()=>{
 for(const mutate of [r=>r.outreach_authorized=true,
  r=>r.future_sources_review_only.find(x=>x.mission==='FIELD-001').qualified_buyer=true]){
  const r=structuredClone(registry);mutate(r);
  assert.throws(()=>reviewFieldEvidence({registry:r,observations:[],now}));
 }
});

import {evaluateFieldSnapshot} from '../systemia/organism/kaidance-field-intelligence-snapshot.mjs';
const snapshot=JSON.parse(fs.readFileSync(new URL('../registry/field-intelligence-source-review.2026-12-03.json',import.meta.url)));
test('five actual first-party reviewed sources become review-only candidates at evidence time',()=>{
 const r=evaluateFieldSnapshot(snapshot,registry,{now:new Date(snapshot.reviewed_at)});
 assert.equal(r.registered_sources,sources.length);
 assert.equal(r.candidates.length,5);
 assert.equal(r.candidates[0].fulfillment,'remote_media');
 assert.equal(r.candidates[1].fulfillment,'remote_media_or_field');
 assert.equal(r.qualified_buyers,0);
 assert.equal(r.earned_revenue_usd,0);
 for(const c of r.candidates){
  assert.equal(c.revenue_desk_admission_authorized,false);
  assert.equal(c.review_note_is_untrusted,true);
  assert.ok(c.review_note);
 }
});
test('actual source review expires instead of silently refreshing',()=>{
 const r=evaluateFieldSnapshot(snapshot,registry,{now:new Date(+new Date(snapshot.reviewed_at)+73*3600000)});
 assert.equal(r.candidates.length,0);
 assert.equal(r.held.length,5);
 assert.ok(r.held.every(x=>x.reason==='stale_evidence'));
});
test('manual snapshot cannot assert live fetch or change evidence URLs',()=>{
 for(const mutate of [s=>s.source_claims_live=true,s=>s.observations[0].evidence_ref='https://example.com/']){
  const s=structuredClone(snapshot);mutate(s);
  assert.throws(()=>evaluateFieldSnapshot(s,registry,{now:new Date(snapshot.reviewed_at)}));
 }
});

const remoteSnapshot=JSON.parse(fs.readFileSync(new URL('../registry/field-intelligence-source-review.2026-12-05.json',import.meta.url)));
test('refreshed remote channels distinguish career terms from contractor intake',()=>{
 const r=evaluateFieldSnapshot(remoteSnapshot,registry,{now:new Date(remoteSnapshot.reviewed_at)});
 assert.equal(r.candidates.length,4);
 assert.equal(r.candidates.filter(c=>c.qualification==='career_terms_review_only').length,2);
 assert.equal(r.candidates.filter(c=>c.category==='contractor_listing').length,1);
 assert.equal(r.candidates.filter(c=>c.category==='contractor_intake').length,1);
 assert.ok(r.candidates.every(c=>!c.execution_authorized&&!c.application_authorized&&c.rate_usd===null));
 assert.equal(r.qualified_buyers,0);
});

import {assessFieldAssignment} from '../systemia/organism/field-intelligence-assignment-economics.mjs';
const exampleAssignment={source_rechecked:true,scope_confirmed:true,engagement_terms_confirmed:true,
 eligibility_confirmed:true,rights_confirmed:true,capacity_confirmed:true,written_payment_terms_confirmed:true,
 gross_cents:15000,direct_cost_cents:1000,travel_cost_cents:0,fee_cents:500,upfront_cost_cents:0,
 minimum_net_hourly_cents:2500,production_minutes:120,travel_minutes:0,revision_minutes:30,administration_minutes:30,payout_days:7};
test('synthetic assignment economics include revision and administration time without counting revenue',()=>{
 const r=assessFieldAssignment(exampleAssignment);
 assert.equal(r.status,'reviewable_estimate');
 assert.equal(r.estimate.estimated_net_cents,13500);
 assert.equal(r.estimate.estimated_net_hourly_cents,4500);
 assert.equal(r.earned_revenue_cents,0);
 assert.equal(r.execution_authorized,false);
});
test('unknown rate, payout, eligibility or rights never pass economics review',()=>{
 for(const key of ['gross_cents','payout_days','eligibility_confirmed','rights_confirmed']){
  const r=assessFieldAssignment({...exampleAssignment,[key]:null});assert.equal(r.status,'held');
 }
});
test('upfront expense or unprofitable work is held',()=>{
 for(const change of [{upfront_cost_cents:1},{gross_cents:100},{minimum_net_hourly_cents:5000}]){
  assert.equal(assessFieldAssignment({...exampleAssignment,...change}).status,'held');
 }
});
