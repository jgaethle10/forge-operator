import test from 'node:test';
import assert from 'node:assert/strict';
import {buildEdelbrockReview as build} from '../systemia/findmypart/edelbrock-1406-review.mjs';
test('ambiguous inquiry presents both pathways but waits for scope',()=>{
 const r=build();
 assert.equal(r.state,'awaiting_scope');
 assert.equal(r.complete_unit.observed_price_cents,48599);
 assert.equal(r.complete_unit.current_stock,'unknown');
 assert.equal(r.component_catalog.length,6);
 assert.equal(r.customer_delivery_authorized,false);
 assert.equal(r.recovery_assessment.paths.length,6);
});
test('component inquiry narrows to relevant service part without claiming fitment',()=>{
 const r=build({scope:'component',component:'choke'});
 assert.equal(r.complete_unit,null);
 assert.deepEqual(r.component_catalog.map(x=>x.sku),['1474']);
 assert.equal(r.component_catalog[0].fitment,'unverified');
 assert.equal(r.diagram.manufacturing_blueprint,false);
 assert.equal(r.recovery_assessment.paths.find(x=>x.id==='cad_fabrication').fabrication.safety_hold,true);
});
test('complete-unit inquiry does not present unnecessary component candidates',()=>{
 const r=build({scope:'complete'});
 assert.equal(r.complete_unit.sku,'1406');
 assert.equal(r.component_catalog.length,0);
 assert.equal(r.purchase_authorized,false);
 assert.throws(()=>build({scope:'complete',component:'choke'}));
 assert.throws(()=>build({scope:'component',component:'invented'}));
});
