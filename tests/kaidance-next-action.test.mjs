import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {planKaidanceNextAction,writeKaidanceNextAction}
 from '../systemia/organism/kaidance-next-action.mjs';

const now=new Date('2026-11-22T23:00:00.000Z');
const stamp=now.toISOString();
const digest='sha256:'+'a'.repeat(64);
const companyReport={
 schema:'evercraft.kaidance.company-heartbeat.v1',observed_at:stamp,
 heartbeat_seconds:300};
const companyQueue={
 schema:'evercraft.kaidance.company-heartbeat.queue.v1',observed_at:stamp,
 execution_authorized:false,candidates:[{
  action:'bind_existing_systemia_capability_or_admit_bounded_new_adapter',
  work_key:'product:aliev:adapter-admission',authority:'source_review_required'
 }]
};
const checkout={schema:'evercraft.kaidance.offer-checkout-heartbeat.v1',
 observed_at:stamp,readiness:'exact_link_candidates_verified',
 changes_to_stripe_tax_settings:0,sensitive_provider_data_exported:false};
const checkoutActions={
 schema:'evercraft.payments.kaidance-heartbeat-actions.v1',
 observed_at:stamp,candidate_count:1,actions:[{action:'review'}],
 proposed_checkout_placements:[{offer_key:'owned-product'}],
 provider_write_authorized:false,publisher_write_authorized:false
};
const sourceCandidate={schema:'evercraft.kaidance.code-improvement-beat.v1',
 observed_at:stamp,state:'candidate_proposed',
 current_review_goal:'mossmere-engine-review-abc',
 candidate_digest:digest,red_green_proof:true,
 canonical_source_changes:0,remote_prs_created:0};
const candidateProof={schema:'evercraft.kaidance.source-repair-candidate.v1',
 state:'candidate_proposed',candidate_digest:digest,
 review_goal_key:'mossmere-engine-review-abc',red_green_proof:{
  postpatch_regression_passed:true,prepatch_regression_failed:true,
  tested_candidate_sha256:digest},publisher_authority_granted:false,
 git_branch_created:false};
