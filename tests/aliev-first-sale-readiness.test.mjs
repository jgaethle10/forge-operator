import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {assessAliEvFirstSale} from '../systemia/organism/aliev-first-sale-readiness.mjs';
const read=(p)=>JSON.parse(fs.readFileSync(p,'utf8'));
const direction=read('governance/aliev-current-commercial-direction.v1.json');
function inputs(){
 return {
  machineCatalog:read('public/.well-known/evercraft-machine-catalog.json'),
  buyerDoors:read('public/.well-known/evercraft-payments-buyer-doors.json'),
  humanHandoffs:read('public/.well-known/evercraft-fabric-human-buyer-handoffs.json'),
  commercialDirection:direction
 };
}
function inventory(links=[]){
 return {products:[{name:'AliEV Qualified Opportunity Pack · Pilot',
   product_id:'prod_example',price_id:'price_example',
   active:true,currency:'usd',unit_amount:25000}],payment_links:links};
}
test('founder correction supersedes old legal hold but does not invent checkout',()=>{
 const r=assessAliEvFirstSale(inputs());
 assert.equal(r.commercial_sales_permitted,true);
 assert.equal(r.legal_hold_active,false);
 assert.equal(r.public_catalog_sell_now,true);
 assert.equal(r.status,'STRIPE_PILOT_VERIFICATION_PENDING');
 assert.equal(r.checkout_link_ready,false);
 assert.equal(r.payment_settled,false);
 assert.equal(r.external_contacts_sent,0);
});
test('verified existing $250 pilot without link is sales permitted but checkout pending',()=>{
 const r=assessAliEvFirstSale({...inputs(),stripeInventory:inventory()});
 assert.equal(r.provider_250_pilot_found,true);
 assert.equal(r.status,'PAYMENT_LINK_SETUP_PENDING');
 assert.equal(r.checkout_link_ready,false);
 assert.equal(r.commercial_sales_permitted,true);
});
test('correct mock link is not a purchase, settlement or delivered pack',()=>{
 const r=assessAliEvFirstSale({...inputs(),stripeInventory:inventory([
  {price_id:'price_example',active:true,url:'https://buy.stripe.com/example'}
 ])});
 assert.equal(r.status,'FIRST_CUSTOMER_CONVERSION_PENDING');
 assert.equal(r.checkout_link_ready,true);
 assert.equal(r.payment_settled,false);
 assert.equal(r.delivery_verified,false);
 assert.equal(r.live_links_created,0);
});
test('incorrect or unrelated payment link never matches existing pilot',()=>{
 const r=assessAliEvFirstSale({...inputs(),stripeInventory:inventory([
  {price_id:'price_other',active:true,url:'https://buy.stripe.com/example'},
  {price_id:'price_example',active:false,url:'https://buy.stripe.com/example'}
 ])});
 assert.equal(r.verified_active_250_link_count,0);
 assert.equal(r.checkout_link_ready,false);
});
test('missing current founder authority does not silently permit sales',()=>{
 const r=assessAliEvFirstSale({...inputs(),commercialDirection:{}});
 assert.equal(r.commercial_sales_permitted,false);
 assert.equal(r.legal_hold_active,null);
 assert.equal(r.status,'CURRENT_DIRECTION_NOT_VERIFIED');
});
test('old snapshot legal-hold marker cannot override current founder correction',()=>{
 const i=inputs();
 i.buyerDoors.excluded.push({product:'AliEV / RIVET',reason:'Founder legal hold. No new EV commercialization.'});
 const r=assessAliEvFirstSale(i);
 assert.equal(r.historical_hold_text_present,true);
 assert.equal(r.commercial_sales_permitted,true);
 assert.equal(r.legal_hold_active,false);
});
