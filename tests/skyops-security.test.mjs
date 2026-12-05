import test from 'node:test';
import assert from 'node:assert/strict';
import {createSkyOpsRequestGuard} from '../systemia/skyops/security.mjs';

test('exact origin is required for booking and security headers are always present',()=>{
 const guard=createSkyOpsRequestGuard({allowedOrigins:['https://parking.example'],clock:()=>10000});
 const base={method:'POST',path:'/v1/book',clientAddress:'203.0.113.4',routeClass:'booking'};
 assert.equal(guard.inspect({...base,origin:''}).status,403);
 assert.equal(guard.inspect({...base,origin:'https://evil.example'}).status,403);
 const allowed=guard.inspect({...base,origin:'https://parking.example'});
 assert.equal(allowed.allowed,true);assert.equal(allowed.headers['access-control-allow-origin'],'https://parking.example');
 assert.equal(allowed.headers['x-content-type-options'],'nosniff');
 assert.equal(allowed.headers['cache-control'],'no-store');
});

test('trusted client address, not forwarding headers, is the rate-limit identity',()=>{
 let now=10000;
 const guard=createSkyOpsRequestGuard({allowedOrigins:['https://parking.example'],bookingLimit:2,
  windowMs:60000,clock:()=>now});
 const request={method:'POST',path:'/v1/book',origin:'https://parking.example',
  clientAddress:'203.0.113.4',routeClass:'booking',headers:{'x-forwarded-for':'198.51.100.7'}};
 assert.equal(guard.inspect(request).allowed,true);
 assert.equal(guard.inspect({...request,headers:{'x-forwarded-for':'192.0.2.9'}}).allowed,true);
 const limited=guard.inspect({...request,headers:{'x-forwarded-for':'10.0.0.1'}});
 assert.equal(limited.status,429);assert.equal(limited.headers['retry-after'],'50');
 now=70000;assert.equal(guard.inspect(request).allowed,true);
});

test('booking and staff limits are isolated and invalid client context fails closed',()=>{
 const guard=createSkyOpsRequestGuard({allowedOrigins:['https://parking.example'],bookingLimit:1,staffLimit:2,clock:()=>10000});
 const common={path:'/v1/x',clientAddress:'203.0.113.4'};
 assert.equal(guard.inspect({...common,method:'POST',origin:'https://parking.example',routeClass:'booking'}).allowed,true);
 assert.equal(guard.inspect({...common,method:'POST',origin:'https://parking.example',routeClass:'booking'}).status,429);
 assert.equal(guard.inspect({...common,method:'GET',routeClass:'staff'}).allowed,true);
 assert.equal(guard.inspect({...common,method:'GET',routeClass:'staff'}).allowed,true);
 assert.equal(guard.inspect({...common,method:'GET',routeClass:'staff'}).status,429);
 assert.equal(guard.inspect({...common,clientAddress:'not-an-ip',method:'GET',routeClass:'staff'}).status,400);
});
