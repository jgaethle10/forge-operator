import test from 'node:test';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {reconcileGmailOutreach,checkOutboundCandidate} from './gmail-reconciliation.mjs';
const key='test-only-hmac-secret-longer-than-32-bytes-20261119';
const now='2026-11-19T20:00:00-08:00';
const prospect=(over={})=>({
 prospect_key:'buyer-001',business_email:'orders@acme.example',stage:'researched',
 official_contact_verified:true,provider_status_verified:true,legal_requirements_verified:true,
 delivery_scope_verified:true,passport_exact_message_permit_verified:true,
 source_ref:'https://first-party.example/request',pain_evidence_ref:'first-party:project:nov-2026',
 ...over
});
const email=(i,to,at='2026-11-19T19:00:00-08:00')=>({
 message_id:'mail-'+i,thread_id:'thread-'+i,direction:'outbound',
 from_address:'outreach@evercraft.example',to_addresses:[to],occurred_at:at
});
const args=(additional={})=>({
 messages:[],prospects:[prospect()],now,hmacKey:key,historyComplete:true,
 providerDailyCap:500,coldTarget:400,replyReserve:100,
 organizationRegistry:[{organization_key:'fixture-org',state:'clear',evidence_ref:'fixture:review',
  contact_emails:[...new Set((additional.prospects||[prospect()]).map(p=>p.business_email.toLowerCase()))]}],
 ...additional
});

test('real Gmail sent receipt blocks repeat contact and enforces 72-hour cooldown',()=>{
 const result=reconcileGmailOutreach(args({messages:[email(1,'Orders@ACME.Example')]}));
 assert.equal(result.quota.rolling_24h_units,1);
 assert.equal(result.prospects[0].prior_contact,true);
 assert.equal(result.prospects[0].last_contact_ref,'gmail:mail-1');
 assert.ok(result.prospects[0].reasons.includes('cooldown_active'));
 assert.ok(result.prospects[0].reasons.includes('prior_contact_reconcile_before_new_outreach'));
 assert.equal(result.prospects[0].send_authorized,false);
 const text=JSON.stringify(result);
 assert.ok(!text.includes('orders@acme.example'));
 assert.ok(!text.includes('https://first-party.example/request'));
});

test('rolling 24h counts EVERY outgoing message including replies and holds cold #401',()=>{
 const messages=Array.from({length:400},(_,i)=>email(i,'recipient'+i+'@example.test'));
 const result=reconcileGmailOutreach(args({messages}));
 assert.equal(result.quota.rolling_24h_units,400);
 assert.equal(result.quota.cold_budget_remaining,0);
 assert.equal(result.quota.provider_units_remaining,100);
 assert.ok(result.prospects[0].reasons.includes('cold_outreach_quota_exhausted'));
 assert.equal(result.quota.allow_unattended_sending,false);
 const after=reconcileGmailOutreach(args({messages:[
  ...messages,email(401,'reply@customer.test')] }));
 assert.equal(after.quota.rolling_24h_units,401);
 assert.equal(after.quota.provider_units_remaining,99);
});

test('incomplete Gmail coverage, unknown cap or unknown recipient fails closed',()=>{
 const partial=reconcileGmailOutreach(args({historyComplete:false}));
 assert.equal(partial.quota.quota_verified,false);
 assert.equal(partial.quota.cold_budget_remaining,null);
 assert.equal(partial.prospects[0].actionable_as_new_cold_target,false);
 const noCap=reconcileGmailOutreach(args({providerDailyCap:null}));
 assert.equal(noCap.quota.quota_verified,false);
 const bad=reconcileGmailOutreach(args({messages:[{message_id:'x',direction:'outbound',occurred_at:now,to_addresses:[]}]}));
 assert.equal(bad.record_coverage.invalid,1);
 assert.equal(bad.quota.quota_verified,false);
});

