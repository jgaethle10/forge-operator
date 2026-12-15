import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHmac,createHash} from 'node:crypto';
import {EvercraftPassport} from '../passport/passport.mjs';
import {EvercraftInteractionLedger} from '../interaction-ledger/ledger.mjs';
import {reconcileGmailOutreach} from './gmail-reconciliation.mjs';
import {reserveColdOutreach,inspectReservations,reviewSuspendedReservations} from './atomic-send-reservations.mjs';

const NOW='2026-11-19T21:12:00-08:00';
const hmacKey='fixture-hmac-key-20261119-more-than-thirty-two-bytes';
const verifyKey=Buffer.from('fixture-coverage-key-20261119-more-than-thirty-two-bytes');
const sender={
 spf_dkim_dmarc_verified:true,postal_address_verified:true,postal_address:'PO Box 123, Yakima, WA 98901',
 opt_out_functional_verified:true,opt_out_instructions:'Reply REMOVE to stop outreach',
 suppression_current:true,bounce_health_verified:true,hourly_owner_signoff:true
};
const messageBody='Hello, we saw your organization specifically request a six-page website QA check. Our offer is a fixed-scope review against six supplied design storyboards, mobile layouts, forms and links. We will send a documented issue list and retest only if agreed.\n\n'+sender.postal_address+'\n'+sender.opt_out_instructions;
const visualHash='sha256:'+'a'.repeat(64),mimeHash='sha256:'+'b'.repeat(64);
const recognitionReview={standard_version:'2026-12-13',offer_kind:'specialist_assessment',
 message_sha256:'sha256:'+createHash('sha256').update('Re: Website QA proposal\n\n'+messageBody).digest('hex'),
 mime_sha256:mimeHash,visual_sha256:visualHash,business_evidence_ref:'fixture:request',
 scope_review_ref:'fixture:scope',inline_delivery_ref:'fixture:inline',mobile_review_ref:'fixture:mobile',
 comprehension_review_ref:'fixture:comprehension',assessment_justification_ref:'fixture:explicit-paid-QA-request'};
const opportunity={buyer_specific_opening:'You posted a six-page website acceptance-QA request.',
 fixed_scope_deliverables:'Six page QA and one documented report',verified_offer_ref:'evercraft:qa:pilot',
 offer_kind:'specialist_assessment',mime_sha256:mimeHash,visual_sha256:visualHash};

function setup(now=NOW){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-reserve-'));
 const stateDir=path.join(dir,'reservation');fs.mkdirSync(stateDir,{mode:0o700});
 const passDir=path.join(dir,'passport');
 const passport=new EvercraftPassport({stateDir:passDir});
 const ledger=new EvercraftInteractionLedger({stateDir:path.join(dir,'ledger'),passportStateDir:passDir});
 fs.mkdirSync(ledger.stateDir,{recursive:true,mode:0o700});
 const organizationRegistry=[{
  organization_key:'fixture-org',state:'clear',contact_emails:['buyer@firm.example'],
  contact_subject_refs:['contact:fixture-buyer'],evidence_ref:'fixture:review',
  contact_bindings:[{email:'buyer@firm.example',subject_ref:'contact:fixture-buyer'}]}];
 fs.writeFileSync(ledger.organizationRegistryFile,JSON.stringify({organizations:organizationRegistry}),{mode:0o600});
 const secretFile=path.join(dir,'signer.key');fs.writeFileSync(secretFile,verifyKey,{mode:0o600});
 const report=reconcileGmailOutreach({
  messages:[],prospects:[{
   prospect_key:'buyer-001',business_email:'buyer@firm.example',
   source_ref:'public:buyer-request',pain_evidence_ref:'public:website-qa',recognition_review:recognitionReview,
   official_contact_verified:true,provider_status_verified:true,
   legal_requirements_verified:true,delivery_scope_verified:true,
   passport_exact_message_permit_verified:true}],
  organizationRegistry,
  now,hmacKey,historyComplete:true,providerDailyCap:500,
  coldTarget:400,replyReserve:100,
 });
 const actorRef='agent:systemia-grok';
 const subjectRef='contact:fixture-buyer';
 passport.issueGrant({
  idempotency_key:'grant:email',grant_id:'grant_contact_email',
  subject_ref:actorRef,issuer_ref:'evercraft:identity-authority',product:'evercraft-relationship',
  scopes:['contact.email'],resource_refs:[subjectRef],
  starts_at:new Date(Date.parse(now)-86400000).toISOString(),ends_at:new Date(Date.parse(now)+86400000).toISOString(),
  authority_state:'verified_identity_authority',
  authority_receipt_ref:'fixture:verified-operator'
 });
 const sign=r=>({hmac_sha256:createHmac('sha256',verifyKey).update(JSON.stringify(r)).digest('hex')});
 const kwargs={
  stateDir,ledger,report,reportProof:sign(report),coverageSecretFile:secretFile,
  prospect:report.prospects[0],opportunityRef:report.prospects[0].prospect_ref,
  subjectRef,actorRef,subject:'Re: Website QA proposal',body:messageBody,sender,opportunity,now
 };
 return {dir,stateDir,ledger,passport,secretFile,report,sign,kwargs};
}
function dispose(c){fs.rmSync(c.dir,{recursive:true,force:true});}

