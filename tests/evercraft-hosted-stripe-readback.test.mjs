import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
 createEvercraftHostedStripeReadAdapter,runEvercraftHostedProviderReadback
} from '../systemia/payments/evercraft-hosted-stripe-readback.mjs';
import {readEvercraftHostedOfferRegistry} from '../systemia/payments/hosted-link-settlement-bridge.mjs';

const pins=readEvercraftHostedOfferRegistry();
const audit=pins.offers.find(x=>x.amount_cents===4900);
const sessionId='cs_live_SYNTHETIC_audittest123';
const intentId='pi_SYNTHETIC_audittest123';
const chargeId='ch_SYNTHETIC_audittest123';

function privateSyntheticKey(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-hosted-provider-'));
 t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const keyFile=path.join(dir,'stripe-read.key');
 fs.writeFileSync(keyFile,'rk_live_SYNTHETIC12345678\n',{mode:0o600});
 return {dir,keyFile};
}

function sampleProvider({paid=true,wrongMerchant=false,chargeDisputed=false}={}){
 const calls=[];
 const reply=(obj)=>new Response(JSON.stringify(obj),{status:200,headers:{'content-type':'application/json'}});
 async function fetchFn(url,opts){
   calls.push({url,method:opts.method,authorizationPresent:Boolean(opts.headers.Authorization)});
   const u=new URL(url);
   if(u.pathname==='/v1/account')
     return reply({id:wrongMerchant?'acct_wrongMerchant':pins.approvedAccountId});
   if(u.pathname==='/v1/checkout/sessions'){
     return reply({has_more:false,data:
       u.searchParams.get('payment_link')===audit.payment_link_id?[{id:sessionId}]:[]});
   }
   if(u.pathname==='/v1/checkout/sessions/'+sessionId)
     return reply({
       id:sessionId,object:'checkout.session',livemode:true,mode:'payment',
       payment_link:audit.payment_link_id,
       status:paid?'complete':'expired',
       payment_status:paid?'paid':'unpaid',
       currency:'usd',amount_subtotal:audit.amount_cents,amount_total:audit.amount_cents,
       payment_intent:paid?intentId:null
     });
   if(u.pathname==='/v1/checkout/sessions/'+sessionId+'/line_items')
     return reply({has_more:false,data:[{
       quantity:1,amount_total:audit.amount_cents,amount_subtotal:audit.amount_cents,
       price:{id:audit.stripe_price_id,product:audit.stripe_product_id,
         unit_amount:audit.amount_cents,currency:'usd'}
     }]});
   if(u.pathname==='/v1/payment_intents/'+intentId)
     return reply({id:intentId,livemode:true,status:'succeeded',currency:'usd',
       amount_received:audit.amount_cents,amount:audit.amount_cents,latest_charge:chargeId});
   if(u.pathname==='/v1/charges/'+chargeId)
     return reply({id:chargeId,livemode:true,paid:true,captured:true,status:'succeeded',
       currency:'usd',amount:audit.amount_cents,payment_intent:intentId,
       amount_refunded:0,refunded:false,disputed:chargeDisputed});
   throw Error('unexpected_stripe_GET_endpoint_in_fixture');
 }
 return {fetchFn,calls};
}

test('owner-host GET adapter maps exactly two Evercraft hosted links, not arbitrary external URLs',async(t)=>{
 const {keyFile}=privateSyntheticKey(t);
 const mock=sampleProvider();
 const provider=createEvercraftHostedStripeReadAdapter({keyFile,fetchFn:mock.fetchFn});
 await assert.rejects(
   provider.listCheckoutSessions({paymentLinkId:'plink_UNAPPROVED_FAKE',limit:100}),
   /payment_link_not_approved_evercraft_hosted_registry/
 );
 assert.deepEqual(mock.calls,[]);
 await provider.getAccount();
 await provider.listCheckoutSessions({paymentLinkId:audit.payment_link_id,limit:100});
 assert.equal(mock.calls.length,2);
 assert.ok(mock.calls.every(c=>c.method==='GET'&&c.url.startsWith('https://api.stripe.com/')));
 assert.ok(mock.calls.every(c=>c.authorizationPresent));
 assert.equal(JSON.stringify(mock.calls).includes('SYNTHETIC12345678'),false);
});

