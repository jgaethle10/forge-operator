/** Owner-side candidate bridge from Opportunity Directory business inquiries.
 * Public inquiry email is NOT authorization. No network, sending, storage or
 * applicant identity. Inputs must be reconstructed by an authorized reviewer
 * from separately confirmed permission; this pure function is not an auth boundary.
 * Reuse the YTP referral decision engine and its existing introduction gate.
 */
import {evaluateInquiry} from './referral-decision.mjs';
const ROUTES=Object.freeze({hiring:'employer_support',payroll:'employer_support',safety:'employer_support',benefits:'employer_support',tax:'business_tax',bookkeeping:'bookkeeping'});
const ALLOWED_KEYS=new Set(['schema','need','region','ownerReviewed','consentToIntroduction']);
function held(reason){return {status:'held',reason,candidates:[]};}
export function evaluateDirectoryResourceCandidate(input,professionals=[],partners=[]){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!ALLOWED_KEYS.has(k))||input.schema!=='evercraft.directory-resource-review.v1')return held('invalid_review_envelope');
 if(input.ownerReviewed!==true)return held('owner_review_required');
 if(input.consentToIntroduction!==true)return held('no_explicit_consent');
 if(!['Yakima','Washington','Other'].includes(input.region))return held('invalid_region');
 if(input.region==='Other')return held('region_confirmation_required');
 if(input.need==='operations')return held('evercraft_internal_review');
 if(!Object.hasOwn(ROUTES,input.need))return held('invalid_resource_need');
 return evaluateInquiry({service:ROUTES[input.need],region:input.region,consentToIntroduction:true},professionals,partners);
}