test('exact message receives Passport single-use permit and shared reservation, but no email is sent',()=>{
 const c=setup();
 try{
  const r=reserveColdOutreach(c.kwargs);
  assert.equal(r.state,'reserved_not_sent');
  assert.equal(r.send_performed,false);
  assert.match(r.reservation_id,/^outreach_/);
  assert.equal(inspectReservations({stateDir:c.stateDir}).pending,1);
  const raw=fs.readFileSync(path.join(c.stateDir,'reservation-events.jsonl'),'utf8');
  assert.ok(!raw.includes('buyer@firm.example'));
  assert.ok(!raw.includes('Hello, we saw'));
  assert.equal(fs.statSync(path.join(c.stateDir,'reservation-events.jsonl')).mode&0o077,0);
  assert.equal(c.passport.getActionPermitState(r.permit_id,{at:NOW}).active,true);
 }finally{dispose(c);}
});

test('two agents with different Passport subjects cannot reserve same buyer or opportunity',()=>{
 const c=setup();
 try{
  const first=reserveColdOutreach(c.kwargs);
  assert.equal(first.state,'reserved_not_sent');
  const second=reserveColdOutreach(c.kwargs);
  assert.equal(second.state,'held');
  assert.deepEqual(second.reasons,['contact_or_opportunity_already_reserved']);
  assert.equal(inspectReservations({stateDir:c.stateDir}).count,1);
 }finally{dispose(c);}
});

test('no verified Passport grant or buyer opt-out blocks the reservation',()=>{
 const c=setup();
 try{
  const hold=reserveColdOutreach({...c.kwargs,subjectRef:'contact:not-granted'});
  assert.equal(hold.state,'held');
  assert.ok(hold.reasons.includes('signed_ledger_subject_binding_missing_or_mismatch'));
  const unauthorized=reserveColdOutreach({...c.kwargs,actorRef:'agent:ungranted'});
  assert.equal(unauthorized.state,'held');
  assert.ok(unauthorized.reasons.includes('passport_contact_scope_missing'));
  assert.equal(inspectReservations({stateDir:c.stateDir}).count,0);
  c.ledger.recordEvent({idempotency_key:'opt-out',subject_ref:c.kwargs.subjectRef,
   channel:'email',direction:'inbound',event_type:'opt_out',
   occurred_at:'2026-11-19T19:00:00-08:00',evidence_ref:'gmail:optout:fixture'});
  const blocked=reserveColdOutreach(c.kwargs);
  assert.equal(blocked.state,'held');
  assert.ok(blocked.reasons.includes('channel_opted_out'));
 }finally{dispose(c);}
});

test('false Gmail snapshot, stale signature, and altered report fail closed',()=>{
 const c=setup();
 try{
  assert.throws(()=>reserveColdOutreach({...c.kwargs,reportProof:{hmac_sha256:'0'.repeat(64)}}),/gmail_coverage_signature_invalid/);
  const stale={...c.report,generated_at:'2026-11-19T19:00:00-08:00'};
  assert.throws(()=>reserveColdOutreach({...c.kwargs,report:stale,reportProof:c.sign(stale)}),/snapshot_outside_reservation_window|gmail_coverage_snapshot_stale/);
  const missing={...c.report,record_coverage:{...c.report.record_coverage,complete:false}};
  assert.throws(()=>reserveColdOutreach({...c.kwargs,report:missing,reportProof:c.sign(missing)}),/gmail_coverage_unverified/);
  assert.equal(inspectReservations({stateDir:c.stateDir}).count,0);
 }finally{dispose(c);}
});

test('new cold sends cannot consume 100 reserved customer reply slots',()=>{
 const c=setup();
 try{
  const near={...c.report,quota:{...c.report.quota,rolling_24h_units:400,cold_budget_remaining:0,provider_units_remaining:100}};
  const r=reserveColdOutreach({...c.kwargs,report:near,reportProof:c.sign(near)});
  assert.equal(r.state,'held');
  assert.ok(r.reasons.includes('cold_outreach_budget_exhausted'));
  assert.equal(inspectReservations({stateDir:c.stateDir}).count,0);
 }finally{dispose(c);}
});

test('a second mission cannot evade exact scoped buyer identity with another agent',()=>{
 const c=setup();
 try{
  assert.equal(reserveColdOutreach(c.kwargs).state,'reserved_not_sent');
  const other={...c.kwargs,opportunityRef:'hmac256:'+'a'.repeat(64)};
  const r=reserveColdOutreach(other);
  assert.equal(r.state,'held');
  assert.deepEqual(r.reasons,['signed_contact_or_opportunity_unresolved']);
 }finally{dispose(c);}
});

