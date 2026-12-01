import {isIP} from 'node:net';

const BASE_HEADERS=Object.freeze({
 'cache-control':'no-store',
 'content-security-policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
 'referrer-policy':'no-referrer',
 'x-content-type-options':'nosniff',
 'x-frame-options':'DENY'
});
function fail(code){throw new Error(`skyops_security_${code}`)}
function exactOrigin(value){
 let url;
 try{url=new URL(value)}catch{fail('invalid_origin')}
 if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.pathname!=='/'||
  url.search||url.hash||url.origin!==value)fail('invalid_origin');
 return url.origin;
}

export function createSkyOpsRequestGuard({allowedOrigins,windowMs=60000,
 bookingLimit=8,staffLimit=120,clock=()=>Date.now(),rateLimiter}={}){
 if(!Array.isArray(allowedOrigins)||allowedOrigins.length<1)fail('origins_required');
 const origins=new Set(allowedOrigins.map(exactOrigin));
 if(!Number.isSafeInteger(windowMs)||windowMs<1000||windowMs>3600000||
  !Number.isSafeInteger(bookingLimit)||bookingLimit<1||bookingLimit>10000||
  !Number.isSafeInteger(staffLimit)||staffLimit<1||staffLimit>100000)fail('invalid_limits');
 const counters=new Map();
 const limiter=rateLimiter||{
  shared:false,
  consume({scope,clientAddress,bucket,limit,expiresAt,now}){
   const key=`${scope}:${clientAddress}:${bucket}`;
   const count=(counters.get(key)?.count||0)+1;counters.set(key,{count,expiresAt});
   if(counters.size>10000){for(const [item,value] of counters)if(value.expiresAt<=now)counters.delete(item)}
   return {count,limit,expiresAt};
  }
 };
 if(typeof limiter.consume!=='function')fail('rate_limiter_required');
 function inspect({method,path,origin='',clientAddress,routeClass}={}){
  const now=Number(clock());
  if(!Number.isFinite(now)||!isIP(clientAddress||''))return {allowed:false,status:400,code:'invalid_client_context',headers:BASE_HEADERS};
  if(path==='/healthz')return {allowed:true,status:200,code:'health',headers:BASE_HEADERS};
  if(!['booking','staff'].includes(routeClass))return {allowed:false,status:404,code:'unknown_route',headers:BASE_HEADERS};
  if(method==='POST'){
   let normalized;
   try{normalized=exactOrigin(origin)}catch{return {allowed:false,status:403,code:'origin_denied',headers:BASE_HEADERS}}
   if(!origins.has(normalized))return {allowed:false,status:403,code:'origin_denied',headers:BASE_HEADERS};
  }
  const limit=routeClass==='booking'?bookingLimit:staffLimit;
  const bucket=Math.floor(now/windowMs),expiresAt=(bucket+1)*windowMs;
  let count;
  try{count=Number(limiter.consume({scope:routeClass,clientAddress,bucket,limit,expiresAt,now})?.count)}
  catch{return {allowed:false,status:503,code:'rate_limit_unavailable',headers:{...BASE_HEADERS,'retry-after':'1'}}}
  if(!Number.isSafeInteger(count)||count<1)
   return {allowed:false,status:503,code:'rate_limit_unavailable',headers:{...BASE_HEADERS,'retry-after':'1'}};
  if(count>limit){
   const seconds=Math.max(1,Math.ceil(((bucket+1)*windowMs-now)/1000));
   return {allowed:false,status:429,code:'rate_limited',headers:{...BASE_HEADERS,'retry-after':String(seconds)}};
  }
  return {allowed:true,status:200,code:'allowed',headers:{...BASE_HEADERS,...(origin&&origins.has(origin)?{'access-control-allow-origin':origin}:{}),
   'x-ratelimit-limit':String(limit),'x-ratelimit-remaining':String(Math.max(0,limit-count))}};
 }
 return {inspect,rateLimitShared:limiter.shared===true,securityHeaders(){return {...BASE_HEADERS}}};
}
