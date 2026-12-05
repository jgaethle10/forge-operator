import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {buildSystemiaPaymentReviewInbox as build} from '../systemia/payments/hosted-fulfillment-review.mjs';
const account='acct_FIXTURE123';
const offers=Array.from({length:7},(_,i)=>({key:`offer-${i}`,payment_link_id:`plink_FIXTURE${i}`,stripe_price_id:`price_FIXTURE${i}`,amount_cents:10000+i*100}));
function row(i=0,overrides={}) {
  const o=offers[i], sid=`cs_live_FIXTURE${i}`;
  return {schema:'evercraft.payments.hosted-provider-order.v1',order_key:'hosted-'+crypto.createHash('sha256').update(JSON.stringify([account,sid])).digest('hex').slice(0,32),merchant_account_id:account,offer_key:o.key,amount_cents:o.amount_cents,currency:'usd',stripe_payment_link_id:o.payment_link_id,stripe_price_id:o.stripe_price_id,stripe_checkout_session_id:sid,stripe_charge_id:`ch_FIXTURE${i}`,stripe_payment_intent_id:`pi_FIXTURE${i}`,state:'paid_pending_review',fulfillment_state:'held_for_scope_and_capacity_review',entitlement_issued:false,payout_verified:false,amount_refunded_cents:0,...overrides};
}
const review=(rows,registry=offers)=>build({journalText:rows.map(x=>JSON.stringify(x)).join('\n'),approvedAccountId:account,offers:registry});
test('different orders with distinct provider identities remain separate review items',()=>{const x=review([row(),row(1)]);assert.equal(x.total,2);assert.equal(x.paid_pending_scope_review,2);assert.equal(x.fulfillment_jobs_created,0);assert.ok(x.orders.every(x=>!x.entitlement_issued&&!x.capacity_approved&&!x.scope_accepted&&!x.payout_verified));});
test('duplicate identical provider records converge to one review',()=>assert.equal(review([row(),row()]).total,1));
test('a charge cannot fund two order identities',()=>assert.throws(()=>review([row(),row(1,{stripe_charge_id:row().stripe_charge_id})]),/payment_journal_provider_identity_reused/));
test('an intent cannot fund two order identities even with different charge ids',()=>assert.throws(()=>review([row(),row(1,{stripe_payment_intent_id:row().stripe_payment_intent_id})]),/payment_journal_provider_identity_reused/));
test('same order cannot change payment intent',()=>assert.throws(()=>review([row(),row(0,{stripe_payment_intent_id:'pi_OTHER'})]),/payment_journal_conflicting_identity/));
test('same order cannot change charge',()=>assert.throws(()=>review([row(),row(0,{stripe_charge_id:'ch_OTHER'})]),/payment_journal_conflicting_identity/));
test('paid order cannot hide refund as paid',()=>assert.throws(()=>review([row(0,{amount_refunded_cents:1})]),/payment_journal_record_identity_invalid/));
test('refund greater than paid amount is invalid',()=>assert.throws(()=>review([row(0,{state:'reversal_review_hold',amount_refunded_cents:10001})]),/payment_journal_record_identity_invalid/));
test('refund remains held and later paid event cannot clear the hold',()=>{const rev=row(0,{state:'reversal_review_hold',amount_refunded_cents:100});assert.equal(review([row(),rev]).reversal_attention,1);assert.throws(()=>review([row(),rev,row()]),/payment_journal_reversal_rollback/);});
test('dispute without refunded cents remains held',()=>{const x=review([row(0,{state:'reversal_review_hold'})]);assert.equal(x.reversal_attention,1);assert.equal(x.fulfillment_jobs_created,0);});
test('duplicate offer keys in the pinned registry fail closed',()=>assert.throws(()=>review([row()],[...offers.slice(0,6),{...offers[0]}]),/payment_review_offer_registry_invalid/));
test('invalid offer amount cannot validate an order',()=>{const invalid=offers.map((o,i)=>i===0?{...o,amount_cents:-1}:o);assert.throws(()=>review([row(0,{amount_cents:-1})],invalid),/payment_review_offer_registry_invalid/);});
test('unknown journal is not an observed empty journal',()=>assert.throws(()=>build({approvedAccountId:account,offers}),/payment_journal_text_required/));
test('explicit empty journal yields no proposed work, not evidence of zero provider payments',()=>{const x=review([]);assert.equal(x.total,0);assert.equal(x.fulfillment_jobs_created,0);});