test('missing legal footer, disabled opt-out and stale lock hold without new permit',()=>{
 const c=setup();
 try{
  assert.throws(()=>reserveColdOutreach({...c.kwargs,body:messageBody.replace(sender.opt_out_instructions,'')}),/legal_footer_missing/);
  const hold=reserveColdOutreach({...c.kwargs,sender:{...sender,opt_out_functional_verified:false}});
  assert.equal(hold.state,'held');
  assert.ok(hold.reasons.includes('working_opt_out_missing'));
  fs.mkdirSync(path.join(c.stateDir,'.reservation-lock'));
  const locked=reserveColdOutreach(c.kwargs);
  assert.deepEqual(locked.reasons,['reservation_lock_busy_or_stale']);
  assert.equal(inspectReservations({stateDir:c.stateDir}).count,0);
 }finally{dispose(c);}
});

test('email addresses cannot be persisted as Passport contact references',()=>{
 const c=setup();
 try{
  assert.throws(()=>reserveColdOutreach({...c.kwargs,subjectRef:'buyer@firm.example'}),/opaque_contact_resource_required/);
  assert.throws(()=>reserveColdOutreach({...c.kwargs,actorRef:'ops@evercraft.example'}),/opaque_contact_resource_required/);
  assert.equal(inspectReservations({stateDir:c.stateDir}).count,0);
 }finally{dispose(c);}
});


test('corrupt persisted reservation cannot change shared quota or impersonate a provider confirmation',()=>{
 const c=setup();
 try{
  const first=reserveColdOutreach(c.kwargs);
  assert.equal(first.state,'reserved_not_sent');
  const file=path.join(c.stateDir,'reservation-events.jsonl');
  const valid=JSON.parse(fs.readFileSync(file,'utf8').trim());
  for(const [label,mutation] of [
   ['negative capacity debit',{units:-999}],
   ['fractional capacity debit',{units:0.001}],
   ['missing capacity debit',{units:null}],
   ['invalid reservation clock',{reserved_at:'not-a-timestamp'}],
   ['fabricated provider success',{provider_confirmed:true}],
   ['fabricated send event',{send_performed:true,state:'sent'}],
   ['swapped contact reference',{contact_ref:'not-a-hmac'}],
   ['altered message fingerprint',{message_fingerprint:'sha256:unverified'}],
   ['missing passport permit',{passport_permit_id:null}],
  ]){
   fs.writeFileSync(file,JSON.stringify({...valid,...mutation})+'\n',{mode:0o600});
   assert.throws(()=>inspectReservations({stateDir:c.stateDir}),
    /corrupt_outreach_reservation_record/,label+' audit must hold');
   assert.throws(()=>reserveColdOutreach(c.kwargs),
    /corrupt_outreach_reservation_record/,label+' send reservation must hold');
  }
  fs.writeFileSync(file,JSON.stringify(valid)+'\n',{mode:0o600});
  assert.equal(inspectReservations({stateDir:c.stateDir}).count,1);
  const repeat=reserveColdOutreach(c.kwargs);
  assert.equal(repeat.state,'held');
  assert.deepEqual(repeat.reasons,['contact_or_opportunity_already_reserved']);
 }finally{dispose(c);}
});

test('a caller cannot override a signed customer hold with a contact-ready row',()=>{
 const c=setup();
 try{
  const signed={...c.report,prospects:[{...c.report.prospects[0],
   contact_state:'customer_hold',actionable_as_new_cold_target:false,
   reasons:['suppressed_or_customer_hold']}]};
  const r=reserveColdOutreach({...c.kwargs,report:signed,reportProof:c.sign(signed)});
  assert.equal(r.state,'held');
  assert.deepEqual(r.reasons,['signed_contact_preference_or_readiness_hold']);
  assert.equal(inspectReservations({stateDir:c.stateDir}).count,0);
 }finally{dispose(c);}
});

test('a signed report must cover exactly one matching contact and opportunity',()=>{
 const c=setup();
 try{
  for(const prospects of [[],[c.report.prospects[0],{...c.report.prospects[0],
    contact_ref:'hmac256:'+'c'.repeat(64),contact_state:'customer_hold'}]]){
   const signed={...c.report,prospects};
   const r=reserveColdOutreach({...c.kwargs,report:signed,reportProof:c.sign(signed)});
   assert.equal(r.state,'held');
   assert.deepEqual(r.reasons,['signed_contact_or_opportunity_unresolved']);
   assert.equal(inspectReservations({stateDir:c.stateDir}).count,0);
  }
 }finally{dispose(c);}
});

test('inconsistent signed readiness cannot release explicit suppression',()=>{
 const c=setup();
 try{
  for(const contact_state of ['customer_hold','opted_out','do_not_contact','declined','blocked','bounced']){
   const signed={...c.report,prospects:[{...c.report.prospects[0],contact_state}]};
   const r=reserveColdOutreach({...c.kwargs,report:signed,reportProof:c.sign(signed)});
   assert.equal(r.state,'held');
   assert.deepEqual(r.reasons,['signed_contact_preference_or_readiness_hold']);
  }
  assert.equal(inspectReservations({stateDir:c.stateDir}).count,0);
 }finally{dispose(c);}
});