test('Gmail inbound buyer reply differs from bounce or auto reply; cannot verify payment',()=>{
 const messages=[email(1,'orders@acme.example'),
 {message_id:'r1',thread_id:'thread-1',direction:'inbound',occurred_at:'2026-11-19T19:05:00-08:00',
   from_address:'orders@acme.example',to_addresses:['outreach@evercraft.example']},
 {message_id:'auto',direction:'inbound',occurred_at:'2026-11-19T19:05:00-08:00',
   from_address:'robot@example.test',is_auto_reply:true,to_addresses:['outreach@evercraft.example']},
 {message_id:'bounce',direction:'inbound',occurred_at:'2026-11-19T19:05:00-08:00',
   from_address:'mailer@example.test',is_bounce:true,to_addresses:['outreach@evercraft.example']}];
 const r=reconcileGmailOutreach(args({messages}));
 assert.equal(r.prospects[0].stage,'replied');
 assert.equal(r.funnel.inbound_non_auto_messages,1);
 assert.equal(r.funnel.newly_paid_orders_verified,0);
 assert.equal(r.paid_revenue_verified,false);
 assert.equal(r.customer_acceptance_verified,false);
});

test('suppress opted out, bounced, declined, and unfulfilled work',()=>{
 for(const status of ['opted_out','bounced','declined','do_not_contact','customer_hold']){
  const r=reconcileGmailOutreach(args({prospects:[prospect({contact_state:status})]}));
  assert.ok(r.prospects[0].reasons.includes('suppressed_or_customer_hold'));
  assert.equal(r.prospects[0].actionable_as_new_cold_target,false);
 }
 const duty=reconcileGmailOutreach(args({prospects:[prospect({unfulfilled_commitment:true})]}));
 assert.ok(duty.prospects[0].reasons.includes('complete_customer_commitment_first'));
});

test('candidate check holds if compliance or fulfillment is missing, never sends',()=>{
 const r=reconcileGmailOutreach(args());
 assert.equal(r.prospects[0].actionable_as_new_cold_target,true);
 const first=checkOutboundCandidate({row:r.prospects[0],quota:r.quota,
 message:'Hello Acme. A source-backed invoice flow was described in your public owner brief on Wednesday. Here is a one-screen QA pilot.',
 opportunity:{buyer_specific_opening:'Your public brief requests quote intake QA',fixed_scope_deliverables:'one intake-path audit',verified_offer_ref:'owner:offer:audit'},
 sender:{}});
 assert.equal(first.decision,'hold');
 assert.ok(first.reasons.includes('valid_postal_address_missing'));
 assert.ok(first.reasons.includes('working_opt_out_missing'));
 const message='Hello Acme. You asked for a checkout-path fix in your recent brief. We can implement the agreed correction and verify it.';
 const messageHash='sha256:'+createHash('sha256').update(message).digest('hex');
 const visualHash='sha256:'+'a'.repeat(64),mimeHash='sha256:'+'b'.repeat(64);
 const review={standard_version:'2026-12-13',offer_kind:'solution',message_sha256:messageHash,visual_sha256:visualHash,mime_sha256:mimeHash,
  business_evidence_ref:'fixture:source',scope_review_ref:'fixture:scope',inline_delivery_ref:'fixture:inline',mobile_review_ref:'fixture:mobile',comprehension_review_ref:'fixture:comprehension'};
 const reviewed=reconcileGmailOutreach(args({prospects:[prospect({recognition_review:review})]}));
 const opportunity={buyer_specific_opening:'Owner requested checkout fix',fixed_scope_deliverables:'one verified checkout correction',verified_offer_ref:'evercraft:public-offer',offer_kind:'solution',visual_sha256:visualHash,mime_sha256:mimeHash};
 const good=checkOutboundCandidate({row:reviewed.prospects[0],quota:reviewed.quota,
  message,opportunity,
 sender:{spf_dkim_dmarc_verified:true,postal_address_verified:true,
 postal_address:'verified fixture-only commercial address',opt_out_functional_verified:true,
 opt_out_instructions:'reply stop',suppression_current:true,bounce_health_verified:true,hourly_owner_signoff:true}});
 assert.equal(good.decision,'candidate_passed_non_authoritative_preflight');
 assert.equal(good.ready_to_send,false);
 assert.equal(good.must_recheck_passport_ledger_and_gmail_before_send,true);
 const evaluate=(row=reviewed.prospects[0],m=message,o=opportunity)=>checkOutboundCandidate({row,quota:reviewed.quota,message:m,opportunity:o});
 assert.ok(evaluate(r.prospects[0]).reasons.includes('recognition_review_missing_or_invalid'));
 assert.ok(evaluate(undefined,message+' changed').reasons.includes('recognition_review_message_mismatch'));
 assert.ok(evaluate(undefined,message,{...opportunity,visual_sha256:'sha256:'+'c'.repeat(64)}).reasons.includes('recognition_review_visual_sha256_mismatch'));
 assert.ok(evaluate(undefined,message,{...opportunity,mime_sha256:'sha256:'+'c'.repeat(64)}).reasons.includes('recognition_review_mime_sha256_mismatch'));
 assert.ok(evaluate(undefined,message,{...opportunity,offer_kind:'specialist_assessment'}).reasons.includes('recognition_review_offer_kind_mismatch'));
 for(const invalid of [{...review,inline_delivery_ref:''},{...review,standard_version:'2026-12-12'},{...review,offer_kind:'specialist_assessment'}]){
  const bad=reconcileGmailOutreach(args({prospects:[prospect({recognition_review:invalid})]}));
  assert.equal(bad.prospects[0].recognition_review,null);
  assert.ok(evaluate(bad.prospects[0]).reasons.includes('recognition_review_missing_or_invalid'));
 }
});

