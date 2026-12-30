// Review-only admission contract. Not an OAuth issuer, token verifier, MCP route, or deployment.
// Dependencies must be trusted server-side implementations; no MCP caller supplies them.
export function createStatusAdmission({issuer,resource,clientId,issuerSubject,ownerSubjectRef,nodeId,verifyAccessToken,resolveOwnerSession,identity,passport,clock=()=>Date.now()}={}) {
 const scope="remote_operator.remote_operator_status",product="evercraft.remote-operator",deny=()=>{throw Error("remote_operator_status_denied")};
 const str=v=>typeof v==="string"&&v.length>0&&v.length<=2048&&v===v.trim();
 const https=v=>typeof v==="string"&&/^https:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?(?:\/[A-Za-z0-9._~/-]*)?$/.test(v);
 if(![issuer,resource,clientId,issuerSubject,ownerSubjectRef,nodeId].every(str)||!https(issuer)||!https(resource)||!/^[A-Za-z0-9._-]{1,128}$/.test(nodeId)||typeof verifyAccessToken!=="function"||typeof resolveOwnerSession!=="function"||typeof identity?.getSubject!=="function"||typeof identity?.assertSessionActive!=="function"||typeof passport?.authorize!=="function"||typeof passport?.getSubjectPassport!=="function"||typeof clock!=="function")throw Error("remote_operator_status_config_invalid");
 const one=(a,v)=>Array.isArray(a)&&a.length===1&&a[0]===v;
 return async ({authorization,tool,arguments:args}={})=>{
  try{
   if(tool!=="remote_operator_status"||!args||Object.getPrototypeOf(args)!==Object.prototype||Reflect.ownKeys(args).length!==0)deny();
   if(typeof authorization!=="string"||authorization.length>16384||!/^Bearer [A-Za-z0-9._~+/-]+=*$/.test(authorization))deny();
   // Trusted verifier MUST authenticate the token and normalize its server-side
   // session binding to session_id. This is not a standard OAuth claim.
   // It must never be copied from an unverified token or MCP argument.
   const c=await verifyAccessToken(authorization.slice(7),{issuer,resource,clientId});
   if(!c||c.iss!==issuer||c.sub!==issuerSubject||c.client_id!==clientId||!(c.aud===resource||one(c.aud,resource))||c.scope!==scope||!str(c.session_id)||!Number.isSafeInteger(c.exp)||!Number.isSafeInteger(c.iat)||(c.nbf!==undefined&&!Number.isSafeInteger(c.nbf)))deny();
   const s=await resolveOwnerSession(c,{issuer,issuerSubject,clientId});
   if(!s||s.subject_ref!==ownerSubjectRef||s.session_id!==c.session_id||!Number.isFinite(Date.parse(s.issued_at))||!Number.isFinite(Date.parse(s.expires_at)))deny();
   let last=-Infinity;
   const fresh=()=>{
    const now=clock(),secs=Math.floor(now/1000);
    if(!Number.isFinite(now)||now<last||c.exp<=secs||c.iat>secs||(c.nbf!==undefined&&c.nbf>secs)||Date.parse(s.issued_at)>now||Date.parse(s.expires_at)<=now)deny();
    last=now;return new Date(now).toISOString();
   };
   fresh();
   if((await identity.getSubject(ownerSubjectRef))?.status!=="active")deny();
   const active=await identity.assertSessionActive(s);
   if(active?.active!==true||active.subject_ref!==ownerSubjectRef||active.session_id!==s.session_id)deny();
   const resource_ref="node:"+nodeId,at=fresh();
   const d=await passport.authorize({subject_ref:ownerSubjectRef,product,scope,resource_ref,at});
   if(d?.decision!=="allow"||d.subject_ref!==ownerSubjectRef||d.product!==product||d.scope!==scope||d.resource_ref!==resource_ref||!str(d.grant_id)||d.mutation_performed!==false||d.evaluated_at!==at)deny();
   // authorize echoes the requested scope and resource, even for broad grants.
   // Independently inspect the selected grant itself, fail closed on ambiguity.
   const checkedAt=fresh();
   const view=await passport.getSubjectPassport(ownerSubjectRef,{at:checkedAt});
   const grants=view?.grants?.filter(g=>g.grant_id===d.grant_id);
   if(view?.subject_ref!==ownerSubjectRef||view.observed_at!==checkedAt||grants?.length!==1)deny();
   const g=grants[0];
   if(g.active!==true||g.product!==product||!one(g.scopes,scope)||!one(g.resource_refs,resource_ref)||!Number.isFinite(Date.parse(g.starts_at))||!Number.isFinite(Date.parse(g.ends_at)))deny();
   const finalTime=Date.parse(fresh());
   if(finalTime<Date.parse(g.starts_at)||finalTime>=Date.parse(g.ends_at))deny();
   // No dispatch here. A future route must revalidate at use, and must not
   // treat this decision as a durable bearer permit or revocation guarantee.
   return Object.freeze({admitted:true,tool,subject_ref:ownerSubjectRef,node_id:nodeId,grant_id:d.grant_id,session_id:c.session_id,execution_authorized:false,mutation_authorized:false});
  }catch{deny()}
 };
}
