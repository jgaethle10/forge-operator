import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {assessAliEvFirstSale} from '../systemia/organism/aliev-first-sale-readiness.mjs';

function authorities(){
 return {
   machineCatalog:{offers:[{public_id:'aliev-site-opportunity-snapshot-v1',
     name:'AliEV',commercial_state:'sell_now',machine_state:'payment_ready_human_confirmation'}]},
   buyerDoors:{excluded:[{product:'AliEV / RIVET',reason:'Founder legal hold. No new EV commercialization.'}]},
   humanHandoffs:{exclusions:{'aliev-site-opportunity-snapshot-v1':'Protected commercial and legal hold.'}}
 };
}

test('actual owned public state is legally held despite sell-now machine advertisement',()=>{
 const a=JSON.parse(fs.readFileSync('public/.well-known/evercraft-machine-catalog.json','utf8'));
 const b=JSON.parse(fs.readFileSync('public/.well-known/evercraft-payments-buyer-doors.json','utf8'));
 const h=JSON.parse(fs.readFileSync('public/.well-known/evercraft-fabric-human-buyer-handoffs.json','utf8'));
 const r=assessAliEvFirstSale({machineCatalog:a,buyerDoors:b,humanHandoffs:h});
 assert.equal(r.status,'HOLD_NOT_AUTHORIZED_TO_SELL');
 assert.equal(r.legal_hold_recorded,true);
 assert.equal(r.advertised_sell_now_conflict,true);
 assert.equal(r.live_links_created,0);
 assert.equal(r.payment_settled,false);
 assert.ok(r.reasons.includes('public_sell_now_conflicts_with_legal_hold'));
});

test('preexisting $250 Stripe product is not a checkout, conversion or rights release',()=>{
 const r=assessAliEvFirstSale({...authorities(),
  stripeInventory:{products:[
   {name:'AliEV Qualified Opportunity Pack · Pilot',active:true,
    product_id:'prod_fixture',price_id:'price_fixture',currency:'usd',unit_amount:25000}
  ],payment_links:[]}
 });
 assert.equal(r.payment_product_seen,true);
 assert.equal(r.verified_active_pilot_link_count,0);
 assert.equal(r.buyer_qualified,false);
 assert.equal(r.commercial_release_authorized,false);
});

test('a matching mock active link is not payment or authorization',()=>{
 const r=assessAliEvFirstSale({...authorities(),
  stripeInventory:{products:[
   {name:'AliEV Qualified Opportunity Pack · Pilot',active:true,product_id:'prod_fixture',
    price_id:'price_fixture',currency:'usd',unit_amount:25000}
  ],payment_links:[{active:true,price_id:'price_fixture',url:'https://buy.stripe.com/mock'}]}
 });
 assert.equal(r.verified_active_pilot_link_count,1);
 assert.equal(r.commercial_release_authorized,false);
 assert.equal(r.payment_settled,false);
 assert.equal(r.external_contacts_sent,0);
});

test('missing product IDs cannot accidentally match unrelated payment links',()=>{
 const r=assessAliEvFirstSale({...authorities(),
  stripeInventory:{products:[
   {name:'AliEV Qualified Opportunity Pack · Pilot',active:true,currency:'usd',unit_amount:25000}
  ],payment_links:[{active:true,url:'https://buy.stripe.com/not-the-pilot'}]}
 });
 assert.equal(r.verified_active_pilot_link_count,0);
});

test('missing hold record never becomes implicit rights release',()=>{
 const r=assessAliEvFirstSale({machineCatalog:authorities().machineCatalog,
   buyerDoors:{excluded:[]},humanHandoffs:{exclusions:{}}});
 assert.equal(r.legal_hold_recorded,false);
 assert.equal(r.commercial_release_authorized,false);
 assert.ok(r.reasons.includes('no_authenticated_rights_clearance'));
});