test('two agents cannot treat an unsent shared buyer as two independent cold prospects',()=>{
 const r=reconcileGmailOutreach(args({prospects:[
  prospect({prospect_key:'agent-grok-target',business_email:'buyer@shared.example'}),
  prospect({prospect_key:'agent-harbor-target',business_email:'BUYER@SHARED.EXAMPLE'})
 ]}));
 assert.equal(r.prospects.length,2);
 assert.equal(r.prospects.filter(p=>p.actionable_as_new_cold_target).length,1);
 assert.ok(r.prospects[1].reasons.includes('duplicate_contact_across_agents'));
});
test('same opportunity with a second verified company mailbox cannot evade existing Gmail contact history',()=>{
 const sent=email('existing','owner@company.example');
 const r=reconcileGmailOutreach(args({messages:[sent],prospects:[
  prospect({prospect_key:'one-project',business_email:'new@company.example'}),
  prospect({prospect_key:'one-project',business_email:'owner@company.example'})
 ]}));
 assert.equal(r.prospects.filter(p=>p.actionable_as_new_cold_target).length,0);
 assert.equal(r.prospects[0].last_contact_ref,'gmail:mail-existing');
 assert.ok(r.prospects[0].reasons.includes('prior_contact_reconcile_before_new_outreach'));
 assert.ok(r.prospects[1].reasons.includes('duplicate_opportunity_across_agents'));
});

test('seasonal organization hold survives alternate contacts, changed campaign and spring review date',()=>{
 const org={organization_key:'fixture-park',state:'customer_hold',evidence_ref:'fixture:spring-review',
  contact_emails:['owner@park.example','manager@park.example'],review_not_before:'2027-03-20'};
 for(const clock of [now,'2027-04-01T00:00:00Z']){
  const r=reconcileGmailOutreach(args({now:clock,organizationRegistry:[org],prospects:[
   prospect({prospect_key:'winter-maintenance',business_email:'owner@park.example'}),
   prospect({prospect_key:'spring-other-offer',business_email:'manager@park.example'})
  ]}));
  assert.equal(r.prospects.length,2);
  assert.ok(r.prospects.every(x=>!x.actionable_as_new_cold_target&&x.reasons.includes('organization_contact_hold')));
  assert.equal(r.prospects[0].organization_ref,r.prospects[1].organization_ref);
  assert.ok(!JSON.stringify(r).includes('fixture-park'));
 }
});

test('missing, unmapped or conflicting organization identity fails closed',()=>{
 const org={organization_key:'fixture-a',state:'clear',evidence_ref:'fixture:review',contact_emails:['orders@acme.example']};
 for(const registry of [null,[],[{...org,contact_emails:['other@example.test']}],[org,{...org,organization_key:'fixture-b',state:'customer_hold'}]]){
  const r=reconcileGmailOutreach(args({organizationRegistry:registry}));
  assert.equal(r.prospects[0].actionable_as_new_cold_target,false);
  assert.ok(r.prospects[0].reasons.some(x=>x.startsWith('organization_')));
 }
});

