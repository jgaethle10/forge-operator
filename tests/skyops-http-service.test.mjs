import test from 'node:test';
import assert from 'node:assert/strict';
import {openSkyOpsStore} from '../systemia/skyops/store.mjs';
import {createSkyOpsHttpService} from '../systemia/skyops/http-service.mjs';
import {issueSkyOpsSession} from '../systemia/skyops/auth.mjs';
import {createSkyOpsRequestGuard} from '../systemia/skyops/security.mjs';

const key='skyops-http-test-secret-at-least-thirty-two-bytes';
const at=new Date('2026-11-30T08:00:00Z');
const path='/v1/tenants/operator-one/facilities/sea-lot/reservations';
const request={idempotency_key:'web:checkout:http-0001',customer_ref:'customer_ref_http_001',
 arrival_at:'2026-12-01T18:00:00Z',departure_at:'2026-12-02T18:00:00Z',
 requested_at:'2026-11-30T08:00:00Z'};
function setup(){
 const store=openSkyOpsStore({databasePath:':memory:'});
 store.configureFacility({tenant_key:'operator-one',facility_key:'sea-lot',capacity:1,
  timezone:'America/Los_Angeles',rate_cents_per_day:1299,access_fee_cents:0,
  tax_basis_points:0,created_at:at.toISOString()});
 const guard=createSkyOpsRequestGuard({allowedOrigins:['https://parking.example'],clock:()=>at.getTime()});
 const service=createSkyOpsHttpService({store,sessionSecret:key,requestGuard:guard,now:()=>at});
 return {store,service};
}

test('public JSON booking returns 201 then an idempotent 200 retry',async()=>{
 const {store,service}=setup();
 try{
  const first=await service.handle({method:'POST',path,clientAddress:'203.0.113.10',headers:{'content-type':'application/json',origin:'https://parking.example'},body:JSON.stringify(request)});
  assert.equal(first.status,201);assert.equal(first.body.duplicate,false);
  const retry=await service.handle({method:'POST',path,clientAddress:'203.0.113.10',headers:{'content-type':'application/json; charset=utf-8',origin:'https://parking.example'},body:JSON.stringify(request)});
  assert.equal(retry.status,200);assert.equal(retry.body.duplicate,true);
 }finally{store.close()}
});

test('sold-out booking returns a bounded 409 without internal details',async()=>{
 const {store,service}=setup();
 try{
  await service.handle({method:'POST',path,clientAddress:'203.0.113.10',headers:{'content-type':'application/json',origin:'https://parking.example'},body:JSON.stringify(request)});
  const sold=await service.handle({method:'POST',path,clientAddress:'203.0.113.10',headers:{'content-type':'application/json',origin:'https://parking.example'},
   body:JSON.stringify({...request,idempotency_key:'web:checkout:http-0002',customer_ref:'customer_ref_http_002'})});
  assert.equal(sold.status,409);assert.deepEqual(sold.body.availability,{capacity:1,occupied:1,remaining:0});
  assert.ok(!JSON.stringify(sold).includes('sqlite'));
 }finally{store.close()}
});

test('signed staff session can read only its facility and manager audit',async()=>{
 const {store,service}=setup();
 try{
  await service.handle({method:'POST',path,clientAddress:'203.0.113.10',headers:{'content-type':'application/json',origin:'https://parking.example'},body:JSON.stringify(request)});
  const token=issueSkyOpsSession({subject:'staff-001',tenant_key:'operator-one',role:'manager',
   facility_keys:['sea-lot'],secret:key,now:at,ttl_seconds:3600});
  const headers={authorization:`Bearer ${token}`};
  assert.equal((await service.handle({method:'GET',path,headers,clientAddress:'203.0.113.10'})).body.reservations.length,1);
  const audit=await service.handle({method:'GET',path:'/v1/tenants/operator-one/facilities/sea-lot/audit',headers,clientAddress:'203.0.113.10'});
  assert.equal(audit.status,200);assert.equal(audit.body.events.length,1);
  const denied=await service.handle({method:'GET',path:'/v1/tenants/operator-one/facilities/other-lot/reservations',headers,clientAddress:'203.0.113.10'});
  assert.equal(denied.status,401);
 }finally{store.close()}
});

test('bad media type, malformed body, missing auth and unknown route are bounded',async()=>{
 const {store,service}=setup();
 try{
  const context={clientAddress:'203.0.113.10'};
  const media=await service.handle({method:'POST',path,...context,headers:{origin:'https://parking.example'},body:'{}'});
  assert.equal(media.status,415);assert.equal(media.headers['x-content-type-options'],'nosniff');
  const malformed=await service.handle({method:'POST',path,...context,headers:{'content-type':'application/json',origin:'https://parking.example'},body:'{'});
  assert.equal(malformed.status,400);assert.equal(malformed.headers['x-frame-options'],'DENY');
  const unauthorized=await service.handle({method:'GET',path,...context});
  assert.equal(unauthorized.status,401);assert.equal(unauthorized.headers['cache-control'],'no-store');
  const health=await service.handle({method:'GET',path:'/healthz',...context});
  assert.equal(health.status,200);assert.equal(health.body.production_ready,false);
  assert.equal(health.headers['x-frame-options'],'DENY');
  assert.equal((await service.handle({method:'GET',path:'/unknown',...context})).status,404);
 }finally{store.close()}
});
