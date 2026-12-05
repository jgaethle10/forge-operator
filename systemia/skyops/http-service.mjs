import {verifySkyOpsSession} from './auth.mjs';

const KEY='([a-z0-9][a-z0-9-]{1,90})';
const BOOKING=new RegExp(`^/v1/tenants/${KEY}/facilities/${KEY}/reservations$`);
const AUDIT=new RegExp(`^/v1/tenants/${KEY}/facilities/${KEY}/audit$`);
const MAX_BODY=16*1024;
function response(status,body,headers={}){return {status,headers:{'content-type':'application/json; charset=utf-8',...headers},body}}
function bearer(headers={}){
 const raw=headers.authorization||headers.Authorization||'';
 const match=/^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(raw);
 if(!match)throw new Error('skyops_http_auth_required');
 return match[1];
}
function payload(body){
 if(typeof body!=='string'||Buffer.byteLength(body)>MAX_BODY)throw new Error('skyops_http_invalid_body');
 let value;
 try{value=JSON.parse(body)}catch{throw new Error('skyops_http_invalid_json')}
 if(!value||Array.isArray(value)||typeof value!=='object')throw new Error('skyops_http_invalid_json');
 return value;
}
function safeError(error,headers={}){
 const code=String(error?.message||'');
 if(code==='skyops_http_auth_required'||code.startsWith('skyops_auth_')||
  code==='skyops_store_access_denied')return response(401,{error:'unauthorized'},headers);
 if(code.startsWith('skyops_invalid_')||code.startsWith('skyops_store_invalid_')||
  code.startsWith('skyops_http_invalid_'))return response(400,{error:'invalid_request'},headers);
 if(code==='skyops_store_facility_unavailable')return response(404,{error:'facility_unavailable'},headers);
 return response(500,{error:'request_failed'},headers);
}

export function createSkyOpsHttpService({store,sessionSecret,requestGuard,now=()=>new Date()}={}){
 if(!store||typeof store.createReservation!=='function'||typeof store.listReservations!=='function')
  throw new TypeError('skyops_http_store_required');
 if(typeof sessionSecret!=='string'||Buffer.byteLength(sessionSecret)<32)
  throw new TypeError('skyops_http_session_secret_required');
 if(!requestGuard||typeof requestGuard.inspect!=='function'||typeof requestGuard.securityHeaders!=='function')
  throw new TypeError('skyops_http_request_guard_required');
 return {
  async handle({method,path,headers={},body='',clientAddress}={}){
   let securityHeaders=requestGuard.securityHeaders();
   try{
    const routeClass=path==='/healthz'?'health':method==='POST'?'booking':'staff';
    const guarded=requestGuard.inspect({method,path,origin:headers.origin||headers.Origin||'',clientAddress,routeClass});
    securityHeaders=guarded.headers;
    if(!guarded.allowed)return response(guarded.status,{error:guarded.code},guarded.headers);
    if(method==='GET'&&path==='/healthz')return response(200,{status:'ok',product:'skyops-parking',production_ready:false},guarded.headers);
    let match=BOOKING.exec(path||'');
    if(match&&method==='POST'){
     const contentType=String(headers['content-type']||headers['Content-Type']||'').split(';')[0].trim().toLowerCase();
     if(contentType!=='application/json')return response(415,{error:'application_json_required'},guarded.headers);
     const result=store.createReservation({tenant_key:match[1],facility_key:match[2],request:payload(body)});
     if(!result.accepted)return response(409,{error:result.reason,availability:result.availability},guarded.headers);
     return response(result.duplicate?200:201,{reservation:result.reservation,duplicate:result.duplicate},guarded.headers);
    }
    if(match&&method==='GET'){
     const actor=verifySkyOpsSession({token:bearer(headers),secret:sessionSecret,now:now()});
     return response(200,{reservations:store.listReservations({actor,tenant_key:match[1],facility_key:match[2]})},guarded.headers);
    }
    match=AUDIT.exec(path||'');
    if(match&&method==='GET'){
     const actor=verifySkyOpsSession({token:bearer(headers),secret:sessionSecret,now:now()});
     return response(200,{events:store.listAudit({actor,tenant_key:match[1],facility_key:match[2]})},guarded.headers);
    }
    return response(404,{error:'not_found'},guarded.headers);
   }catch(error){return safeError(error,securityHeaders)}
  }
 };
}
