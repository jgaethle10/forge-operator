import {createHash} from 'node:crypto';

// Offline pre-write fence for one logical package, one destination, one post.
// Trusted current pointer, durable claims, authority and readback must come
// from owner infrastructure. No provider mutation or authority is issued here.
const hex=/^[0-9a-f]{64}$/;
const id=/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const page=/^[1-9][0-9]{5,31}$/;
const digest=s=>createHash('sha256').update(s).digest('hex');
const valid=p=>p&&id.test(p.packageId??'')&&page.test(p.pageId??'')&&
 Number.isSafeInteger(p.revision)&&p.revision>0&&
 typeof p.caption==='string'&&p.caption.trim()&&p.caption.length<=5000&&
 Array.isArray(p.mediaSha256)&&p.mediaSha256.length>0&&p.mediaSha256.length<=10&&
 p.mediaSha256.every(x=>typeof x==='string'&&hex.test(x))&&
 new Set(p.mediaSha256).size===p.mediaSha256.length;
export function publicationIdentity(p){
 if(!valid(p))throw Error('invalid_release_package');
 return {key:digest(JSON.stringify(['facebook-page',p.pageId,p.packageId])),
  revision:p.revision,captionSha256:digest(p.caption),
  payloadSha256:digest(JSON.stringify([p.caption,p.mediaSha256]))};
}
const same=(a,b)=>a&&b&&a.key===b.key&&a.revision===b.revision&&
 a.captionSha256===b.captionSha256&&a.payloadSha256===b.payloadSha256;
const hold=(reason,key=null)=>({state:'HOLD',reason,key,providerWriteAllowed:false});
export function assessPackageBeforeWrite(p,context={}){
 let identity;
 try{identity=publicationIdentity(p);}catch{return hold('invalid_package');}
 const {key}=identity;
 // Prior claims are looked up by stable key, never by revision.
 if(context.ledgerCoverageVerified!==true)return hold('ledger_coverage_unverified',key);
 const prior=context.priorClaim;
 if(prior!==null){
  if(!prior||prior.key!==key)return hold('ledger_claim_unverified',key);
  if(prior.state==='published')return hold('already_published',key);
  return hold('prior_attempt_reconcile',key);
 }
 if(!same(identity,context.currentApproved))return hold('stale_or_unapproved_revision',key);
 if(!same(identity,context.reviewedBytes))return hold('reviewed_bytes_mismatch',key);
 if(context.pageIdentityVerified!==true||context.authorizedPageId!==p.pageId||
    !same(identity,context.scopedAuthority))return hold('scope_unverified',key);
 // Ready for atomic claim, not a permission to POST. The owner must serialize
 // current-pointer check + durable claim under a common lock across workers.
 return {state:'READY_FOR_ATOMIC_CLAIM',identity,providerWriteAllowed:false};
}
export function assessPackageReadback(p,claim,readback){
 let identity;try{identity=publicationIdentity(p);}catch{return hold('invalid_package');}
 if(!same(identity,claim)||claim.state!=='attempt_started')return hold('claim_mismatch',identity.key);
 if(!readback||readback.independentlyVerified!==true||readback.pageId!==p.pageId||
    typeof readback.postId!=='string'||!page.test(readback.postId)||
    readback.caption!==p.caption||!Array.isArray(readback.mediaSha256)||
    JSON.stringify(readback.mediaSha256)!==JSON.stringify(p.mediaSha256))
  return hold('provider_readback_incomplete_or_mismatch',identity.key);
 let u;try{u=new URL(readback.permalink);}catch{return hold('permalink_invalid',identity.key);}
 if(u.protocol!=='https:'||u.hostname!=='www.facebook.com'||u.username||u.password||u.port||
    u.pathname!=='/'+p.pageId+'/posts/'+readback.postId||u.search||u.hash)
  return hold('permalink_invalid',identity.key);
 return {state:'VERIFIED_RECEIPT_CANDIDATE',identity,postId:readback.postId,
  permalink:readback.permalink,providerWriteAllowed:false};
}