const fresh=data=>({status:'fresh',data});
function plan(sources={},previous=null){
 return planKaidanceNextAction({now,companyReport,companyQueue,sources,previous});
}
test('one-company beat names unbound product as source review, not autonomous work',()=>{
 const {report,snapshot}=plan();
 assert.equal(report.current_next_action.work_key,'product:aliev:adapter-admission');
 assert.equal(report.execution_performed,false);
 assert.equal(report.checkout_mutations,0);
 assert.equal(report.customer_contacts,0);
 assert.equal(snapshot.counts.admitted,0);
 assert.equal(snapshot.counts.changed,1);
 assert.equal(report.source_status.checkout,'missing');
});
test('verified exact checkout handoff outranks a valid source-repair PR proposal',()=>{
 const {report}=plan({checkout:fresh(checkout),checkoutActions:fresh(checkoutActions),
  candidate:fresh(sourceCandidate),candidateProof:fresh(candidateProof)});
 assert.equal(report.current_next_action.work_key,'checkout:verified-candidates');
 assert.equal(report.current_next_action.authority,'existing_clip_and_payments_policy');
 assert.equal(report.candidates.some(c=>c.work_key==='worlds:signed-draft-pr-review'),true);
 assert.equal(report.execution_performed,false);
});
test('Saban recovery hold outranks revenue offer and cannot replay itself',()=>{
 const worlds={schema:'evercraft.kaidance.saban-world-review.v1',
  observed_at:stamp,local_readonly_completed:false,
  operator_reconciliation_required:true,source_fingerprint:digest};
 const {report,snapshot}=plan({checkout:fresh(checkout),
  checkoutActions:fresh(checkoutActions),worlds:fresh(worlds)});
 assert.equal(report.status,'requires_reconciliation');
 assert.equal(report.current_next_action.work_key,'worlds:goal-reconciliation');
 assert.equal(report.current_next_action.dispatch_authorized,false);
 assert.equal(snapshot.counts.admitted,0);
 assert.equal(snapshot.counts.held,1);
});
test('checkout mismatch is held, never accepted as a verified offer',()=>{
 const bad={...checkoutActions,publisher_write_authorized:true};
 const {report}=plan({checkout:fresh(checkout),checkoutActions:fresh(bad)});
 assert.equal(report.status,'requires_reconciliation');
 assert.equal(report.current_next_action.work_key,'checkout:receipt-mismatch');
 assert.equal(report.candidates.some(x=>x.work_key==='checkout:verified-candidates'),false);
});
test('a red/green proposal requires both current matching candidate and proof',()=>{
 const good=plan({candidate:fresh(sourceCandidate),candidateProof:fresh(candidateProof)});
 assert.equal(good.report.current_next_action.work_key,'worlds:signed-draft-pr-review');
 assert.equal(good.report.current_next_action.authority,'signed_systemia_gate_required');
 const bad=plan({candidate:fresh(sourceCandidate),
  candidateProof:fresh({...candidateProof,candidate_digest:'sha256:'+'b'.repeat(64)})});
 assert.equal(bad.report.current_next_action.work_key,'worlds:invalid-code-candidate');
 assert.equal(bad.report.status,'requires_reconciliation');
});
test('same next action on another heartbeat is observation, not new progress',()=>{
 const first=plan();
 const again=plan({},first.state);
 assert.equal(first.snapshot.counts.changed,1);
 assert.equal(again.snapshot.counts.changed,0);
 assert.equal(again.snapshot.counts.admitted,0);
 assert.equal(first.report.decision_ref,again.report.decision_ref);
});
test('untrusted company dispatch permission and incompatible clocks fail closed',()=>{
 assert.throws(()=>planKaidanceNextAction({now,companyReport,
  companyQueue:{...companyQueue,execution_authorized:true}}));
 assert.throws(()=>planKaidanceNextAction({now,companyReport:{
  ...companyReport,observed_at:'2026-11-22T17:00:00Z'},companyQueue}));
});
function privateWrite(file,value){
 fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
 fs.writeFileSync(file,JSON.stringify(value)+'\n',{mode:0o600});
}
test('actual on-disk sibling observations are read privately, freshness checked, and repeat deduped',()=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-kaidance-next-action-'));
 const out=path.join(base,'kaidance-company-heartbeat');
 try{
  privateWrite(path.join(base,'kaidance-offer-checkout','latest.json'),checkout);
  privateWrite(path.join(base,'kaidance-offer-checkout','actions.json'),checkoutActions);
  const first=writeKaidanceNextAction({outDir:out,companyReport,companyQueue,now});
  assert.equal(first.report.current_next_action.work_key,'checkout:verified-candidates');
  assert.equal(first.snapshot.counts.changed,1);
  assert.equal(fs.statSync(path.join(out,'next-action.json')).mode&0o777,0o600);
  const second=writeKaidanceNextAction({outDir:out,companyReport,companyQueue,now});
  assert.equal(second.snapshot.counts.changed,0);
  assert.equal(second.report.decision_ref,first.report.decision_ref);
  assert.equal(second.snapshot.counts.admitted,0);
  const stale={...checkout,observed_at:'2026-11-22T22:00:00.000Z'};
  privateWrite(path.join(base,'kaidance-offer-checkout','latest.json'),stale);
  const third=writeKaidanceNextAction({outDir:out,companyReport,companyQueue,now});
  assert.equal(third.report.source_status.checkout,'stale');
  assert.equal(third.report.current_next_action.work_key,'product:aliev:adapter-admission');
 }finally{fs.rmSync(base,{recursive:true,force:true})}
});
test('untrusted source symlink produces reconciliation hold, not a customer action',()=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-kaidance-next-action-symlink-'));
 const out=path.join(base,'kaidance-company-heartbeat');
 try{
  const shared=path.join(base,'outside.json');
  privateWrite(shared,checkout);
  const merchantDir=path.join(base,'kaidance-offer-checkout');
  fs.mkdirSync(merchantDir,{mode:0o700});
  fs.symlinkSync(shared,path.join(merchantDir,'latest.json'));
  const r=writeKaidanceNextAction({outDir:out,companyReport,companyQueue,now});
  assert.equal(r.report.source_status.checkout,'invalid');
  assert.equal(r.report.current_next_action.work_key,'receipts:checkout:investigate');
  assert.equal(r.report.status,'requires_reconciliation');
  assert.equal(r.report.execution_performed,false);
 }finally{fs.rmSync(base,{recursive:true,force:true})}
});

test('unrecognized output directory never scans unrelated sibling merchant data',()=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-kaidance-unnamed-root-'));
 try{
  privateWrite(path.join(base,'kaidance-offer-checkout','latest.json'),checkout);
  privateWrite(path.join(base,'kaidance-offer-checkout','actions.json'),checkoutActions);
  const result=writeKaidanceNextAction({outDir:path.join(base,'misc-workdir'),
   companyReport,companyQueue,now});
  assert.equal(result.report.current_next_action.work_key,'product:aliev:adapter-admission');
  assert.equal(result.report.source_status.checkout,'missing');
 }finally{fs.rmSync(base,{recursive:true,force:true})}
});

