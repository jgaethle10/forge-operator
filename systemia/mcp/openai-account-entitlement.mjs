// Source-only account adapter. No OAuth issuer, public registration, grant issuance,
// checkout, wallet top-up, or execution. Bind only from a trusted verified OAuth transport.
import {EvercraftIdentity} from '../identity/identity.mjs';
import {EvercraftPassport} from '../passport/passport.mjs';
import {EvercraftMeter} from '../meter/meter.mjs';

export const INSPECTION_ACCESS=Object.freeze({
 product:'website-audit',scope:'website.inspect',metric:'website_inspections',
 oauth_scope:'evercraft.website.inspect'
});
const audience='https://fabric.systemiacommandcenters.com/mcp/openai';
const response=state=>({state,feature:'website_inspection',execution_authorized:false,
 purchase_initiated:false,usage_consumed:false});
export function createOpenAiInspectionAccess({identity,passport,meter,verifyAccessToken}={}){
 if(!(identity instanceof EvercraftIdentity)||!(passport instanceof EvercraftPassport)||
    !(meter instanceof EvercraftMeter)||typeof verifyAccessToken!=='function')
  throw Error('trusted_identity_passport_meter_and_oauth_verifier_required');
 // token comes from the HTTP authorization header, never from model tool arguments.
 return async function checkExistingInspectionAccess({accessToken}={}){
  if(typeof accessToken!=='string'||!accessToken||accessToken.length>8192)
   return response('authentication_required');
  try{
   const verified=await verifyAccessToken(accessToken,{audience,scope:INSPECTION_ACCESS.oauth_scope});
   const now=Date.now();
   if(!verified||verified.audience!==audience||!Array.isArray(verified.scopes)||
      !verified.scopes.includes(INSPECTION_ACCESS.oauth_scope)||
      typeof verified.subject_ref!=='string'||!verified.subject_ref||
      typeof verified.session_id!=='string'||!verified.session_id||
      !Number.isFinite(Date.parse(verified.issued_at))||Date.parse(verified.issued_at)>now||
      !(Date.parse(verified.expires_at)>now))
    return response('authentication_required');
   const subject=identity.getSubject(verified.subject_ref);
   if(subject?.status!=='active'||identity.assertSessionActive(verified).active!==true)
    return response('authentication_required');
   const {product,scope,metric}=INSPECTION_ACCESS;
   // Only an unbound feature grant permits the general feature status check.
   // Exact resource access is still independently required before any execution.
   const decision=passport.authorize({subject_ref:verified.subject_ref,product,scope});
   if(decision.decision!=='allow')return response('feature_unavailable');
   const grant=passport.getGrantState(decision.grant_id);
   if(!grant.active||grant.subject_ref!==verified.subject_ref||
      !grant.scopes.includes(scope)||grant.resource_refs.length!==0)
    return response('feature_unavailable');
   const quote=meter.quoteAuthorization({subject_ref:verified.subject_ref,product,metric,quantity:1});
   if(quote.state!=='authorized_capacity_available')return response('feature_unavailable');
   // Do not reveal identity records, credential hashes, internal grant identifiers,
   // balances, pricing, checkout links, or a permit to execute.
   return response('existing_access_available');
  }catch{return response('authentication_required')}
 };
}
