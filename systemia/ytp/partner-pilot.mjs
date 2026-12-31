/**
 * YTP 30-60 day partner-pilot approval lane.
 *
 * Deliberately pure and non-sending. Never treats a browser boolean as identity
 * or permission. An authenticated owner-side service must substantiate every
 * approval, receipt and date before calling these functions.
 *
 * This module handles only pseudonymous IDs, categories and general regions.
 * It does not collect contact information, tax data, store data, pay money,
 * activate external partners or create a second scheduler/CRM.
 */
import {evaluateInquiry,prepareIntroduction} from './referral-decision.mjs';

const ID=/^[A-Za-z0-9_-]{1,80}$/;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const AGREEMENT_KEYS=new Set(['schema','id','partnerId','status','startsOn','endsOn','nonExclusive','compensationMode','operatorAuthorized','partnerAuthorized','privacyReviewed']);
const REQUEST_KEYS=new Set(['schema','requestId','asOf','service','region','selectedPartnerId','ownerReviewed','consent']);
const CONSENT_KEYS=new Set(['schema','receiptId','requestId','participantId','expiresOn','customerApproved','scope']);
const CATEGORIES=new Set(['employer_support']);
function held(reason){return {status:'held',reason,participantId:null};}
function exactKeys(value,allowed){return value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>allowed.has(k));}
function validId(x){return typeof x==='string'&&ID.test(x);}
function parseDay(value){
  if(typeof value!=='string'||!DATE.test(value))return null;
  const ms=Date.parse(value+'T00:00:00.000Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value?ms:null;
}
const DAY=86400000;

export function assessPartnerPilotHandoff(agreement,request,partner){
  if(!exactKeys(agreement,AGREEMENT_KEYS)||agreement.schema!=='evercraft.ytp.partner-pilot.v1'
      ||![agreement.id,agreement.partnerId].every(validId))return held('invalid_pilot');
  if(agreement.status!=='active'||agreement.operatorAuthorized!==true||agreement.partnerAuthorized!==true
      ||agreement.privacyReviewed!==true)return held('pilot_not_activated');
  if(agreement.nonExclusive!==true||agreement.compensationMode!=='none')return held('pilot_terms_out_of_scope');
  const start=parseDay(agreement.startsOn),end=parseDay(agreement.endsOn);
  if(start===null||end===null||end<start||((end-start)/DAY)<30||((end-start)/DAY)>60)return held('invalid_pilot_window');
  if(!exactKeys(request,REQUEST_KEYS)||request.schema!=='evercraft.ytp.pilot-request.v1'
      ||![request.requestId,request.selectedPartnerId].every(validId)
      ||typeof request.region!=='string'||request.region.length>80
      ||!CATEGORIES.has(request.service))return held('invalid_request');
  const now=parseDay(request.asOf);
  if(now===null||now<start||now>end)return held('outside_pilot_window');
  if(request.ownerReviewed!==true)return held('owner_review_required');
  if(!exactKeys(request.consent,CONSENT_KEYS)
      ||request.consent.schema!=='evercraft.ytp.pilot-consent.v1'
      ||![request.consent.receiptId,request.consent.requestId,request.consent.participantId].every(validId)
      ||request.consent.requestId!==request.requestId
      ||request.consent.participantId!==request.selectedPartnerId
      ||request.consent.scope!=='named_partner_introduction'
      ||request.consent.customerApproved!==true)return held('valid_consent_receipt_required');
  const expiry=parseDay(request.consent.expiresOn);
  if(expiry===null||expiry<now)return held('expired_consent');
  if(request.selectedPartnerId!==agreement.partnerId
      ||!partner||partner.id!==agreement.partnerId)return held('partner_mismatch');
  const decision=evaluateInquiry({
    service:request.service,region:request.region,consentToIntroduction:true
  },[],[partner]);
  if(decision.status!=='review_required')return held(decision.reason);
  const prepared=prepareIntroduction(decision,{
    selectedParticipantId:request.selectedPartnerId,
    customerConsentCurrent:true,
    humanApproved:true
  });
  if(prepared.status!=='authorized_not_sent')return held('authorization_required');
  return {
    status:'authorized_not_sent',
    participantId:prepared.participantId,
    requestId:request.requestId,
    pilotId:agreement.id,
    consentReceiptId:request.consent.receiptId,
    compensationMode:'none'
  };
}

/** Display-only scenario. NOT a price quote, invoice or payment instruction. */
export function projectMembershipScenario({standard=0,team=0}={}){
  for(const quantity of [standard,team]){
    if(!Number.isSafeInteger(quantity)||quantity<0||quantity>10000)throw Error('invalid_member_quantity');
  }
  return {
    status:'illustrative_not_billable',
    standardCount:standard,
    teamCount:team,
    standardPriceMonthlyUsd:49,
    teamPriceMonthlyUsd:149,
    grossMonthlyUsd:49*standard+149*team,
    paymentsEnabled:false,
    compensationCommitted:false
  };
}

/** Do not automate conversion from an unpaid pilot to commissions. */
export function assessCompensatedPartnerTerms(terms){
  if(!terms||typeof terms!=='object'||Array.isArray(terms))return held('paid_terms_not_verified');
  // Written program eligibility, signed compensation agreement and legal
  // review must be verified outside this no-pay pilot. No money movement.
  return held('separate_signed_program_and_compliance_review_required');
}
