import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {resolveSkyOpsClientAddress,startSkyOpsEdgeRuntime} from '../systemia/skyops/edge-runtime.mjs';

function request(url,{method='GET',path='/',headers={},body=''}={}){
 const target=new URL(url);
 return new Promise((resolve,reject)=>{
  const req=http.request({host:target.hostname,port:target.port,method,path,headers:{host:'parking.example','x-skyops-client-ip':'203.0.113.7',...headers}},res=>{
   const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:JSON.parse(Buffer.concat(chunks).toString())}));
  });req.once('error',reject);if(body)req.write(body);req.end();
 });
}

test('only an exact trusted proxy can stamp one client address',()=>{
 assert.equal(resolveSkyOpsClientAddress({peerAddress:'::ffff:127.0.0.1',forwardedClient:'203.0.113.7',trustedProxyAddresses:['127.0.0.1']}),'203.0.113.7');
 assert.throws(()=>resolveSkyOpsClientAddress({peerAddress:'198.51.100.1',forwardedClient:'203.0.113.7',trustedProxyAddresses:['127.0.0.1']}),/untrusted_proxy/);
 assert.throws(()=>resolveSkyOpsClientAddress({peerAddress:'127.0.0.1',forwardedClient:'203.0.113.7, 10.0.0.1',trustedProxyAddresses:['127.0.0.1']}),/invalid_forwarded_client/);
});

test('loopback edge ignores browser forwarding headers and bounds bodies',async()=>{
 const seen=[];const service={async handle(input){seen.push(input);return {status:200,headers:{'cache-control':'no-store'},body:{ok:true}}}};
 const runtime=await startSkyOpsEdgeRuntime({service,publicOrigin:'https://parking.example',trustedProxyAddresses:['127.0.0.1'],maxBodyBytes:1024});
 try{
  const good=await request(runtime.url,{path:'/healthz',headers:{'x-forwarded-for':'192.0.2.99'}});
  assert.equal(good.status,200);assert.equal(seen[0].clientAddress,'203.0.113.7');
  assert.equal(Object.hasOwn(seen[0].headers,'x-forwarded-for'),false);
  assert.equal((await request(runtime.url,{path:'/healthz',headers:{host:'evil.example'}})).status,404);
  assert.equal((await request(runtime.url,{method:'POST',path:'/v1/book',headers:{'content-length':'2048'},body:'x'.repeat(2048)})).status,413);
  assert.equal(runtime.edge.externalTlsVerified,false);
 }finally{await runtime.close()}
});

test('overload is rejected before service work and capacity recovers',async()=>{
 let release,arrive;const held=new Promise(ok=>{release=ok}),entered=new Promise(ok=>{arrive=ok});let calls=0;
 const service={async handle(){calls++;if(calls===1){arrive();await held}return {status:200,headers:{},body:{ok:true}}}};
 const runtime=await startSkyOpsEdgeRuntime({service,publicOrigin:'https://parking.example',trustedProxyAddresses:['127.0.0.1'],maxActiveRequests:1});
 try{
  const first=request(runtime.url,{path:'/held'});await entered;
  const busy=await request(runtime.url,{path:'/busy'});assert.equal(busy.status,503);assert.equal(busy.body.error,'edge_busy');assert.equal(calls,1);
  release();assert.equal((await first).status,200);
  assert.equal((await request(runtime.url,{path:'/recovered'})).status,200);assert.equal(calls,2);
 }finally{release();await runtime.close()}
});