test('signed organization hold and missing registry deny even a contact-ready row',()=>{
 const c=setup();
 try{
  for(const signed of [
   {...c.report,organization_registry_valid:false},
   {...c.report,prospects:[{...c.report.prospects[0],organization_contact_state:'customer_hold'}]},
   {...c.report,prospects:[{...c.report.prospects[0],organization_ref:null}]}
  ]){
   const r=reserveColdOutreach({...c.kwargs,report:signed,reportProof:c.sign(signed)});
   assert.equal(r.state,'held');
   assert.deepEqual(r.reasons,['signed_organization_identity_or_hold']);
  }
  assert.equal(inspectReservations({stateDir:c.stateDir}).count,0);
 }finally{dispose(c);}
});

test('signed mailbox cannot be substituted with a different Passport contact or legacy binding',()=>{
 const c=setup();
 try{
  const row=c.report.prospects[0];
  for(const ledger_subject_fingerprint of [null,undefined,'sha256:'+'0'.repeat(64)]){
   const report={...c.report,prospects:[{...row,ledger_subject_fingerprint}]};
   const r=reserveColdOutreach({...c.kwargs,report,reportProof:c.sign(report)});
   assert.equal(r.state,'held');
   assert.deepEqual(r.reasons,['signed_ledger_subject_binding_missing_or_mismatch']);
  }
  assert.equal(inspectReservations({stateDir:c.stateDir}).count,0);
 }finally{dispose(c);}
});

test('fresh signed clear report cannot reserve after private registry revision changes',()=>{
 const c=setup();
 try{
  const file=c.ledger.organizationRegistryFile;
  const original=fs.readFileSync(file,'utf8');
  const registry=JSON.parse(original);
  for(const state of ['clear','customer_hold']){
   registry.organizations[0].state=state;
   registry.organizations[0].evidence_ref='fixture:new-review';
   fs.writeFileSync(file,JSON.stringify(registry),{mode:0o600});
   const r=reserveColdOutreach(c.kwargs);
   assert.equal(r.state,'held');
   assert.deepEqual(r.reasons,['organization_registry_revision_unverified']);
  }
  fs.unlinkSync(file);
  assert.equal(reserveColdOutreach(c.kwargs).state,'held');
  assert.equal(inspectReservations({stateDir:c.stateDir}).count,0);
 }finally{dispose(c);}
});

test('suspension review never interprets absent journal or busy lock as zero queue',()=>{
 const c=setup();
 try{
  const review=()=>reviewSuspendedReservations({stateDir:c.stateDir,ledger:c.ledger});
  assert.equal(review().state,'coverage_unknown');
  assert.equal(review().cancellation_candidates,null);
  fs.mkdirSync(path.join(c.stateDir,'.reservation-lock'));
  assert.equal(review().reason,'reservation_lock_busy_or_stale');
  assert.equal(review().dispatch_authorized,false);
  assert.equal(review().provider_queue_coverage,false);
 }finally{dispose(c);}
});

test('all known reservations remain held, including otherwise current authority; registry changes surface without mutation',()=>{
 const c=setup(new Date().toISOString());
 try{
  const reserved=reserveColdOutreach(c.kwargs);
  assert.equal(reserved.state,'reserved_not_sent');
  const journal=path.join(c.stateDir,'reservation-events.jsonl');
  const before=fs.readFileSync(journal,'utf8');
  const review=()=>reviewSuspendedReservations({stateDir:c.stateDir,ledger:c.ledger});
  const first=review();
  assert.equal(first.reservations_reviewed,1);
  assert.equal(first.cancellation_candidates,1);
  assert.equal(first.rows[0].reservation_id,reserved.reservation_id);
  assert.deepEqual(first.rows[0].reasons,['second_stage_provider_dispatch_not_implemented']);
  assert.equal(first.state,'local_reservations_reviewed_dispatch_unavailable');
  assert.ok(!JSON.stringify(first).includes('founder_outbound_suspension'));
  assert.equal(first.rows[0].dispatch_authorized,false);
  assert.equal(first.dispatch_authorized,false);
  assert.equal(first.provider_cancellations_performed,0);
  assert.equal(first.provider_queue_coverage,false);
  const registry=JSON.parse(fs.readFileSync(c.ledger.organizationRegistryFile,'utf8'));
  registry.organizations[0].state='customer_hold';
  fs.writeFileSync(c.ledger.organizationRegistryFile,JSON.stringify(registry),{mode:0o600});
  const next=review();
  assert.equal(next.reason_counts.organization_contact_hold,1);
  assert.equal(next.rows[0].provider_cancellation_verified,false);
  assert.equal(fs.readFileSync(journal,'utf8'),before);
  const serialized=JSON.stringify(next);
  for(const sensitive of ['buyer@firm.example','contact:fixture-buyer',messageBody])
   assert.ok(!serialized.includes(sensitive));
 }finally{dispose(c);}
});

