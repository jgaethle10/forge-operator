/**
 * YTP independent professional qualification review.
 * Pure, synthetic-ready, NOT a credential verification service or publishing API.
 * Production must authenticate operators and validate evidence externally.
 */
const ID=/^[A-Za-z0-9_-]{1,80}$/;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const SERVICES=new Set(['individual_tax','business_tax','bookkeeping']);
const PROFILE_FIELDS=new Set(['schema','id','services','regions','languages','acceptingNewClients','credentialEvidenceRef']);
const REVIEW_FIELDS=new Set(['schema','reviewReceiptId','asOf','verificationExpiresOn','authenticatedOperator','evidenceConfirmed','serviceCredentialsReviewed','publicationConsentConfirmed','approved']);
function fail(reason){return {status:'held',reason,listingCandidate:null};}
function id(x){return typeof x==='string'&&ID.test(x);}
function exact(o,fields){return o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).every(k=>fields.has(k));}
function uniqueStrings(arr,valid,max){
  return Array.isArray(arr)&&arr.length>0&&arr.length<=max
    &&arr.every(x=>typeof x==='string'&&valid(x))
    &&new Set(arr).size===arr.length;
}
function day(s){
  if(typeof s!=='string'||!DATE.test(s))return null;
  const t=Date.parse(s+'T00:00:00.000Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s?t:null;
}

export function evaluateProfessionalListing(profile,review){
  if(!exact(profile,PROFILE_FIELDS)||profile.schema!=='evercraft.ytp.professional-profile.v1'
      ||!id(profile.id)||!id(profile.credentialEvidenceRef)
      ||!uniqueStrings(profile.services,x=>SERVICES.has(x),3)
      ||!uniqueStrings(profile.regions,x=>x.trim().length>0&&x.length<=80,20)
      ||!uniqueStrings(profile.languages,x=>/^[a-z]{2}$/.test(x),12)
      ||typeof profile.acceptingNewClients!=='boolean')return fail('invalid_public_profile_envelope');
  if(profile.acceptingNewClients!==true)return fail('not_accepting_clients');
  if(!exact(review,REVIEW_FIELDS)||review.schema!=='evercraft.ytp.operator-review.v1'
      ||!id(review.reviewReceiptId))return fail('invalid_operator_review');
  if(review.authenticatedOperator!==true||review.approved!==true
      ||review.evidenceConfirmed!==true||review.serviceCredentialsReviewed!==true
      ||review.publicationConsentConfirmed!==true)return fail('verification_or_consent_required');
  const current=day(review.asOf),expires=day(review.verificationExpiresOn);
  if(current===null||expires===null||expires<current)return fail('verification_expired_or_invalid');
  // Only a candidate: the already-authorized Systemia provider registry must
  // persist review receipts and separately authorize any publication.
  return {
    status:'approved_not_published',
    reviewReceiptId:review.reviewReceiptId,
    listingCandidate:{
      id:profile.id,
      active:true,
      verified:true,
      available:true,
      approvedForPublication:true,
      services:[...profile.services],
      regions:[...profile.regions],
      languages:[...profile.languages]
    }
  };
}
