import {createHash} from 'node:crypto';
import {verifyEvercraftSession} from '../evercraft-home/identity.mjs';

// RFC 7662 resource-server adapter for a preexisting, independently approved
// issuer. This is not an issuer, token minting service, or deployed route.
// Requires a provider profile that explicitly distinguishes access tokens and
// returns the claims below, plus a trusted local token-to-session association.
const SCOPE='remote_operator.remote_operator_status';
const deny=()=>{throw Error('remote_operator_status_denied')};
const nonempty=v=>typeof v==='string'&&v.length>0&&v.length<=2048&&v===v.trim();
const hash=v=>'sha256:'+createHash('sha256').update(v,'utf8').digest('hex');
function https(value){
  const u=new URL(value);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.href!==value)
    throw Error('status_introspection_config_invalid');
  return u;
}
async function boundedJson(response){
  if(response?.status!==200||
      !/^application\/json(?:\s*;|$)/i.test(response.headers?.get('content-type')||'')||
      !response.body?.getReader)deny();
  const reader=response.body.getReader();
  let size=0;const chunks=[];
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      size+=value.byteLength;
      if(size>32768){await reader.cancel();deny()}
      chunks.push(Buffer.from(value));
    }
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  }finally{reader.releaseLock()}
}
export function createStatusIntrospectionBinding({
  issuer,resource,clientId,issuerSubject,ownerSubjectRef,
  introspectionEndpoint,introspectionAuthorization,lookupAssociation,
  sessionKeyring,fetchImpl=fetch,clock=Date.now,
}={}){
  const i=https(issuer),r=https(resource),e=https(introspectionEndpoint);
  if(e.origin!==i.origin||e.href===i.href||
      ![clientId,issuerSubject,ownerSubjectRef].every(nonempty)||
      typeof introspectionAuthorization!=='string'||
      introspectionAuthorization.length>8192||
      !/^(?:Basic [A-Za-z0-9+/]+={0,2}|Bearer [A-Za-z0-9._~+/-]+=*)$/.test(introspectionAuthorization)||
      typeof lookupAssociation!=='function'||typeof fetchImpl!=='function'||
      typeof clock!=='function'||!sessionKeyring)
    throw Error('status_introspection_config_invalid');
  // Capability-local cache of verified claim object -> verified signed session.
  // WeakMap keys are never supplied by the MCP caller. Each new admission
  // performs new introspection and a new association lookup; no token cache.
  const sessions=new WeakMap();
  async function verifyAccessToken(token,expected){
    try{
      if(typeof token!=='string'||token.length>16384||
          !/^[A-Za-z0-9._~+/-]+=*$/.test(token)||
          introspectionAuthorization==='Bearer '+token||
          expected?.issuer!==issuer||expected?.resource!==resource||
          expected?.clientId!==clientId)deny();
      const response=await fetchImpl(e.href,{
        method:'POST',redirect:'error',cache:'no-store',
        signal:AbortSignal.timeout(5000),
        headers:{authorization:introspectionAuthorization,
          accept:'application/json','content-type':'application/x-www-form-urlencoded'},
        body:new URLSearchParams({token,token_type_hint:'access_token'}).toString(),
      });
      const c=await boundedJson(response);
      const instant=clock(),sec=Math.floor(instant/1000);
      // token_use is a deliberately required provider-profile extension;
      // token_type_hint alone is not evidence that this is an access token.
      if(!Number.isFinite(instant)||c?.active!==true||c.token_use!=='access'||
          c.iss!==issuer||c.sub!==issuerSubject||c.client_id!==clientId||
          !(c.aud===r.href||(Array.isArray(c.aud)&&c.aud.length===1&&c.aud[0]===r.href))||
          c.scope!==SCOPE||!Number.isSafeInteger(c.iat)||c.iat>sec||
          !Number.isSafeInteger(c.exp)||c.exp<=sec||
          (c.nbf!==undefined&&(!Number.isSafeInteger(c.nbf)||c.nbf>sec)))deny();
      const tokenDigest=hash(token);
      // The owner-authorized association is obtained only from protected
      // server state, not from introspection extensions or request arguments.
      const a=await lookupAssociation({token_sha256:tokenDigest,issuer,
        resource,client_id:clientId,issuer_subject:issuerSubject});
      if(!a||a.active!==true||a.token_sha256!==tokenDigest||
          a.issuer!==issuer||a.resource!==resource||a.client_id!==clientId||
          a.issuer_subject!==issuerSubject||a.owner_subject_ref!==ownerSubjectRef||
          !nonempty(a.session_id)||typeof a.signed_session!=='string')deny();
      const observed=clock();
      if(!Number.isFinite(observed)||observed<instant||c.exp<=Math.floor(observed/1000))deny();
      const s=verifyEvercraftSession(a.signed_session,sessionKeyring,{now:new Date(observed)});
      if(s.subject_ref!==ownerSubjectRef||s.session_id!==a.session_id||
          Date.parse(s.issued_at)>observed)deny();
      const normalized=Object.freeze({iss:c.iss,sub:c.sub,client_id:c.client_id,
        aud:r.href,scope:c.scope,iat:c.iat,exp:c.exp,
        ...(c.nbf===undefined?{}:{nbf:c.nbf}),session_id:s.session_id});
      sessions.set(normalized,Object.freeze(s));
      return normalized;
    }catch{deny()}
  }
  async function resolveOwnerSession(claims,expected){
    const s=sessions.get(claims);
    // One use, and no lookup fallback for a copied/substituted claims object.
    sessions.delete(claims);
    if(!s||expected?.issuer!==issuer||expected?.issuerSubject!==issuerSubject||
        expected?.clientId!==clientId)deny();
    return s;
  }
  return Object.freeze({verifyAccessToken,resolveOwnerSession});
}
