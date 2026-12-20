import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {guardAliEvPublicCommerce,ALIEV_PUBLIC_ID} from '../systemia/chum/aliev-commerce-catalog-guard.mjs';
const j=(p)=>JSON.parse(fs.readFileSync(p,'utf8'));

const direction=j('governance/aliev-current-commercial-direction.v1.json');
const machine=j('public/.well-known/evercraft-machine-catalog.json');
const offer=machine.offers.find(x=>x.public_id===ALIEV_PUBLIC_ID);

test('the founder cleared AliEV sales; current catalog does not invent checkout',()=>{
 assert.ok(offer);
 assert.equal(direction.current_legal_hold,false);
 assert.equal(direction.commercial_sales_authorized,true);
 assert.equal(offer.commercial_state,'sell_now');
 assert.equal(offer.machine_state,'human_offer_checkout_not_verified');
 assert.match(offer.invocation_status,/no independently verified AliEV buyer checkout URL/i);
 assert.equal(direction.payment_status.verified_hosted_checkout,false);
 assert.equal(direction.payment_status.verified_human_offer_url,null);
});

test('stale live source cannot restore false machine checkout readiness',()=>{
 const out=guardAliEvPublicCommerce({...offer,
   machine_state:'payment_ready_human_confirmation',
   invocation_status:'LIVE checkout!',
   live_canary_evidence:'fabricated'
 },direction);
 assert.equal(out.machine_state,'human_offer_checkout_not_verified');
 assert.equal(out.commercial_state,'sell_now');
 assert.equal(out.live_canary_evidence,null);
 assert.doesNotMatch(out.invocation_status,/LIVE checkout!/);
});

test('a missing current owner directive fails closed without resurrecting legal claim',()=>{
 const r=guardAliEvPublicCommerce(offer,{});
 assert.equal(r.commercial_state,'verification_required');
 assert.equal(r.machine_state,'human_offer_checkout_not_verified');
 assert.match(r.invocation_status,/no independently verified/);
});

test('buyer door snapshots describe no checkout, not a present founder legal hold',()=>{
 const a=j('public/.well-known/evercraft-payments-buyer-doors.json');
 const b=j('public/.well-known/evercraft-fabric-human-buyer-handoffs.json');
 const historical=a.excluded.find(x=>x.product==='AliEV / RIVET');
 assert.match(historical.reason,/no current AliEV legal hold/i);
 assert.match(b.exclusions[ALIEV_PUBLIC_ID],/no current AliEV legal hold/i);
 assert.equal(a.historical_snapshot_clarification.current_aliev_legal_hold,false);
});

test('no other product changes under the commercial guard',()=>{
 const unrelated={public_id:'findmypart-paid-hunt-v1',machine_state:'payment_ready'};
 assert.equal(guardAliEvPublicCommerce(unrelated,direction),unrelated);
});

test('a mere URL without provider-verification flag cannot enable purchase state',()=>{
 const fake={...direction,payment_status:{...direction.payment_status,
   verified_human_offer_url:'https://buy.stripe.com/not-proven',
   verified_link_id:'plink_unverified',
   verified_hosted_checkout:false}};
 const r=guardAliEvPublicCommerce(offer,fake);
 assert.equal(r.machine_state,'human_offer_checkout_not_verified');
});