test('expired or duplicate reservations cannot be treated as executable queue entries',()=>{
 const c=setup();
 try{
  assert.equal(reserveColdOutreach(c.kwargs).state,'reserved_not_sent');
  const review=()=>reviewSuspendedReservations({stateDir:c.stateDir,ledger:c.ledger});
  assert.ok(review().rows[0].reasons.includes('contact_permit_inactive_or_mismatched'));
  const journal=path.join(c.stateDir,'reservation-events.jsonl');
  fs.appendFileSync(journal,fs.readFileSync(journal,'utf8'));
  assert.throws(review,/duplicate_reservation_identity/);
 }finally{dispose(c);}
});

function alternateFixture(c){
 const file=c.ledger.organizationRegistryFile;
 const registry=JSON.parse(fs.readFileSync(file,'utf8')).organizations;
 registry[0].contact_emails.push('second@firm.example');
 registry[0].contact_subject_refs.push('contact:fixture-second');
 registry[0].contact_bindings.push({email:'second@firm.example',subject_ref:'contact:fixture-second'});
 fs.writeFileSync(file,JSON.stringify({organizations:registry}),{mode:0o600});
 const candidate=(email,project)=>reconcileGmailOutreach({messages:[],prospects:[{prospect_key:project,business_email:email,source_ref:'public:buyer-request',pain_evidence_ref:'public:website-qa',recognition_review:recognitionReview,official_contact_verified:true,provider_status_verified:true,legal_requirements_verified:true,delivery_scope_verified:true,passport_exact_message_permit_verified:true}],organizationRegistry:registry,now:c.kwargs.now,hmacKey,historyComplete:true,providerDailyCap:500});
 const args=(report,subjectRef)=>({...c.kwargs,report,reportProof:c.sign(report),prospect:report.prospects[0],opportunityRef:report.prospects[0].prospect_ref,subjectRef});
 return [args(candidate('buyer@firm.example','buyer-001'),'contact:fixture-buyer'),args(candidate('second@firm.example','buyer-002'),'contact:fixture-second')];
}
test('separate signed snapshots cannot reserve different aliases and projects at the same organization',()=>{
 const c=setup();
 try{
  const [first,second]=alternateFixture(c);
  assert.notEqual(first.prospect.contact_ref,second.prospect.contact_ref);
  assert.notEqual(first.opportunityRef,second.opportunityRef);
  assert.equal(first.prospect.organization_ref,second.prospect.organization_ref);
  assert.equal(reserveColdOutreach(first).state,'reserved_not_sent');
  const r=reserveColdOutreach(second);
  assert.equal(r.state,'held');
  assert.deepEqual(r.reasons,['organization_already_reserved']);
  assert.equal(inspectReservations({stateDir:c.stateDir}).count,1);
 }finally{dispose(c);}
});
test('legacy reservations remain auditable and block unrelated reservation until organization mapping is reconciled',()=>{
 const c=setup();
 try{
  const [first,second]=alternateFixture(c);
  assert.equal(reserveColdOutreach(first).state,'reserved_not_sent');
  const file=path.join(c.stateDir,'reservation-events.jsonl');
  const row=JSON.parse(fs.readFileSync(file,'utf8'));delete row.organization_ref;
  const legacy=JSON.stringify(row)+'\n';fs.writeFileSync(file,legacy,{mode:0o600});
  assert.equal(inspectReservations({stateDir:c.stateDir}).legacy_organization_unresolved,1);
  assert.deepEqual(reserveColdOutreach(second).reasons,['legacy_reservation_organization_unresolved']);
  assert.equal(fs.readFileSync(file,'utf8'),legacy);
  assert.ok(reviewSuspendedReservations({stateDir:c.stateDir,ledger:c.ledger}).rows[0].reasons.includes('legacy_reservation_organization_unresolved'));
 }finally{dispose(c);}
});
test('signed old snapshot or explicit organization history cannot grant a reservation',()=>{
 const c=setup();
 try{
  for(const value of [undefined,true]){
   const report={...c.report,prospects:[{...c.report.prospects[0],prior_organization_contact:value}]};
   assert.deepEqual(reserveColdOutreach({...c.kwargs,report,reportProof:c.sign(report)}).reasons,['signed_contact_preference_or_readiness_hold']);
  }
  assert.equal(inspectReservations({stateDir:c.stateDir}).count,0);
 }finally{dispose(c);}
});
test('invalid organization reference in persisted reservation is corruption, not free capacity',()=>{
 const c=setup();
 try{
  assert.equal(reserveColdOutreach(c.kwargs).state,'reserved_not_sent');
  const file=path.join(c.stateDir,'reservation-events.jsonl');
  const row=JSON.parse(fs.readFileSync(file,'utf8'));
  fs.writeFileSync(file,JSON.stringify({...row,organization_ref:'invalid'})+'\n',{mode:0o600});
  assert.throws(()=>inspectReservations({stateDir:c.stateDir}),/corrupt_outreach_reservation_record/);
 }finally{dispose(c);}
});


