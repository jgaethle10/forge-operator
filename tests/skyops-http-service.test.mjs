import test from 'node:test';
import assert from 'node:assert/strict';
import {openSkyOpsStore} from '../systemia/skyops/store.mjs';
import {createSkyOpsHttpService} from '../systemia/skyops/http-service.mjs';
import {issueSkyOpsSession} from '../systemia/skyops/auth.mjs';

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
 const service=createSkyOpsHttpService({store,sessionSecret:key,now:()=>at});
 return {store,service};
}

test('public JSON booking returns 201 then an idempotent 200 retry',async()=>{
 const {store,service}=setup();
 try{
  const first=await service.handle({method:'POST',path,headers:{'content-type':'application/json'},body:JSON.stringify(request)});
  assert.equal(first.status,201);assert.equal(first.body.duplicate,false);
  const retry=await service.handle({method:'POST',path,headers:{'content-type':'application/json; charset=utf-8'},body:JSON.stringify(request)});
  assert.equal(retry.status,200);assert.equal(retry.body.duplicate,true);
 }finally{store.close()}
});

test('sold-out booking returns a bounded 409 without internal details',async()=>{
 const {store,service}=setup();
 try{
  await service.handle({method:'POST',path,headers:{'content-type':'application/json'},body:JSON.stringify(request)});
  const sold=await service.handle({method:'POST',path,headers:{'content-type':'application/json'},
   body:JSON.stringify({...request,idempotency_key:'web:checkout:http-0002',customer_ref:'customer_ref_http_002'})});
  assert.equal(sold.status,409);assert.deepEqual(sold.body.availability,{capacity:1,occupied:1,remaining:0});
  assert.ok(!JSON.stringify(sold).includes('sqlite'));
 }finally{store.close()}
});

test('signed staff session can read only its facility and manager audit',async()=>{
 const {store,service}=setup();
 try{
  await service.handle({method:'POST',path,headers:{'content-type':'application/json'},body:JSON.stringify(request)});
  const token=issueSkyOpsSession({subject:'staff-001',tenant_key:'operator-one',role:'manager',
   facility_keys:['sea-lot'],secret:key,now:at,ttl_seconds:3600});
  const headers={authorization:`Bearer ${token}`};
  assert.equal((await service.handle({method:'GET',path,headers})).body.reservations.length,1);
  const audit=await service.handle({method:'GET',path:'/v1/tenants/operator-one/facilities/sea-lot/audit',headers});
  assert.equal(audit.status,200);assert.equal(audit.body.events.length,1);
  const denied=await service.handle({method:'GET',path:'/v1/tenants/operator-one/facilities/other-lot/reservations',headers});
  assert.equal(denied.status,401);
 }finally{store.close()}
});

test('bad media type, malformed body, missing auth and unknown route are bounded',async()=>{
 const {store,service}=setup();
 try{
  assert.equal((await service.handle({method:'POST',path,headers:{},body:'{}'})).status,415);
  assert.equal((await service.handle({method:'POST',path,headers:{'content-type':'application/json'},body:'{'})).status,400);
  assert.equal((await service.handle({method:'GET',path})).status,401);
  assert.deepEqual(await service.handle({method:'GET',path:'/healthz'}),{
   status:200,headers:{'content-type':'application/json; charset=utf-8'},
   body:{status:'ok',product:'skyops-parking',production_ready:false}});
  assert.equal((await service.handle({method:'GET',path:'/unknown'})).status,404);
 }finally{store.close()}
});
