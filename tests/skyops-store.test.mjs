import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {openSkyOpsStore} from '../systemia/skyops/store.mjs';
import {DatabaseSync} from 'node:sqlite';

const facility=(overrides={})=>({tenant_key:'operator-one',facility_key:'sea-lot',
 capacity:2,timezone:'America/Los_Angeles',rate_cents_per_day:1299,
 access_fee_cents:762,tax_basis_points:1030,created_at:'2026-11-30T08:00:00Z',...overrides});
const request=(n=1,overrides={})=>({idempotency_key:`web:checkout:000${n}`,
 customer_ref:`customer_ref_000${n}`,arrival_at:'2026-12-01T18:00:00Z',
 departure_at:'2026-12-03T19:00:00Z',requested_at:`2026-11-30T08:0${n}:00Z`,...overrides});
const actor=(overrides={})=>({active:true,role:'manager',tenant_key:'operator-one',
 facility_keys:['sea-lot'],...overrides});
function fixture(fn){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'skyops-store-'));
 fs.chmodSync(dir,0o700);
 const file=path.join(dir,'skyops.sqlite');
 try{return fn({dir,file})}finally{fs.rmSync(dir,{recursive:true,force:true})}
}

test('durable reservations survive reopen with tenant-scoped staff readback',()=>fixture(({file})=>{
 let store=openSkyOpsStore({databasePath:file});
 store.configureFacility(facility());
 const added=store.createReservation({tenant_key:'operator-one',facility_key:'sea-lot',request:request()});
 assert.equal(added.accepted,true);assert.equal(added.duplicate,false);
 const id=added.reservation.reservation_id;
 store.close();
 assert.equal(fs.statSync(file).mode&0o777,0o600);
 store=openSkyOpsStore({databasePath:file});
 const rows=store.listReservations({actor:actor(),tenant_key:'operator-one',facility_key:'sea-lot'});
 assert.equal(rows.length,1);assert.equal(rows[0].reservation_id,id);
 assert.equal(rows[0].price.total_cents,5139);
 assert.equal(store.listAudit({actor:actor(),tenant_key:'operator-one',facility_key:'sea-lot'}).length,1);
 store.close();
}));

test('immediate transaction plus overlap query prevents capacity oversell',()=>{
 const store=openSkyOpsStore({databasePath:':memory:'});
 try{
  store.configureFacility(facility());
  assert.equal(store.createReservation({tenant_key:'operator-one',facility_key:'sea-lot',request:request(1)}).accepted,true);
  assert.equal(store.createReservation({tenant_key:'operator-one',facility_key:'sea-lot',request:request(2)}).accepted,true);
  const sold=store.createReservation({tenant_key:'operator-one',facility_key:'sea-lot',request:request(3)});
  assert.equal(sold.accepted,false);assert.equal(sold.reason,'sold_out');
  assert.equal(store.listReservations({actor:actor(),tenant_key:'operator-one',facility_key:'sea-lot'}).length,2);
 }finally{store.close()}
});

test('idempotent retry returns one durable reservation and one audit event',()=>{
 const store=openSkyOpsStore({databasePath:':memory:'});
 try{
  store.configureFacility(facility());
  const first=store.createReservation({tenant_key:'operator-one',facility_key:'sea-lot',request:request()});
  const retry=store.createReservation({tenant_key:'operator-one',facility_key:'sea-lot',request:request()});
  assert.equal(retry.duplicate,true);
  assert.equal(retry.reservation.reservation_id,first.reservation.reservation_id);
  assert.equal(store.listAudit({actor:actor(),tenant_key:'operator-one',facility_key:'sea-lot'}).length,1);
 }finally{store.close()}
});

test('tenant and facility boundaries fail closed for reservations and audit',()=>{
 const store=openSkyOpsStore({databasePath:':memory:'});
 try{
  store.configureFacility(facility());
  store.configureFacility(facility({tenant_key:'operator-two'}));
  store.createReservation({tenant_key:'operator-one',facility_key:'sea-lot',request:request()});
  assert.throws(()=>store.listReservations({actor:actor(),tenant_key:'operator-two',facility_key:'sea-lot'}),/access_denied/);
  assert.throws(()=>store.listReservations({actor:actor({facility_keys:['other-lot']}),tenant_key:'operator-one',facility_key:'sea-lot'}),/access_denied/);
  assert.throws(()=>store.listAudit({actor:actor({role:'employee'}),tenant_key:'operator-one',facility_key:'sea-lot'}),/access_denied/);
  assert.equal(store.listReservations({actor:actor(),tenant_key:'operator-one',facility_key:'sea-lot'}).length,1);
 }finally{store.close()}
});

test('invalid facility configuration rolls back and closed handles reject use',()=>{
 const store=openSkyOpsStore({databasePath:':memory:'});
 assert.throws(()=>store.configureFacility(facility({capacity:0})),/invalid_capacity/);
 assert.throws(()=>store.createReservation({tenant_key:'operator-one',facility_key:'sea-lot',request:request()}),/facility_unavailable/);
 store.close();
 assert.throws(()=>store.configureFacility(facility()),/skyops_store_closed/);
});

test('forced database insert failure rolls back reservation and audit atomically',()=>fixture(({file})=>{
 let store=openSkyOpsStore({databasePath:file});
 store.configureFacility(facility());store.close();
 let raw=new DatabaseSync(file);
 raw.exec("CREATE TRIGGER fail_reservation BEFORE INSERT ON reservations BEGIN SELECT RAISE(ABORT,'forced'); END;");
 raw.close();
 store=openSkyOpsStore({databasePath:file});
 assert.throws(()=>store.createReservation({tenant_key:'operator-one',facility_key:'sea-lot',request:request()}),/forced/);
 assert.equal(store.listReservations({actor:actor(),tenant_key:'operator-one',facility_key:'sea-lot'}).length,0);
 assert.equal(store.listAudit({actor:actor(),tenant_key:'operator-one',facility_key:'sea-lot'}).length,0);
 store.close();
 raw=new DatabaseSync(file);raw.exec('DROP TRIGGER fail_reservation');raw.close();
 store=openSkyOpsStore({databasePath:file});
 assert.equal(store.createReservation({tenant_key:'operator-one',facility_key:'sea-lot',request:request()}).accepted,true);
 store.close();
}));
