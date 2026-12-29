// Review-only admission contract. Not an OAuth issuer, token verifier, MCP route, or deployment.
// Dependencies must be trusted server-side implementations; no MCP caller supplies them.
export function createStatusAdmission({issuer,resource,clientId,issuerSubject,ownerSubjectRef,nodeId,verifyAccessToken,resolveOwnerSession,identity,passport,clock=()=>Date.now()}={}) {
 const scope="remote_operator.remote_operator_status",product="evercraft.remote-operator";
 const deny=()=>{throw Error("remote_operator_status_denied")};
 const str=v=>typeof v==="string"&&v.length>0&&v.length<=2048&&v===v.trim();
 // Conservative canonical HTTPS identifiers; no userinfo, query or fragment.
 const https=v=>typeof v==="string"&&/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?(?:\/[A-Za-z0-9._~/-]*)?$/.test(v);
 if(![issuer,resource,clientId,issuerSubject,ownerSubjectRef,nodeId].every(str)||!https(issuer)||!https(resource)||!/^[A-Za-z0-9._-]{1,128}$/.test(nodeId)||typeof verifyAccessToken!=="function"||typeof resolveOwnerSession!=="function"||typeof identity?.getSubject!=="function"||typeof identity?.assertSessionActive!=="function"||typeof passport?.authorize!=="function"||typeof clock!=="function")throw Error("remote_operator_status_config_invalid");
 return async ({authorization,tool,arguments:args}={})=>{
  try{
   if(tool!=="remote_operator_status"||!args||Object.getPrototypeOf(args)!==Object.prototype||Reflect.ownKeys(args).length!==0)deny();
   if(typeof authorization!=="string"||authorization.length>16384||!/^Bearer [A-Za-z0-9._~+/-]+=*$/.test(authorization))deny();
   const now=clock(),secs=Math.floor(now/1000);if(!Number.isFinite(now))deny();
   // Trusted server-side verifier must cryptographically verify or introspect token.
   // Never supply unverified decoded claims here.
   const c=await verifyAccessToken(authorization.slice(7),{issuer,resource,clientId});
   if(!c||c.iss!==issuer||c.sub!==issuerSubject||c.client_id!==clientId||!(c.aud===resource||(Array.isArray(c.aud)&&c.aud.length===1&&c.aud[0]===resource))||c.scope!==scope||!Number.isSafeInteger(c.exp)||c.exp<=secs||!Number.isSafeInteger(c.iat)||c.iat>secs||(c.nbf!==undefined&&(!Number.isSafeInteger(c.nbf)||c.nbf>secs)))deny();
   // Trusted session lookup, never an MCP argument. It must bind the verified
   // token to its own live session, not substitute an unrelated owner session.
   const s=await resolveOwnerSession(c,{issuer,issuerSubject,clientId});
   if(!s||s.subject_ref!==ownerSubjectRef||!str(s.session_id)||!Number.isFinite(Date.parse(s.issued_at))||Date.parse(s.issued_at)>now||!Number.isFinite(Date.parse(s.expires_at))||Date.parse(s.expires_at)<=now)deny();
   if((await identity.getSubject(ownerSubjectRef))?.status!=="active")deny();
   const active=await identity.assertSessionActive(s);
   if(active?.active!==true||active.subject_ref!==ownerSubjectRef||active.session_id!==s.session_id)deny();
   const resource_ref="node:"+nodeId;
   const d=await passport.authorize({subject_ref:ownerSubjectRef,product,scope,resource_ref,at:new Date(now).toISOString()});
   if(d?.decision!=="allow"||d.subject_ref!==ownerSubjectRef||d.product!==product||d.scope!==scope||d.resource_ref!==resource_ref||!str(d.grant_id)||d.mutation_performed!==false)deny();
   return Object.freeze({admitted:true,tool,subject_ref:ownerSubjectRef,node_id:nodeId,grant_id:d.grant_id,execution_authorized:false,mutation_authorized:false});
  }catch{deny()}
 };
}
