import test from 'node:test';
import assert from 'node:assert/strict';
import {planResidentialInvestigation} from '../systemia/findmypart/residential-investigation.mjs';
import {buildResidentialSourceReport} from '../systemia/findmypart/residential-source-report.mjs';
const record={schema:'evercraft.findmypart.customer-inquiry.v1',state:'NEW_FREE_PILOT_REVIEW_REQUIRED',consent:true,payment_created:false,agent_execution_authorized:false,part_description:'Broken shower fixture cartridge',equipment_context:'Unknown fixture',email:'private@example.test',pilot:{photo_consent:true,research_fee_cents:0,photos:[{data_b64:'private-image'}]}};
const obs={reviewed:true,photo_index:1,kind:'cartridge',brand:'Delta',family:'1300/1400 legacy valve'};
const report=(o)=>buildResidentialSourceReport(planResidentialInvestigation(record,o));
test('legacy source discovery returns OEM and labeled aftermarket leads only',()=>{
 const r=report(obs);
 assert.deepEqual(r.listings.map(x=>x.sku),['RP19804','10347']);
 assert.deepEqual(r.listings.map(x=>x.kind),['OEM','aftermarket_claim']);
 for(const x of r.listings){assert.equal(x.current_price_cents,null);assert.equal(x.current_stock,'unknown');assert.equal(x.fitment,'unverified');assert.equal(x.purchase_authorized,false)}
 assert.equal(r.live_supplier_search_completed,false);
 assert.equal(r.customer_delivery_authorized,false);
 assert.equal(r.research_fee_cents,0);
 assert.doesNotMatch(JSON.stringify(r),/private@example|private-image|Broken shower fixture cartridge/);
});
test('new valve does not inherit old incompatible listings',()=>{
 assert.deepEqual(report({...obs,family:'MultiChoice 13/14 valve'}).listings.map(x=>x.sku),['RP46074','46-6074']);
});
test('unknown valve never generates buying links',()=>{
 assert.deepEqual(report({...obs,family:'unknown'}).listings,[]);
 assert.equal(report({}).outcome,'more_evidence_required');
});
test('known standard Moen produces only matching catalog listing',()=>{
 const r=report({...obs,brand:'Moen',family:'standard single-handle valve'});
 assert.deepEqual(r.listings.map(x=>x.sku),['1225']);
 assert.equal(r.listings[0].index_price_cents,null);
});
