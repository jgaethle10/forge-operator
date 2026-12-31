import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateProfessionalListing} from '../systemia/ytp/provider-review.mjs';
import {evaluateInquiry} from '../systemia/ytp/referral-decision.mjs';

const profile={
  schema:'evercraft.ytp.professional-profile.v1',id:'synthetic_tax_001',
  credentialEvidenceRef:'evidence_001',
  services:['individual_tax','bookkeeping'],regions:['Yakima','Sunnyside'],
  languages:['en','es'],acceptingNewClients:true
};
const review={
  schema:'evercraft.ytp.operator-review.v1',reviewReceiptId:'review_001',
  asOf:'2027-01-03',verificationExpiresOn:'2027-07-01',
  authenticatedOperator:true,evidenceConfirmed:true,
  serviceCredentialsReviewed:true,publicationConsentConfirmed:true,approved:true
};
const f=(p=profile,r=review)=>evaluateProfessionalListing(p,r);

test('reviewed independent tax professional yields nonpublished directory candidate',()=>{
  const result=f();
  assert.equal(result.status,'approved_not_published');
  assert.equal(result.reviewReceiptId,'review_001');
  assert.equal(result.listingCandidate.id,profile.id);
  assert.equal(result.listingCandidate.languages.includes('es'),true);
  assert.deepEqual(evaluateInquiry({service:'individual_tax',region:'Yakima',consentToIntroduction:true},[result.listingCandidate]).candidates,[profile.id]);
});

test('no operator authentication or credential/evidence/consent attestation, no listing',()=>{
  for(const key of ['authenticatedOperator','evidenceConfirmed','serviceCredentialsReviewed','publicationConsentConfirmed','approved']){
    assert.equal(f(profile,{...review,[key]:false}).reason,'verification_or_consent_required');
  }
});

test('expired credential review and invalid calendar dates are held',()=>{
  assert.equal(f(profile,{...review,verificationExpiresOn:'2027-01-02'}).reason,'verification_expired_or_invalid');
  assert.equal(f(profile,{...review,verificationExpiresOn:'2027-02-30'}).reason,'verification_expired_or_invalid');
  assert.equal(f(profile,{...review,asOf:'2027-02-30'}).reason,'verification_expired_or_invalid');
});

test('never treat provider self-attestation, undisclosed fields or sensitive documents as review',()=>{
  for(const key of ['ssn','email','phone','taxDocuments','birthdate','licenseNumber','paymentStatus','name']){
    assert.equal(f({...profile,[key]:'unsafe'}).reason,'invalid_public_profile_envelope');
    assert.equal(f(profile,{...review,[key]:'unsafe'}).reason,'invalid_operator_review');
  }
  assert.equal(f({...profile,credentialEvidenceRef:''}).reason,'invalid_public_profile_envelope');
});

test('no unverified partner/employer listing through the tax-professional lane',()=>{
  assert.equal(f({...profile,services:['employer_support']}).reason,'invalid_public_profile_envelope');
  assert.equal(f({...profile,acceptingNewClients:false}).reason,'not_accepting_clients');
  assert.equal(f({...profile,services:['individual_tax','individual_tax']}).reason,'invalid_public_profile_envelope');
});