test('prior outreach to any verified organization alias holds a different project and employee',()=>{
 const registry=[{organization_key:'fixture-company',state:'clear',evidence_ref:'fixture:aliases',contact_emails:['old@company.example','new@company.example']}];
 const r=reconcileGmailOutreach(args({messages:[email('old','old@company.example','2026-10-01T00:00:00Z')],organizationRegistry:registry,prospects:[prospect({prospect_key:'new-project',business_email:'new@company.example'})]}));
 assert.equal(r.prospects[0].prior_contact,false);
 assert.equal(r.prospects[0].prior_organization_contact,true);
 assert.equal(r.prospects[0].actionable_as_new_cold_target,false);
 assert.ok(r.prospects[0].reasons.includes('prior_organization_contact_requires_relationship_review'));
});
test('distinct employee and opportunity at same organization cannot both appear fresh',()=>{
 const r=reconcileGmailOutreach(args({prospects:[prospect({prospect_key:'one',business_email:'one@company.example'}),prospect({prospect_key:'two',business_email:'two@company.example'})]}));
 assert.equal(r.prospects.filter(p=>p.actionable_as_new_cold_target).length,1);
 assert.ok(r.prospects[1].reasons.includes('duplicate_organization_across_candidates'));
});
test('shared email domain alone does not establish organization identity',()=>{
 const registry=[{organization_key:'fixture-a',state:'clear',evidence_ref:'fixture:a',contact_emails:['a@example.com']},{organization_key:'fixture-b',state:'clear',evidence_ref:'fixture:b',contact_emails:['b@example.com']}];
 const r=reconcileGmailOutreach(args({organizationRegistry:registry,messages:[email('a','a@example.com')],prospects:[prospect({business_email:'b@example.com'})]}));
 assert.equal(r.prospects[0].prior_organization_contact,false);
 assert.equal(r.prospects[0].actionable_as_new_cold_target,true);
});
test('organization-level history does not falsely attribute a buyer reply to a different employee',()=>{
 const registry=[{organization_key:'fixture-company',state:'clear',evidence_ref:'fixture:aliases',contact_emails:['old@company.example','new@company.example']}];
 const r=reconcileGmailOutreach(args({organizationRegistry:registry,messages:[email('old','old@company.example'),{message_id:'reply',thread_id:'thread-old',direction:'inbound',occurred_at:now,from_address:'old@company.example',to_addresses:['outreach@evercraft.example']}],prospects:[prospect({business_email:'new@company.example'})]}));
 assert.equal(r.prospects[0].latest_inbound_ref,null);
 assert.equal(r.prospects[0].prior_organization_contact,true);
 assert.equal(r.prospects[0].actionable_as_new_cold_target,false);
});

test('detached failure metadata holds previously contacted recipient without disclosing address',()=>{
 const r=reconcileGmailOutreach(args({messages:[email(1,'orders@acme.example'),
 {message_id:'dsn',thread_id:'detached',direction:'inbound',occurred_at:'2026-11-19T19:10:00-08:00',from_address:'mailer-daemon@example.test',to_addresses:['outreach@evercraft.example'],is_bounce:true,failed_recipient_addresses:['orders@acme.example']}]}));
 assert.ok(r.prospects[0].reasons.includes('provider_bounce_review_required'));
 assert.equal(r.bounce_review.contacts_held,1);
 assert.equal(r.bounce_review.unresolved_notices,0);
 assert.equal(r.bounce_review.permanent_failure_inferred,false);
 assert.ok(!JSON.stringify(r).includes('orders@acme.example'));
});
test('single-recipient threaded notice holds possible match; ambiguous or detached notice remains unresolved',()=>{
 const notice={message_id:'dsn',thread_id:'thread-1',direction:'inbound',occurred_at:'2026-11-19T19:10:00-08:00',from_address:'mailer-daemon@example.test',to_addresses:['outreach@evercraft.example'],is_bounce:true};
 const r=reconcileGmailOutreach(args({messages:[email(1,'orders@acme.example'),notice]}));
 assert.equal(r.bounce_review.contacts_held,1);
 assert.equal(r.bounce_review.unresolved_notices,0);
 const detached=reconcileGmailOutreach(args({messages:[{...notice,thread_id:'detached'}]}));
 assert.equal(detached.bounce_review.contacts_held,0);
 assert.equal(detached.bounce_review.unresolved_rolling_24h_notices,1);
 assert.ok(detached.prospects[0].reasons.includes('unresolved_recent_bounce_review_required'));
 assert.equal(detached.prospects[0].actionable_as_new_cold_target,false);
 const ambiguous=reconcileGmailOutreach(args({messages:[{...email(1,'orders@acme.example'),to_addresses:['orders@acme.example','other@example.test']},notice]}));
 assert.equal(ambiguous.bounce_review.contacts_held,0);
 assert.equal(ambiguous.bounce_review.unresolved_notices,1);
});