test('missing signed recognition review or changed exact message cannot reserve cold outreach',()=>{
 const c=setup();
 try{
  const report={...c.report,prospects:[{...c.report.prospects[0],recognition_review:null}]};
  const absent=reserveColdOutreach({...c.kwargs,report,reportProof:c.sign(report)});
  assert.equal(absent.state,'held');
  assert.ok(absent.reasons.includes('recognition_review_missing_or_invalid'));
  const changed=reserveColdOutreach({...c.kwargs,subject:'Changed proposal subject'});
  assert.equal(changed.state,'held');
  assert.ok(changed.reasons.includes('recognition_review_message_mismatch'));
  const changedVisual=reserveColdOutreach({...c.kwargs,opportunity:{...opportunity,visual_sha256:'sha256:'+'c'.repeat(64)}});
  assert.equal(changedVisual.state,'held');
  assert.ok(changedVisual.reasons.includes('recognition_review_visual_sha256_mismatch'));
  assert.equal(inspectReservations({stateDir:c.stateDir}).count,0);
 }finally{dispose(c);}
});

import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {gifVisual} from './owned-inline-owner-consent.mjs';
import {reviewReservedVisualPackage,claimReservedVisualAttempt,recordReservedVisualProviderId,readReservedVisualProviderIntent,finalizeReservedVisualReceipt,dispatchReservedVisualOnce} from './atomic-send-reservations.mjs';

