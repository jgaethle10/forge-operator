import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {EvercraftIntakeFabric} from '../intake-fabric/intake.mjs';
import {EvercraftPassport} from '../passport/passport.mjs';
import {buildDirectoryIntakeCandidate} from './directory-interest-intake.mjs';
const at='2026-11-29T17:00:00Z',actor='adapter:directory-partner-intake';
const app={schema:'evercraft.partners.application.v1',reference:'EVP-AABBCCDDEEFF001122334455',state:'PENDING_HUMAN_REVIEW',consent:true,partner_activated:false,payment_created:false,outbound_authorized:false,name:'Synthetic Person',email:'person@example.test',region:'Test region',opportunity_context:{schema:'evercraft.opportunity-interest.v1',role:'Sales or referrals',ids:['product:findmypart']}};
test('directory candidate is deterministic and does not leak applicant details or confer authority',()=>{
 const options={adapterActorRef:actor,receivedAt:at};const c=buildDirectoryIntakeCandidate(app,options);
 assert.deepEqual(c,buildDirectoryIntakeCandidate(app,options));assert.equal(c.source_trust_state,'untrusted_external');
 assert.ok(c.requested_capability_hints.includes('product:findmypart'));
 assert.doesNotMatch(JSON.stringify(c),/Synthetic Person|person@example|Test region/);
 for(const patch of [{consent:false},{partner_activated:true},{outbound_authorized:true},{opportunity_context:{...app.opportunity_context,ids:['private:held']}}])assert.throws(()=>buildDirectoryIntakeCandidate({...app,...patch},options));
});
test('existing Passport scope and idempotency gate directory review candidates',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'directory-intake-'));
 try{
 const passportStateDir=path.join(root,'passport'),stateDir=path.join(root,'intake');
 const intake=new EvercraftIntakeFabric({stateDir,passportStateDir});const c=buildDirectoryIntakeCandidate(app,{adapterActorRef:actor,receivedAt:at});
 assert.throws(()=>intake.ingest(c),/intake_adapter_not_authorized/);
 new EvercraftPassport({stateDir:passportStateDir}).issueGrant({grant_id:'directory-test-grant',idempotency_key:'directory-test-grant',subject_ref:actor,issuer_ref:'evercraft:identity-authority',product:'evercraft-intake',scopes:['intake.write.agent'],starts_at:'2026-01-01T00:00:00Z',ends_at:'2027-12-31T00:00:00Z',authority_state:'verified_identity_authority',authority_receipt_ref:'identity:directory-test'});
 const result=intake.ingest(c);assert.equal(result.candidate.admission_state,'candidate_only');assert.equal(result.candidate.execution_authority_granted,false);assert.equal(result.candidate.external_side_effects_authorized,false);assert.equal(intake.ingest(c).state,'duplicate');
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});

import {buildDirectoryInquiryCandidate,reconcileDirectoryInquiry} from './directory-interest-intake.mjs';
const inquiry={schema:'evercraft.directory-inquiry-review.v1',caseId:'aabbccddeeff001122334455',revision:1,lane:'workforce',topic:'logistics',region:'Yakima'};
const opts={adapterActorRef:actor,receivedAt:at,sourceReceiptRef:'private:interaction:00112233445566778899aabb'};
test('owner-reviewed inquiry projection separates workforce and business resources without personal information',()=>{
 const c=buildDirectoryInquiryCandidate(inquiry,opts);
 assert.deepEqual(c,buildDirectoryInquiryCandidate(inquiry,opts));
 assert.ok(c.requested_capability_hints.includes('skill:logistics'));
 assert.ok(!c.requested_capability_hints.includes('ytp-resource-review'));
 assert.equal(c.source_trust_state,'untrusted_external');
 assert.doesNotMatch(JSON.stringify(c),/Yakima|@/);
 const business=buildDirectoryInquiryCandidate({...inquiry,lane:'business',topic:'payroll'},opts);
 assert.ok(business.requested_capability_hints.includes('ytp-resource-review'));
 assert.ok(!buildDirectoryInquiryCandidate({...inquiry,lane:'business',topic:'operations'},opts).requested_capability_hints.includes('ytp-resource-review'));
});
test('owner-side inquiry rejects extra data, invalid categories and nonprivate references',()=>{
 for(const extra of [{email:'test@example.invalid'},{name:'Synthetic Person'},{consentToIntroduction:true},{verified:true},{rawMessage:'test'}])assert.throws(()=>buildDirectoryInquiryCandidate({...inquiry,...extra},opts),/envelope_invalid/);
 for(const patch of [{topic:'payroll'},{lane:'other'},{region:'unknown'},{revision:0},{caseId:'person@example.test'}])assert.throws(()=>buildDirectoryInquiryCandidate({...inquiry,...patch},opts));
 assert.throws(()=>buildDirectoryInquiryCandidate(inquiry,{...opts,sourceReceiptRef:'https://example.test/raw'}),/source_invalid/);
});
test('actual intake needs Passport scope, preserves candidate-only authority and catches revision conflicts',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'directory-inquiry-'));
 try{
 const passportStateDir=path.join(root,'passport'),stateDir=path.join(root,'intake');
 const intake=new EvercraftIntakeFabric({stateDir,passportStateDir});
 const request={input:inquiry,intake,...opts};
 assert.throws(()=>reconcileDirectoryInquiry(request),/intake_adapter_not_authorized/);
 new EvercraftPassport({stateDir:passportStateDir}).issueGrant({grant_id:'directory-inquiry-test',idempotency_key:'directory-inquiry-test',subject_ref:actor,issuer_ref:'evercraft:identity-authority',product:'evercraft-intake',scopes:['intake.write.agent'],starts_at:'2026-01-01T00:00:00Z',ends_at:'2027-12-31T00:00:00Z',authority_state:'verified_identity_authority',authority_receipt_ref:'identity:directory-test'});
 const first=reconcileDirectoryInquiry(request);
 assert.equal(first.execution_authority_granted,false);assert.equal(first.external_referral_authorized,false);assert.equal(first.contains_applicant_pii,false);
 assert.equal(reconcileDirectoryInquiry(request).state,'duplicate');
 assert.throws(()=>reconcileDirectoryInquiry({...request,input:{...inquiry,topic:'field'}}),/revision_conflict/);
 assert.notEqual(reconcileDirectoryInquiry({...request,input:{...inquiry,topic:'field',revision:2}}).candidate_id,first.candidate_id);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