const merchant='acct_SYNTHETIC';
const paymentSession='cs_live_SYNTHETIC';
const paymentKey='hosted-'+createHash('sha256').update(JSON.stringify([merchant,paymentSession])).digest('hex').slice(0,32);
function paymentInbox(reversal=false){
 return {schema:'evercraft.systemia.hosted-payment-review-inbox.v1',source:'evercraft_payments_private_provider_journal',
  generated_at:stamp,merchant_account_id:merchant,total:1,paid_pending_scope_review:reversal?0:1,reversal_attention:reversal?1:0,
  fulfillment_jobs_created:0,customer_messages_sent:0,orders:[{
   schema:'evercraft.systemia.hosted-payment-review.v1',review_key:'review:'+paymentKey,canonical_payment_order_key:paymentKey,
   merchant_account_id:merchant,provider_receipt_ref:'stripe:checkout:'+paymentSession,offer_key:'weekly-social',amount_cents:10000,currency:'usd',
   state:reversal?'payment_reversal_attention_required':'payment_verified_scope_and_capacity_review_required',
   customer_contact_present:false,scope_accepted:false,capacity_approved:false,fulfillment_job_created:false,entitlement_issued:false,operator_action_required:true,payout_verified:false}]};
}
function paidPlan(inbox,account=merchant,extra={}){
 return planKaidanceNextAction({now,companyReport,companyQueue,approvedAccountId:account,
  sources:{paymentReview:fresh(inbox),checkout:fresh(checkout),checkoutActions:fresh(checkoutActions),...extra}});
}
test('existing private payment review outranks prospective checkout, never authorizes work',()=>{
 const {report}=paidPlan(paymentInbox());
 assert.equal(report.current_next_action.action_key,'reconcile_current_payment_scope_delivery_and_capacity_before_admission');
 assert.equal(report.current_next_action.dispatch_authorized,false);
 assert.equal(report.execution_performed,false);
 assert.equal(report.provider_receipt_independently_refetched,false);
 assert.ok(!JSON.stringify(report).includes(paymentSession));
 assert.ok(!JSON.stringify(report).includes(merchant));
});
test('reversal outranks prospective paid work; wrong amount, account, duplicate or stale snapshot holds',()=>{
 assert.equal(paidPlan(paymentInbox(true)).report.current_next_action.action_key,'hold_and_reconcile_reversed_payment');
 for(const [inbox,account] of [[paymentInbox(),'acct_WRONG'],[{...paymentInbox(),generated_at:'2026-11-22T22:00:00Z'},merchant],[{...paymentInbox(),orders:[{...paymentInbox().orders[0],amount_cents:1}]},merchant],[{...paymentInbox(),total:2,paid_pending_scope_review:2,orders:[...paymentInbox().orders,...paymentInbox().orders]},merchant]]){
  const r=paidPlan(inbox,account).report;
  assert.equal(r.status,'requires_reconciliation');
  assert.equal(r.current_next_action.action_key,'reconcile_private_merchant_review_inbox');
  assert.equal(r.execution_performed,false);
 }
});
test('actual canonical payment sibling is optional, private, and stale snapshots do not nominate a payment',()=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-paid-work-first-'));
 try{
  const out=path.join(base,'kaidance-company-heartbeat');
  const file=path.join(base,'payments','systemia-review-inbox.json');
  privateWrite(file,paymentInbox());
  const read=()=>writeKaidanceNextAction({outDir:out,companyReport,companyQueue,now,approvedAccountId:merchant});
  assert.equal(read().report.current_next_action.action_key,'reconcile_current_payment_scope_delivery_and_capacity_before_admission');
  assert.equal(read().snapshot.counts.changed,0);
  privateWrite(file,{...paymentInbox(),generated_at:'2026-11-22T22:00:00Z'});
  assert.equal(read().report.source_status.paymentReview,'stale');
  assert.equal(read().report.current_next_action.work_key,'product:aliev:adapter-admission');
 }finally{fs.rmSync(base,{recursive:true,force:true})}
});