test('actual visual MIME is bound to signed review, reservation, registry and current permit without dispatch',async()=>{
 const c=setup(new Date().toISOString());
 try{
  const image=Buffer.from(gifVisual(),'base64'),recipient='buyer@firm.example',sender='owner@example.test',subject=c.kwargs.subject,body=c.kwargs.body,alt='Proposed workflow';
  const script="import sys,json,base64; sys.path.insert(0,sys.argv[1]); from visual_message_package import build_visual_package; d=json.load(sys.stdin); raw,r=build_visual_package(d['sender'],d['recipient'],d['subject'],d['body'],base64.b64decode(d['image']),d['alt']); print(json.dumps({'raw':base64.b64encode(raw).decode(),'receipt':r}))";
  const p=spawnSync('python3',['-I','-c',script,fileURLToPath(new URL('.',import.meta.url))],{input:JSON.stringify({sender,recipient,subject,body,alt,image:image.toString('base64')}),encoding:'utf8'});
  assert.equal(p.status,0,p.stderr);
  const {raw:encoded,receipt}=JSON.parse(p.stdout),raw=Buffer.from(encoded,'base64');
  const row=c.report.prospects[0],review={...row.recognition_review,mime_sha256:receipt.mime_sha256,visual_sha256:receipt.visual_sha256};
  const report={...c.report,prospects:[{...row,recognition_review:review}]};
  const reserved=reserveColdOutreach({...c.kwargs,report,reportProof:c.sign(report),opportunity:{...c.kwargs.opportunity,mime_sha256:receipt.mime_sha256,visual_sha256:receipt.visual_sha256}});
  assert.equal(reserved.state,'reserved_not_sent');
  assert.equal(reserved.mime_fingerprint,receipt.mime_sha256);
  const journal=path.join(c.stateDir,'reservation-events.jsonl'),before=fs.readFileSync(journal,'utf8');
  const args={stateDir:c.stateDir,ledger:c.ledger,reservationId:reserved.reservation_id,raw,image,sender,recipient,subject,body,alt};
  const good=reviewReservedVisualPackage(args);
  assert.equal(good.state,'exact_package_reviewed_not_dispatched');
  assert.equal(good.dispatch_authorized,false);
  assert.equal(reviewReservedVisualPackage({...args,raw:Buffer.concat([raw,Buffer.from('tamper')])}).reason,'reserved_visual_fingerprint_mismatch');
  assert.equal(reviewReservedVisualPackage({...args,recipient:'different@example.test'}).reason,'recipient_registry_hold');
  assert.equal(reviewReservedVisualPackage({...args,sender:'different@example.test'}).reason,'visual_mime_verification_hold');
  const key={stateDir:c.stateDir,reservationId:reserved.reservation_id};
  assert.throws(()=>claimReservedVisualAttempt(args),/acknowledgment_required/);
  assert.throws(()=>recordReservedVisualProviderId({...key,providerMessageId:'provider_test',acknowledgment:'RECORD_OBSERVED_PROVIDER_ID'}),/ENOENT/);
  const claimArgs={...args,acknowledgment:'CLAIM_ONCE_NO_AUTOMATIC_RETRY'};
  assert.equal(claimReservedVisualAttempt({...claimArgs,recipient:'different@example.test'}).reason,'recipient_registry_hold');
  const claim=claimReservedVisualAttempt(claimArgs);
  assert.equal(claim.state,'provider_outcome_unknown');
  assert.equal(claim.dispatch_authorized,false);
  assert.equal(claim.automatic_retry,false);
  assert.equal(claimReservedVisualAttempt(claimArgs).reason,'prior_attempt_requires_reconciliation');
  const attemptFile=path.join(c.stateDir,reserved.reservation_id+'.attempt.json');
  assert.equal(fs.statSync(attemptFile).mode&0o077,0);
  assert.deepEqual(readReservedVisualProviderIntent(key),{state:'provider_outcome_unknown',automatic_retry:false,dispatch_authorized:false});
  const observed={...key,providerMessageId:'provider_test',acknowledgment:'RECORD_OBSERVED_PROVIDER_ID'};
  assert.equal(recordReservedVisualProviderId(observed).state,'provider_id_recorded_unverified');
  assert.equal(recordReservedVisualProviderId(observed).duplicate_record,true);
  assert.throws(()=>recordReservedVisualProviderId({...observed,providerMessageId:'different_id'}),/provider_id_conflict/);
  const intent=readReservedVisualProviderIntent(key);
  assert.equal(intent.provider_message_id,'provider_test');
  assert.equal(intent.mime_fingerprint,receipt.mime_sha256);
  assert.equal(intent.visual_fingerprint,receipt.visual_sha256);
  const original=fs.readFileSync(attemptFile,'utf8');
  fs.writeFileSync(attemptFile,JSON.stringify({...JSON.parse(original),visual_fingerprint:'sha256:'+'0'.repeat(64)}));
  assert.throws(()=>readReservedVisualProviderIntent(key),/custody_mismatch/);
  fs.writeFileSync(attemptFile,original);
  c.ledger.recordEvent({idempotency_key:'visual-optout',subject_ref:c.kwargs.subjectRef,channel:'email',direction:'inbound',event_type:'opt_out',occurred_at:new Date().toISOString(),evidence_ref:'fixture:optout'});
  assert.equal(reviewReservedVisualPackage(args).reason,'current_contact_authority_hold');
  const scope='https://www.googleapis.com/auth/gmail.readonly';
  const client={id:'fixture.apps.googleusercontent.com',secret:'synthetic-secret'},binding={schema:'evercraft.gmail.readonly-binding.v1',client_id:client.id,expected_mailbox:sender,scope,refresh_token:'synthetic-refresh-token'};
  let mailReads=0;
  const fetchImpl=async(url,o)=>{
   if(String(url)==='https://oauth2.googleapis.com/token'){
    assert.equal(o.method,'POST');return new Response(JSON.stringify({access_token:'synthetic-readonly-token',token_type:'Bearer',expires_in:3600,scope}));
   }
   assert.equal(o.method,'GET');
   if(String(url).endsWith('/profile'))return new Response(JSON.stringify({emailAddress:sender}));
   assert.ok(String(url).endsWith('/messages/provider_test?format=raw'));
   mailReads++;
   return new Response(JSON.stringify({id:'provider_test',labelIds:['SENT'],internalDate:String(Math.floor(Date.parse(intent.attempted_at)/1000)*1000),raw:raw.toString('base64url')}));
  };
  const finalArgs={...args,client,binding,fetchImpl,acknowledgment:'FINALIZE_VERIFIED_PROVIDER_RECEIPT'};
  await assert.rejects(finalizeReservedVisualReceipt({...finalArgs,acknowledgment:'no'}),/authority_hold/);
  await assert.rejects(finalizeReservedVisualReceipt({...finalArgs,raw:Buffer.concat([raw,Buffer.from('tampered')])}),/intent_fingerprint_hold/);
  assert.equal(mailReads,0);
  // Simulate interruption after Passport consumption but before event write.
  const recordEvent=c.ledger.recordEvent.bind(c.ledger);
  c.ledger.recordEvent=()=>{throw Error('synthetic_interruption')};
  await assert.rejects(finalizeReservedVisualReceipt(finalArgs),/synthetic_interruption/);
  assert.equal(c.passport.getActionPermitState(reserved.permit_id).consumed,true);
  assert.ok(fs.existsSync(path.join(c.stateDir,reserved.reservation_id+'.verified-receipt.json')));
  assert.equal(fs.existsSync(path.join(c.stateDir,reserved.reservation_id+'.finalized.json')),false);
  c.ledger.recordEvent=recordEvent;
  const finished=await finalizeReservedVisualReceipt(finalArgs);
  assert.equal(finished.state,'provider_sent_and_interaction_recorded');
  assert.equal(finished.delivery_verified,false);
  assert.equal(finished.quota_released,false);
  assert.equal(finished.duplicate_finalization,false);
  assert.equal((await finalizeReservedVisualReceipt(finalArgs)).duplicate_finalization,true);
  assert.equal(mailReads,3);
  assert.equal(fs.readFileSync(journal,'utf8'),before);
 }finally{dispose(c)}
});

