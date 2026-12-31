import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assessPartnerPilotHandoff,
  assessCompensatedPartnerTerms,
  projectMembershipScenario
} from '../systemia/ytp/partner-pilot.mjs';

const partner={
  id:'prospective_workforce_01',active:true,verified:true,available:true,
  approvedForPublication:true,partnerApproval:true,
  services:['employer_support'],regions:['Yakima']
};
const agreement={
  schema:'evercraft.ytp.partner-pilot.v1',id:'pilot_001',
  partnerId:partner.id,status:'active',
  startsOn:'2027-01-05',endsOn:'2027-02-20',
  nonExclusive:true,compensationMode:'none',
  operatorAuthorized:true,partnerAuthorized:true,privacyReviewed:true
};
const request={
  schema:'evercraft.ytp.pilot-request.v1',requestId:'req_001',
  asOf:'2027-01-12',service:'employer_support',region:'Yakima',
  selectedPartnerId:partner.id,ownerReviewed:true,
  consent:{schema:'evercraft.ytp.pilot-consent.v1',receiptId:'consent_001',
    requestId:'req_001',participantId:partner.id,
    expiresOn:'2027-01-14',customerApproved:true,scope:'named_partner_introduction'}
};
const decision=(a=agreement,r=request,p=partner)=>assessPartnerPilotHandoff(a,r,p);
test('bounded permitted pilot returns pseudonymous instruction and NEVER sends',()=>{
  assert.deepEqual(decision(),{
    status:'authorized_not_sent',participantId:partner.id,
    requestId:'req_001',pilotId:'pilot_001',consentReceiptId:'consent_001',
    compensationMode:'none'
  });
});
test('partner and operator approval and privacy review are required',()=>{
  for(const flag of ['operatorAuthorized','partnerAuthorized','privacyReviewed'])
    assert.equal(decision({...agreement,[flag]:false}).reason,'pilot_not_activated');
  assert.equal(decision({...agreement,status:'draft'}).reason,'pilot_not_activated');
});
test('no pay, exclusivity or accidental 61-day pilot',()=>{
  assert.equal(decision({...agreement,compensationMode:'commission'}).reason,'pilot_terms_out_of_scope');
  assert.equal(decision({...agreement,nonExclusive:false}).reason,'pilot_terms_out_of_scope');
  assert.equal(decision({...agreement,endsOn:'2027-03-08'}).reason,'invalid_pilot_window');
  assert.equal(decision({...agreement,endsOn:'2027-02-03'}).reason,'invalid_pilot_window');
  assert.equal(decision({...agreement,endsOn:'2027-02-04'}).status,'authorized_not_sent');
  assert.equal(decision({...agreement,startsOn:'2027-02-21'}).reason,'invalid_pilot_window');
});
test('pilot must be active on explicit as-of date, including leap and calendar validation',()=>{
  assert.equal(decision(agreement,{...request,asOf:'2027-01-04'}).reason,'outside_pilot_window');
  assert.equal(decision(agreement,{...request,asOf:'2027-02-21'}).reason,'outside_pilot_window');
  assert.equal(decision({...agreement,startsOn:'2027-02-30'}).reason,'invalid_pilot_window');
  assert.equal(decision(agreement,{...request,asOf:'2027-02-30'}).reason,'outside_pilot_window');
});
test('current narrowly scoped customer consent is mandatory',()=>{
  assert.equal(decision(agreement,{...request,consent:{...request.consent,customerApproved:false}}).reason,'valid_consent_receipt_required');
  assert.equal(decision(agreement,{...request,consent:{...request.consent,scope:'all_data'}}).reason,'valid_consent_receipt_required');
  assert.equal(decision(agreement,{...request,consent:{...request.consent,requestId:'other'}}).reason,'valid_consent_receipt_required');
  assert.equal(decision(agreement,{...request,consent:{...request.consent,expiresOn:'2027-01-11'}}).reason,'expired_consent');
  assert.equal(decision(agreement,{...request,ownerReviewed:false}).reason,'owner_review_required');
});
test('cannot swap participants or invent BBSI approval',()=>{
  assert.equal(decision(agreement,{...request,selectedPartnerId:'unapproved'}).reason,'valid_consent_receipt_required');
  assert.equal(decision({...agreement,partnerId:'other'}).reason,'partner_mismatch');
  assert.equal(decision(agreement,request,{...partner,partnerApproval:false}).status,'held');
  for(const flag of ['active','verified','available','approvedForPublication','partnerApproval'])
    assert.equal(decision(agreement,request,{...partner,[flag]:false}).status,'held');
});
test('untrusted envelope cannot add tax documents, contact or other fields',()=>{
  for(const key of ['email','phone','ssn','taxDocuments','employeeRecords','notes','name','contact']){
    assert.equal(decision(agreement,{...request,[key]:'sensitive'}).reason,'invalid_request');
    assert.equal(decision({...agreement,[key]:'sensitive'}).reason,'invalid_pilot');
    assert.equal(decision(agreement,{...request,consent:{...request.consent,[key]:'sensitive'}}).reason,'valid_consent_receipt_required');
  }
});
test('separates BBSI employer resources from tax and bookkeeping categories',()=>{
  assert.equal(decision(agreement,{...request,service:'individual_tax'}).reason,'invalid_request');
  assert.equal(decision(agreement,{...request,service:'business_tax'}).reason,'invalid_request');
  assert.equal(decision(agreement,{...request,service:'bookkeeping'}).reason,'invalid_request');
  assert.equal(decision(agreement,{...request,region:'Seattle'}).status,'held');
});
test('display-only subscription model cannot charge or commit commissions',()=>{
  const scenario=projectMembershipScenario({standard:20,team:5});
  assert.equal(scenario.grossMonthlyUsd,1725);
  assert.equal(scenario.status,'illustrative_not_billable');
  assert.equal(scenario.paymentsEnabled,false);
  assert.equal(scenario.compensationCommitted,false);
  for(const x of [-1,1.2,10001,NaN])assert.throws(()=>projectMembershipScenario({standard:x}),/invalid_member_quantity/);
});
test('never auto-converts referral pilot into a paid partner arrangement',()=>{
  assert.equal(assessCompensatedPartnerTerms({writtenAgreement:true,commissionRate:0.05,approved:true}).status,'held');
});