test('Friday missed edition and digest-bound editorial review enter arbitration without dispatch',()=>{
 const editions=[{edition:'2026-12-18',status:'editorial_delivery_unverified',receipt_sha256:digest},{edition:'2026-12-11',status:'activation_required'}];
 const base={lane_key:'atmosphere-001',authority:'systemia_operator_review_required',execution_authorized:false,dispatch_authorized:false,publication_authorized:false};
 const rows=[{...base,edition:editions[0].edition,work_key:'atmosphere-001:friday-research:2026-12-18',source_state:editions[0].status,action:'complete_friday_scientific_review_and_verify_journal_delivery',evidence_ref:digest},{...base,edition:editions[1].edition,work_key:'atmosphere-001:friday-research:2026-12-11',source_state:editions[1].status,action:'reconcile_friday_atmosphere_missing_or_held_edition',evidence_ref:'source:github:issue:2705'}];
 const run=candidates=>planKaidanceNextAction({now,companyReport:{...companyReport,atmosphere_friday:{publication_authorized:false,editions}},companyQueue:{...companyQueue,candidates}});
 const {report}=run(rows);
 assert.equal(report.current_next_action.work_key,rows[1].work_key);
 assert.ok(report.candidates.some(x=>x.work_key===rows[0].work_key));
 assert.ok(report.candidates.every(x=>x.dispatch_authorized===false));
 const forged=run([{...rows[0],evidence_ref:'sha256:'+'b'.repeat(64)},{...rows[1],execution_authorized:true}]);
 assert.ok(!forged.report.candidates.some(x=>x.lane_key==='atmosphere-001'));
});


function contributionFixture(patch={},rowPatch={}){
 const row={work_key:'contribution:github:example/project#1',source_url:'https://github.com/example/project/issues/1',
  evidence_ref:digest,amount_minor:10000,currency:'USD',next_action:'verify_authoritative_evidence_and_review_scope',
  authority:'systemia_operator_review_required',dispatch_authorized:false,outreach_authorized:false,payment_verified:false,...rowPatch};
 const body={schema:'evercraft.contribution.review-queue.v1',observed_at:stamp,execution_authorized:false,candidates:[row],held:[],rejected:0,...patch};
 return {...body,receipt_hash:'sha256:'+createHash('sha256').update(JSON.stringify(body)).digest('hex')};
}
test('contribution queue becomes an existing revenue review action only',()=>{
 const {report,snapshot}=plan({contribution:fresh(contributionFixture())});
 assert.equal(report.current_next_action.work_key,'contribution:github:example/project#1');
 assert.equal(report.current_next_action.dispatch_authorized,false);
 assert.equal(report.execution_performed,false);
 assert.equal(snapshot.counts.admitted,0);
});
test('contribution receipt tampering and asserted authorization fail closed',()=>{
 for(const receipt of [{...contributionFixture(),receipt_hash:digest},contributionFixture({},{dispatch_authorized:true}),contributionFixture({},{payment_verified:true}),contributionFixture({},{work_key:'contribution:github:other/project#1'}),contributionFixture({observed_at:'2026-11-22T22:00:00Z'})]){
  const {report}=plan({contribution:fresh(receipt)});
  assert.equal(report.source_status.contribution,'invalid');
  assert.equal(report.current_next_action.work_key,'receipts:contribution:investigate');
 }
});
test('contribution queue does not outrank verified checkout',()=>{
 const {report}=plan({contribution:fresh(contributionFixture()),checkout:fresh(checkout),checkoutActions:fresh(checkoutActions)});
 assert.equal(report.current_next_action.work_key,'checkout:verified-candidates');
});
test('existing canonical private sibling reader ingests contribution review receipt',()=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-contribution-review-'));
 try{
  privateWrite(path.join(base,'contribution-engine','review-queue.json'),contributionFixture());
  const {report,snapshot}=writeKaidanceNextAction({outDir:path.join(base,'kaidance-company-heartbeat'),companyReport,companyQueue,now});
  assert.equal(report.current_next_action.work_key,'contribution:github:example/project#1');
  assert.equal(snapshot.counts.admitted,0);
 }finally{fs.rmSync(base,{recursive:true,force:true})}
});


