import http from 'node:http';
import {isIP} from 'node:net';

const EDGE_HEADERS=Object.freeze({'cache-control':'no-store','content-security-policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",'referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-frame-options':'DENY'});
const RESPONSE_HEADERS=new Set([...Object.keys(EDGE_HEADERS),'content-type','access-control-allow-origin','retry-after','x-ratelimit-limit','x-ratelimit-remaining']);
function fail(code){throw new Error(`skyops_edge_${code}`)}
function ip(value){
 const raw=String(value||'');
 const normalized=raw.startsWith('::ffff:')&&isIP(raw.slice(7))===4?raw.slice(7):raw;
 if(!isIP(normalized))fail('invalid_ip');
 return normalized;
}
function origin(value){
 let parsed;try{parsed=new URL(value)}catch{fail('invalid_public_origin')}
 if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.pathname!=='/'||parsed.search||parsed.hash||parsed.origin!==value)
  fail('invalid_public_origin');
 return parsed;
}
export function resolveSkyOpsClientAddress({peerAddress,forwardedClient,trustedProxyAddresses}={}){
 if(!Array.isArray(trustedProxyAddresses)||!trustedProxyAddresses.length)fail('trusted_proxy_required');
 const trusted=new Set(trustedProxyAddresses.map(ip)),peer=ip(peerAddress);
 if(!trusted.has(peer))fail('untrusted_proxy');
 if(typeof forwardedClient!=='string'||forwardedClient!==forwardedClient.trim()||forwardedClient.includes(','))
  fail('invalid_forwarded_client');
 return ip(forwardedClient);
}
function send(res,status,body,headers={}){
 const raw=Buffer.from(JSON.stringify(body));
 res.writeHead(status,{...EDGE_HEADERS,...headers,'content-type':'application/json; charset=utf-8','content-length':raw.length});res.end(raw);
}
async function readBody(req,maxBodyBytes){
 const declared=req.headers['content-length'];
 if(declared!==undefined&&(!/^\d+$/.test(declared)||Number(declared)>maxBodyBytes))fail('body_too_large');
 let bytes=0,chunks=[];
 for await(const chunk of req){bytes+=chunk.length;if(bytes>maxBodyBytes)fail('body_too_large');chunks.push(chunk)}
 return Buffer.concat(chunks,bytes).toString('utf8');
}
export function createSkyOpsEdgeHandler({service,publicOrigin,trustedProxyAddresses,
 maxActiveRequests=32,maxBodyBytes=16*1024}={}){
 if(!service||typeof service.handle!=='function')fail('service_required');
 const expected=origin(publicOrigin);
 if(!Array.isArray(trustedProxyAddresses)||!trustedProxyAddresses.length)fail('trusted_proxy_required');
 trustedProxyAddresses=trustedProxyAddresses.map(ip);
 if(!Number.isSafeInteger(maxActiveRequests)||maxActiveRequests<1||maxActiveRequests>1000)fail('invalid_active_limit');
 if(!Number.isSafeInteger(maxBodyBytes)||maxBodyBytes<1024||maxBodyBytes>1024*1024)fail('invalid_body_limit');
 let active=0;
 async function handle(req,res){
  if(String(req.headers.host||'')!==expected.host){send(res,404,{error:'not_found'});return}
  let clientAddress;
  try{clientAddress=resolveSkyOpsClientAddress({peerAddress:req.socket.remoteAddress,
   forwardedClient:req.headers['x-skyops-client-ip'],trustedProxyAddresses})}
  catch{send(res,400,{error:'invalid_proxy_context'});return}
  if(active>=maxActiveRequests){send(res,503,{error:'edge_busy'},{'retry-after':'1'});return}
  active++;
  try{
   const body=await readBody(req,maxBodyBytes);
   const headers={};
   for(const name of ['authorization','content-type','origin'])if(typeof req.headers[name]==='string')headers[name]=req.headers[name];
   const answer=await service.handle({method:req.method,path:req.url,headers,body,clientAddress});
   const safe={};for(const [name,value] of Object.entries(answer?.headers||{}))if(RESPONSE_HEADERS.has(name)&&typeof value==='string')safe[name]=value;
   const status=Number(answer?.status);
   send(res,Number.isInteger(status)&&status>=100&&status<=599?status:500,answer?.body||{error:'request_failed'},safe);
  }catch(error){send(res,String(error?.message)==='skyops_edge_body_too_large'?413:500,{error:String(error?.message)==='skyops_edge_body_too_large'?'request_too_large':'edge_request_failed'});}
  finally{active--}
 }
 return {handle,get activeRequests(){return active},externalTlsVerified:false};
}
export async function startSkyOpsEdgeRuntime({host='127.0.0.1',port=0,...options}={}){
 if(!['127.0.0.1','::1'].includes(host))fail('loopback_required');
 const edge=createSkyOpsEdgeHandler(options),server=http.createServer(edge.handle);
 server.requestTimeout=15000;server.headersTimeout=10000;server.keepAliveTimeout=5000;server.maxRequestsPerSocket=100;
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve)});
 const address=server.address();
 return {url:`http://${host==='::1'?'[::1]':host}:${address.port}`,edge,
  close:()=>new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()))};
}
