import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewMicrocommerce} from './review.mjs';
const nowMs=1795996800000;
const base={"id":"test-affiliate","lane":"affiliate","evidence":[{"url":"https://example.com/terms","observedAt":"2026-11-29T00:00:00Z"}],"channelEligibility":"documented","assetRights":"documented","fulfillment":"documented","consumerTerms":"documented","unitReceiptCents":500,"supplierCostCents":0,"shippingCents":0,"feesCents":25,"refundReserveCents":50,"otherVariableCents":0,"peakCashCents":0,"prepMinutes":10,"payoutLagDays":14};
const checks=[
()=>reviewMicrocommerce([base],{nowMs}).candidates[0].simulatedContributionCents===425,
()=>reviewMicrocommerce([base],{nowMs}).next_review_id===base.id,
()=>reviewMicrocommerce([{...base,evidence:[]}],{nowMs}).next_review_id===null,
()=>reviewMicrocommerce([{...base,refundReserveCents:500}],{nowMs}).candidates[0].blockers.includes("nonpositive_contribution"),
()=>reviewMicrocommerce([{...base,peakCashCents:100}],{nowMs}).candidates[0].blockers.includes("cash_gate"),
()=>reviewMicrocommerce([base,base],{nowMs}).candidates.every(x=>x.blockers.includes("duplicate_id")),
()=>reviewMicrocommerce([{...base,feesCents:undefined}],{nowMs}).candidates[0].simulatedContributionCents===null,
()=>reviewMicrocommerce([{...base,lane:"dropship",supplierCostCents:100}],{nowMs}).candidates[0].blockers.includes("cash_reserve_understated"),
()=>reviewMicrocommerce([{...base,assetRights:"unknown"}],{nowMs}).next_review_id===null,
()=>{const r=reviewMicrocommerce([base],{nowMs});return r.actual_revenue_cents===null && r.dispatch_authorized===false && r.candidates.every(x=>!x.dispatch_authorized&&!x.spend_authorized&&!x.publication_authorized&&!x.live_checkout_authorized)},
()=>reviewMicrocommerce([],{nowMs}).lanes.length===4,
()=>reviewMicrocommerce([{...base,id:"slower",payoutLagDays:30},base],{nowMs}).next_review_id===base.id
];
checks.forEach((fn,i)=>test('synthetic review check '+(i+1),()=>assert.equal(fn(),true)));

const pod={...base,id:'test-pod',lane:'print-on-demand',unitReceiptCents:2500,supplierCostCents:900,shippingCents:500,refundReserveCents:200,
 fundingModel:'customer_payment_provider_deducts',fundingProvider:'printify-pop-up',fundingAccountTerms:'documented',
 evidence:[{url:'https://help.printify.com/hc/en-us/articles/12051129478417-What-is-Printify-Pop-Up-Store',observedAt:'2026-11-29T00:00:00Z'}]};
test('documented customer-funded POD permits zero-cash review only',()=>{const r=reviewMicrocommerce([pod],{nowMs});assert.equal(r.next_review_id,pod.id);assert.equal(r.candidates[0].simulatedContributionCents,875);assert.equal(r.publication_authorized,false);assert.equal(r.actual_revenue_cents,null)});
test('merchant-funded POD remains cash gated',()=>assert.ok(reviewMicrocommerce([{...pod,fundingModel:'merchant_prepays'}],{nowMs}).candidates[0].blockers.includes('cash_reserve_understated')));
test('missing account-specific funding evidence held',()=>assert.ok(reviewMicrocommerce([{...pod,fundingAccountTerms:'unknown'}],{nowMs}).candidates[0].blockers.includes('unverified_funding_model')));
test('unapproved funding source and dropship bypass held',()=>{for(const p of [{...pod,fundingProvider:'unknown'},{...pod,lane:'dropship'},{...pod,evidence:base.evidence}])assert.equal(reviewMicrocommerce([p],{nowMs}).next_review_id,null)});
