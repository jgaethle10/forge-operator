import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {admitReservation,authorizeSkyOpsActor,calculateParkingPrice}
 from '../systemia/skyops/domain.mjs';
import {buildSkyOpsBuyerQueue,qualifySkyOpsProspect}
 from '../systemia/skyops/buyer-discovery.mjs';
import {validateCompanyLanes} from '../systemia/organism/kaidance-company-heartbeat.mjs';

const tenant={tenant_key:'operator-one',facility_key:'sea-lot',capacity:2,
 timezone:'America/Los_Angeles'};
const pricing={rate_cents_per_day:1299,access_fee_cents:762,tax_basis_points:1030};
const request={idempotency_key:'web:checkout:0001',customer_ref:'customer_abc123',
 arrival_at:'2026-12-01T18:00:00.000Z',departure_at:'2026-12-03T19:00:00.000Z',
 requested_at:'2026-11-30T08:00:00.000Z'};

test('SkyOps is bound to the existing revenue heartbeat without a scheduler',()=>{
 const lanes=JSON.parse(fs.readFileSync('registry/kaidance-company-lanes.v1.json'));
 const products=JSON.parse(fs.readFileSync('registry/public-products.json'));
 const supervisor=JSON.parse(fs.readFileSync('systemia/core/resident-services.json'));
 const validated=validateCompanyLanes(lanes,products,supervisor);
 const revenue=lanes.lanes.find(row=>row.lane_key==='revenue');
 assert.ok(revenue.products.includes('skyops-parking'));
 assert.ok(validated.claimedProducts.has('skyops-parking'));
 const mission=JSON.parse(fs.readFileSync('registry/kaidance-skyops-development.v1.json'));
 assert.equal(mission.heartbeat_seconds,300);
 assert.equal(mission.policy.new_scheduler_authorized,false);
 assert.equal(mission.policy.automatic_outreach_authorized,false);
 assert.equal(mission.policy.automatic_production_mutation_authorized,false);
});

test('server price math is deterministic and rounds partial days upward',()=>{
 assert.deepEqual(calculateParkingPrice({...pricing,arrival_at:request.arrival_at,
  departure_at:request.departure_at}),{
   currency:'usd',arrival_at:request.arrival_at,departure_at:request.departure_at,
   billable_days:3,parking_cents:3897,access_fee_cents:762,tax_cents:480,total_cents:5139
  });
});

test('reservation admission is tenant-scoped, capacity-safe and idempotent',()=>{
 const first=admitReservation({tenant,reservations:[],request,pricing});
 assert.equal(first.accepted,true);assert.equal(first.duplicate,false);
 assert.equal(first.reservation.status,'pending_payment');
 const duplicate=admitReservation({tenant,reservations:[first.reservation],request,pricing});
 assert.equal(duplicate.accepted,true);assert.equal(duplicate.duplicate,true);
 const second=admitReservation({tenant,reservations:[first.reservation],pricing,
  request:{...request,idempotency_key:'web:checkout:0002',customer_ref:'customer_def456'}});
 assert.equal(second.accepted,true);assert.equal(second.availability.remaining,0);
 const sold=admitReservation({tenant,reservations:[first.reservation,second.reservation],pricing,
  request:{...request,idempotency_key:'web:checkout:0003',customer_ref:'customer_ghi789'}});
 assert.deepEqual(sold,{accepted:false,duplicate:false,reason:'sold_out',
  availability:{capacity:2,occupied:2,remaining:0}});
 const other={...first.reservation,tenant_key:'operator-two',idempotency_key:'other:0001'};
 const isolated=admitReservation({tenant,reservations:[other],request,pricing});
 assert.equal(isolated.availability.occupied,0);
});

test('staff authorization fails closed across tenant and facility boundaries',()=>{
 const actor={active:true,role:'manager',tenant_key:'operator-one',facility_keys:['sea-lot']};
 assert.equal(authorizeSkyOpsActor({actor,tenant_key:'operator-one',facility_key:'sea-lot',
  allowed_roles:['owner','manager']}).authorized,true);
 assert.equal(authorizeSkyOpsActor({actor,tenant_key:'operator-two',facility_key:'sea-lot',
  allowed_roles:['owner','manager']}).authorized,false);
 assert.equal(authorizeSkyOpsActor({actor:{...actor,active:false},tenant_key:'operator-one',
  facility_key:'sea-lot',allowed_roles:['manager']}).authorized,false);
});

test('buyer discovery requires evidence and never authorizes outreach',()=>{
 const ajax=qualifySkyOpsProspect({name:'Ajax Parking R Us',
  source_url:'https://ajaxparkingrus.com/',
  observed_signals:['email_reservations','phone_return_pickup'],
  evidence_excerpt:'The public site directs customers to email reservation details and call after returning for shuttle pickup.'});
 assert.equal(ajax.qualification,'priority_review');
 assert.equal(ajax.outreach_authorized,false);
 const queue=buildSkyOpsBuyerQueue([{
  name:'Ajax Parking R Us',source_url:'https://ajaxparkingrus.com/',
  observed_signals:['email_reservations','phone_return_pickup'],
  evidence_excerpt:'The public site directs customers to email reservation details and call after returning for shuttle pickup.'
 }],{observed_at:'2026-11-30T08:00:00.000Z'});
 assert.equal(queue.candidates.length,1);assert.equal(queue.outreach_authorized,false);
 assert.equal(queue.no_new_scheduler,true);
 assert.throws(()=>qualifySkyOpsProspect({name:'x',source_url:'http://bad.example',
  observed_signals:['email_reservations'],evidence_excerpt:'not enough'}),/skyops_buyer_invalid_name/);
});

test('the initial public-source buyer registry is deduped and held for Systemia review',()=>{
 const source=JSON.parse(fs.readFileSync('registry/skyops-prospect-evidence.v1.json'));
 const queue=buildSkyOpsBuyerQueue(source.prospects,{observed_at:source.observed_at});
 assert.equal(queue.candidates.length,4);
 assert.equal(new Set(queue.candidates.map(row=>row.prospect_key)).size,4);
 assert.equal(queue.candidates[0].name,'Ajax Parking R Us');
 assert.equal(queue.candidates[0].qualification,'priority_review');
 assert.equal(queue.outreach_authorized,false);
 assert.ok(queue.candidates.every(row=>row.authority==='systemia_operator_review_required'));
 assert.ok(queue.candidates.every(row=>row.buyer_contact_verified===false));
 assert.ok(queue.candidates.every(row=>row.production_need_verified===false));
});