function contributionInput(patch={},rowPatch={}){
 const row={sourceUrl:'https://github.com/example/project/issues/1',policyUrl:'https://example.org/policy',
  checkedAt:stamp,open:true,unclaimed:true,noCompetingPR:true,eligible:true,noFee:true,rightsCleared:true,
  deliveryVerified:true,isolatedWorkspace:true,aiPolicy:'assisted_allowed',maintainerApproved:true,
  fundingVerified:true,amountMinor:10000,currency:'USD',fundingUrl:'https://example.org/funding',
  payoutTermsVerified:true,evidenceRef:digest,...rowPatch};
 const body={schema:'evercraft.contribution.qualified-input.v1',observed_at:stamp,execution_authorized:false,rows:[row],...patch};
 return {...body,receipt_hash:'sha256:'+createHash('sha256').update(JSON.stringify(body)).digest('hex')};
}
test('private radar intake is qualified by same heartbeat without a second writer',()=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-contribution-input-'));
 try{
  privateWrite(path.join(base,'contribution-engine','qualified-input.json'),contributionInput());
  const result=writeKaidanceNextAction({outDir:path.join(base,'kaidance-company-heartbeat'),companyReport,companyQueue,now});
  assert.equal(result.report.current_next_action.work_key,'contribution:github:example/project#1');
  assert.equal(result.snapshot.counts.admitted,0);
  assert.equal(fs.existsSync(path.join(base,'contribution-engine','review-queue.json')),false);
 }finally{fs.rmSync(base,{recursive:true,force:true})}
});
test('unfunded radar input cannot nominate paid engineering work',()=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-contribution-unfunded-'));
 try{
  privateWrite(path.join(base,'contribution-engine','qualified-input.json'),contributionInput({},{fundingVerified:false}));
  const result=writeKaidanceNextAction({outDir:path.join(base,'kaidance-company-heartbeat'),companyReport,companyQueue,now});
  assert.equal(result.report.candidates.some(x=>x.work_key.startsWith('contribution:github:')),false);
 }finally{fs.rmSync(base,{recursive:true,force:true})}
});
test('stale or tampered radar batch suppresses even a fresh legacy queue',()=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-contribution-stale-'));
 try{
  const file=path.join(base,'contribution-engine','qualified-input.json');
  privateWrite(path.join(base,'contribution-engine','review-queue.json'),contributionFixture());
  privateWrite(file,contributionInput({observed_at:'2026-11-22T20:00:00Z'}));
  let result=writeKaidanceNextAction({outDir:path.join(base,'kaidance-company-heartbeat'),companyReport,companyQueue,now});
  assert.equal(result.report.source_status.contribution,'stale');
  assert.equal(result.report.candidates.some(x=>x.work_key.startsWith('contribution:github:')),false);
  privateWrite(file,{...contributionInput(),receipt_hash:digest});
  result=writeKaidanceNextAction({outDir:path.join(base,'kaidance-company-heartbeat'),companyReport,companyQueue,now});
  assert.equal(result.report.source_status.contribution,'invalid');
  assert.equal(result.report.current_next_action.work_key,'receipts:contribution:investigate');
 }finally{fs.rmSync(base,{recursive:true,force:true})}
});
test('batch cannot claim a future source verification',()=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-contribution-future-'));
 try{
  privateWrite(path.join(base,'contribution-engine','qualified-input.json'),contributionInput({},{checkedAt:'2026-11-22T23:01:00Z'}));
  const result=writeKaidanceNextAction({outDir:path.join(base,'kaidance-company-heartbeat'),companyReport,companyQueue,now});
  assert.equal(result.report.source_status.contribution,'invalid');
 }finally{fs.rmSync(base,{recursive:true,force:true})}
});

test('AliEV standing source hold follows qualified contribution and checkout, with no dispatch',()=>{
 const session={schema:'evercraft.kaidance.aliev-session-continuity.v1',observed_at:stamp,
  live_source_refresh_verified:false,source_ingest_authorized:false,
  execution_authorized:false,commercial_release_authorized:false};
 const task={work_key:'aliev:session-freshness-reconcile',lane_key:'energy-infrastructure',priority:1,
  action:'reconcile_owned_aliev_session_ingest_freshness_and_report_consumption',
  authority:'systemia_operator_review_required',execution_authorized:false,
  source_ingest_authorized:false,report_release_authorized:false};
 const evaluate=(sources={},over={})=>planKaidanceNextAction({now,
  companyReport:{...companyReport,aliev_session_continuity:session},
  companyQueue:{...companyQueue,candidates:[...companyQueue.candidates,{...task,...over}]},sources});
 const standing=evaluate();
 assert.equal(standing.report.current_next_action.work_key,task.work_key);
 assert.equal(standing.report.current_next_action.priority,3.5);
 assert.equal(standing.report.current_next_action.dispatch_authorized,false);
 assert.equal(standing.snapshot.counts.admitted,0);
 const contribution=evaluate({contribution:fresh(contributionFixture())});
 assert.equal(contribution.report.current_next_action.work_key,'contribution:github:example/project#1');
 assert.ok(contribution.report.candidates.some(x=>x.work_key===task.work_key));
 assert.equal(evaluate({checkout:fresh(checkout),checkoutActions:fresh(checkoutActions)}).report.current_next_action.work_key,'checkout:verified-candidates');
 assert.ok(!evaluate({}, {source_ingest_authorized:true}).report.candidates.some(x=>x.work_key===task.work_key));
});