for(const mode of ['success','uncertain','stale','changed_approval','quota','optout']){
 test('single reviewed dispatch: '+mode,async()=>{
 const c=setup(new Date().toISOString());
 try{
  const image=Buffer.from(gifVisual(),'base64'),recipient='buyer@firm.example',sender='owner@example.test',subject=c.kwargs.subject,body=c.kwargs.body,alt='Proposed workflow';
  const script="import sys,json,base64; sys.path.insert(0,sys.argv[1]); from visual_message_package import build_visual_package; d=json.load(sys.stdin); raw,r=build_visual_package(d['sender'],d['recipient'],d['subject'],d['body'],base64.b64decode(d['image']),d['alt']); print(json.dumps({'raw':base64.b64encode(raw).decode(),'receipt':r}))";
  const p=spawnSync('python3',['-I','-c',script,fileURLToPath(new URL('.',import.meta.url))],{input:JSON.stringify({sender,recipient,subject,body,alt,image:image.toString('base64')}),encoding:'utf8'});
  assert.equal(p.status,0,p.stderr);
  const {raw:encoded,receipt}=JSON.parse(p.stdout),raw=Buffer.from(encoded,'base64');
  const row=c.report.prospects[0],review={...row.recognition_review,mime_sha256:receipt.mime_sha256,visual_sha256:receipt.visual_sha256};
  const report={...c.report,prospects:[{...row,recognition_review:review}]};
  const reserved=reserveColdOutreach({...c.kwargs,report,reportProof:c.sign(report),opportunity:{...c.kwargs.opportunity,mime_sha256:receipt.mime_sha256,visual_sha256:receipt.visual_sha256}});
  assert.equal(reserved.state,'reserved_not_sent');
  assert.equal(reserved.mime_fingerprint,receipt.mime_sha256);

  const scope='https://www.googleapis.com/auth/gmail.readonly';
  const client={id:'fixture.apps.googleusercontent.com',secret:'synthetic-secret'},binding={schema:'evercraft.gmail.readonly-binding.v1',client_id:client.id,expected_mailbox:sender,scope,refresh_token:'synthetic-refresh-token'};
  let sends=0;
  const fetchImpl=async(url,o)=>{
   if(String(url)==='https://oauth2.googleapis.com/token')return new Response(JSON.stringify({access_token:'synthetic-readonly-token',token_type:'Bearer',expires_in:3600,scope}));
   if(String(url).endsWith('/profile'))return new Response(JSON.stringify({emailAddress:sender}));
   if(String(url).endsWith('/messages/send')){
    assert.equal(o.method,'POST');sends++;
    assert.equal(JSON.parse(o.body).raw,raw.toString('base64url'));
    assert.ok(fs.existsSync(path.join(c.stateDir,reserved.reservation_id+'.attempt.json')));
    if(mode==='uncertain')throw Error('synthetic_network_loss');
    return new Response(JSON.stringify({id:'provider_once',labelIds:['SENT']}));
   }
   assert.equal(o.method,'GET');
   assert.ok(String(url).endsWith('/messages/provider_once?format=raw'));
   const intent=readReservedVisualProviderIntent({stateDir:c.stateDir,reservationId:reserved.reservation_id});
   return new Response(JSON.stringify({id:'provider_once',labelIds:['SENT'],internalDate:String(Math.floor(Date.parse(intent.attempted_at)/1000)*1000),raw:raw.toString('base64url')}));
  };
  const current={...report,generated_at:mode==='stale'?new Date(Date.now()-600000).toISOString():new Date().toISOString(),quota:{...report.quota,...(mode==='quota'?{rolling_24h_units:report.quota.provider_daily_cap}: {})}};
  const args={stateDir:c.stateDir,ledger:c.ledger,reservationId:reserved.reservation_id,raw,image,sender,recipient,subject,body,alt,client,binding,fetchImpl,temporarySendToken:'synthetic-temporary-send-token',report:current,reportProof:c.sign(current),coverageSecretFile:c.kwargs.coverageSecretFile,senderReview:c.kwargs.sender,opportunity:{...c.kwargs.opportunity,mime_sha256:receipt.mime_sha256,visual_sha256:receipt.visual_sha256},approval:{schema:'evercraft.revenue.owner-exact-dispatch.v1',reservation_id:reserved.reservation_id,sender,recipient:mode==='changed_approval'?'other@example.test':recipient,mime_sha256:receipt.mime_sha256,approved_at:new Date().toISOString(),acknowledgment:'SEND_EXACTLY_ONE_REVIEWED_MESSAGE'}};
  if(mode==='optout')c.ledger.recordEvent({idempotency_key:'dispatch-optout',subject_ref:c.kwargs.subjectRef,channel:'email',direction:'inbound',event_type:'opt_out',occurred_at:new Date().toISOString(),evidence_ref:'fixture:optout'});
  if(mode==='stale'||mode==='changed_approval'){
   await assert.rejects(dispatchReservedVisualOnce(args),mode==='stale'?/snapshot_stale/:/approval_hold/);
  }else{
   const result=await dispatchReservedVisualOnce(args);
   assert.equal(result.state,mode==='success'?'provider_sent_and_interaction_recorded':mode==='uncertain'?'provider_outcome_unknown':'held');
   if(mode==='success'||mode==='uncertain'){
    assert.equal(sends,1);
    const repeat=await dispatchReservedVisualOnce(args);
    assert.equal(repeat.state,'held');
   }
  }
  assert.equal(sends,['success','uncertain'].includes(mode)?1:0);
 }finally{dispose(c)}
 });
}