test('authenticated synthetic paid provider evidence remains review-only, creates zero customer actions',async(t)=>{
 const {keyFile}=privateSyntheticKey(t);
 const mock=sampleProvider();
 const report=await runEvercraftHostedProviderReadback({keyFile,fetchFn:mock.fetchFn});
 assert.equal(report.state,'REVIEW_ONLY');
 assert.equal(report.merchant_account_verified,true);
 assert.equal(report.complete_payment_link_history,true);
 assert.equal(report.paid_pending_review_count,1); // synthetic fixture, not a real sale
 assert.equal(report.reversal_review_hold_count,0);
 assert.equal(report.canonical_orders_written,0);
 assert.equal(report.private_receipts_written,0);
 assert.equal(report.payments_initiated,0);
 assert.equal(report.fulfillment_authorized,false);
 assert.equal(report.revenue_attribution_verified,false);
 assert.equal(report.reviewed_links.length,2);
 assert.ok(mock.calls.every(x=>x.method==='GET'));
 assert.equal(JSON.stringify(report).includes('customer_email'),false);
});

test('expired or unpaid session stays outside verified paid',async(t)=>{
 const {keyFile}=privateSyntheticKey(t);
 const mock=sampleProvider({paid:false});
 const report=await runEvercraftHostedProviderReadback({keyFile,fetchFn:mock.fetchFn});
 assert.equal(report.paid_pending_review_count,0);
 assert.equal(report.unverified_or_unpaid_session_count,1);
 assert.equal(report.fulfillment_authorized,false);
});

test('refunded/disputed synthetic charge is review-held; cannot issue entitlement',async(t)=>{
 const {keyFile}=privateSyntheticKey(t);
 const mock=sampleProvider({chargeDisputed:true});
 const report=await runEvercraftHostedProviderReadback({keyFile,fetchFn:mock.fetchFn});
 assert.equal(report.paid_pending_review_count,0);
 assert.equal(report.reversal_review_hold_count,1);
 assert.equal(report.fulfillment_authorized,false);
});

test('provider merchant mismatch blocks further provider traffic and never fabricates zero sales',async(t)=>{
 const {keyFile}=privateSyntheticKey(t);
 const mock=sampleProvider({wrongMerchant:true});
 const report=await runEvercraftHostedProviderReadback({keyFile,fetchFn:mock.fetchFn});
 assert.equal(report.state,'HOLD');
 assert.equal(report.reason,'merchant_account_mismatch');
 assert.equal(report.verified_paid,null);
 assert.equal(mock.calls.length,1);
});

test('private live key required, invalid page budget and symlink are refused before network',async(t)=>{
 const {dir,keyFile}=privateSyntheticKey(t);
 const mock=sampleProvider();
 await assert.rejects(
   runEvercraftHostedProviderReadback({keyFile,maxPagesPerLink:0,fetchFn:mock.fetchFn}),
   /private_readback_page_budget_invalid/
 );
 fs.chmodSync(keyFile,0o644);
 assert.throws(()=>createEvercraftHostedStripeReadAdapter({keyFile,fetchFn:mock.fetchFn}),
   /stripe_key_file_not_private/);
 fs.chmodSync(keyFile,0o600);
 const link=path.join(dir,'symlink.key');fs.symlinkSync(keyFile,link);
 assert.throws(()=>createEvercraftHostedStripeReadAdapter({keyFile:link,fetchFn:mock.fetchFn}),
   /private_stripe_key_symlinked_path/);
 fs.writeFileSync(keyFile,'sk_live_SYNTHETIC_PRIVILEGED_KEY\n',{mode:0o600});
 assert.throws(()=>createEvercraftHostedStripeReadAdapter({keyFile,fetchFn:mock.fetchFn}),
   /private_restricted_live_stripe_read_key_required/);
 assert.deepEqual(mock.calls,[]);
});
