import {createHmac,timingSafeEqual} from 'node:crypto';

const KEY=/^[a-z0-9][a-z0-9-]{1,90}$/;
const ROLES=new Set(['owner','admin','manager','employee']);
const MAX_TTL_SECONDS=8*60*60;
function fail(code){throw new Error(`skyops_auth_${code}`)}
function b64(value){return Buffer.from(value).toString('base64url')}
function unb64(value){
 try{return Buffer.from(value,'base64url').toString('utf8')}catch{fail('malformed_token')}
}
function secret(value){
 if(typeof value!=='string'||Buffer.byteLength(value)<32)fail('weak_secret');
 return value;
}
function mac(header,payload,key){return createHmac('sha256',key).update(`${header}.${payload}`).digest('base64url')}
function clock(value){
 const at=value instanceof Date?value:new Date(value??Date.now());
 if(!Number.isFinite(at.getTime()))fail('invalid_clock');
 return Math.floor(at.getTime()/1000);
}
function claims(value){
 if(!value||value.v!==1||typeof value.sub!=='string'||value.sub.length<3||value.sub.length>160||
  !KEY.test(value.tenant_key||'')||!ROLES.has(value.role)||
  !Array.isArray(value.facility_keys)||value.facility_keys.length<1||value.facility_keys.length>100||
  value.facility_keys.some(key=>!KEY.test(key))||new Set(value.facility_keys).size!==value.facility_keys.length||
  !Number.isSafeInteger(value.iat)||!Number.isSafeInteger(value.exp)||value.exp<=value.iat||
  value.exp-value.iat>MAX_TTL_SECONDS)fail('invalid_claims');
 return value;
}

export function issueSkyOpsSession({subject,tenant_key,role,facility_keys,secret:signingSecret,
 now=new Date(),ttl_seconds=3600}={}){
 const issued=clock(now);
 if(!Number.isSafeInteger(ttl_seconds)||ttl_seconds<60||ttl_seconds>MAX_TTL_SECONDS)
  fail('invalid_ttl');
 const payload=claims({v:1,sub:subject,tenant_key,role,
  facility_keys:[...(facility_keys||[])].sort(),iat:issued,exp:issued+ttl_seconds});
 const header=b64(JSON.stringify({alg:'HS256',typ:'SKYOPS',v:1}));
 const body=b64(JSON.stringify(payload));
 return `${header}.${body}.${mac(header,body,secret(signingSecret))}`;
}

export function verifySkyOpsSession({token,secret:signingSecret,now=new Date()}={}){
 if(typeof token!=='string'||token.length>4096)fail('malformed_token');
 const parts=token.split('.');
 if(parts.length!==3||parts.some(part=>!part))fail('malformed_token');
 const [header,body,signature]=parts;
 let descriptor,payload;
 try{descriptor=JSON.parse(unb64(header));payload=JSON.parse(unb64(body))}
 catch{fail('malformed_token')}
 if(descriptor?.alg!=='HS256'||descriptor?.typ!=='SKYOPS'||descriptor?.v!==1)
  fail('unsupported_token');
 const expected=Buffer.from(mac(header,body,secret(signingSecret)));
 const supplied=Buffer.from(signature);
 if(expected.length!==supplied.length||!timingSafeEqual(expected,supplied))fail('invalid_signature');
 const checked=claims(payload),at=clock(now);
 if(checked.iat>at+30)fail('issued_in_future');
 if(checked.exp<=at)fail('expired');
 return {active:true,subject:checked.sub,role:checked.role,tenant_key:checked.tenant_key,
  facility_keys:[...checked.facility_keys],issued_at:checked.iat,expires_at:checked.exp};
}