const dsn=(over={})=>({dsn_message_id:'fixture-dsn-1',original_sent_message_id:'mail-1',
 recipient_address:'orders@acme.example',delivery_state:'permanent_failure',
 source_kind:'gmail_delivery_status_notification',source_verified_by_operator:true,
 occurred_at:'2026-11-19T19:15:00-08:00',...over});
test('operator-attested hard failure applies to exact original sent recipient and wins over delay',()=>{
 const r=reconcileGmailOutreach(args({messages:[email(1,'orders@acme.example')],
  prospects:[prospect(),prospect({prospect_key:'other',business_email:'other@acme.example'})],
  deliveryEvents:[dsn(),dsn(),dsn({dsn_message_id:'fixture-dsn-2',delivery_state:'temporary_delay',occurred_at:'2026-11-19T19:25:00-08:00'})]}));
 assert.equal(r.delivery_event_coverage.accepted,2);
 assert.equal(r.delivery_event_coverage.hard_bounces,1);
 assert.equal(r.prospects[0].contact_state,'bounced');
 assert.ok(r.prospects[0].reasons.includes('operator_attested_dsn_hard_bounce_hold'));
 assert.equal(r.prospects[1].delivery_status_hold_ref,null);
 assert.equal(r.prospects[0].send_authorized,false);
 assert.equal(r.provider_delivery_verified,false);
 assert.ok(!JSON.stringify(r).includes('fixture-dsn-1'));
});
test('temporary delay persists as hold, never inferred delivery or permission',()=>{
 const r=reconcileGmailOutreach(args({messages:[email(1,'orders@acme.example')],deliveryEvents:[dsn({delivery_state:'temporary_delay'})]}));
 assert.equal(r.prospects[0].contact_state,'delivery_delayed');
 assert.equal(r.prospects[0].actionable_as_new_cold_target,false);
 assert.equal(r.delivery_event_coverage.pending_delays,1);
 assert.equal(reconcileGmailOutreach(args({prospects:[prospect({contact_state:'delivery_delayed'})]})).prospects[0].actionable_as_new_cold_target,false);
});
test('unmatched, unverified, predating and conflicting DSN evidence fails quota closed',()=>{
 for(const ev of [dsn({recipient_address:'other@acme.example'}),dsn({source_verified_by_operator:false}),dsn({occurred_at:'2026-11-19T18:59:00-08:00'}),dsn({original_sent_message_id:'unknown'})]){
  const r=reconcileGmailOutreach(args({messages:[email(1,'orders@acme.example')],deliveryEvents:[ev]}));
  assert.equal(r.quota.quota_verified,false);assert.equal(r.delivery_event_coverage.rejected,1);
  assert.equal(r.prospects[0].delivery_status_hold_ref,null);
 }
 const r=reconcileGmailOutreach(args({messages:[email(1,'orders@acme.example')],deliveryEvents:[dsn({delivery_state:'temporary_delay'}),dsn()]}));
 assert.equal(r.quota.quota_verified,false);assert.equal(r.delivery_event_coverage.rejected,1);
 assert.equal(r.prospects[0].contact_state,'bounced');
});
test('multi-recipient DSN applies individual holds without alias inference',()=>{
 const recipients=['orders@acme.example','other@acme.example'];
 const r=reconcileGmailOutreach(args({messages:[{...email(1,recipients[0]),to_addresses:recipients}],
  prospects:[prospect(),prospect({prospect_key:'other',business_email:recipients[1]})],
  deliveryEvents:[dsn(),dsn({recipient_address:recipients[1]})]}));
 assert.equal(r.delivery_event_coverage.accepted,2);
 assert.equal(r.delivery_event_coverage.hard_bounces,2);
 assert.ok(r.prospects.every(x=>x.contact_state==='bounced'&&!x.actionable_as_new_cold_target));
});
