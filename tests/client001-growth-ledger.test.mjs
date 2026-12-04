import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeGrowthRow,summarizeGrowth} from '../systemia/clients/client001/growth-ledger.mjs';

const row={day:'2026-12-04',source:'evercraft_social',source_type:'distribution',
 stage:'distributed',count:1,evidence:'observed',evidence_ref:'post-001'};
test('distribution is not converted to inquiries or sales',()=>{
 const x=summarizeGrowth([row]);
 assert.equal(x.stage_counts.distributed,1);
 assert.equal(x.stage_counts.inquiry,0);
 assert.equal(x.stage_counts.completed_paid,0);
 assert.equal(x.documented_or_reported_customer_gross_cents,null);
 assert.equal(x.verified_incremental_revenue_cents,null);
 assert.equal(x.evercraft_fee_or_commission_cents,null);
 assert.equal(x.reported_source_not_causal_attribution,true);
});
test('website CTA intent is not treated as booking or paid result',()=>{
 const x=summarizeGrowth([{...row,source_type:'web',stage:'cta_intent',count:9,
  evidence_ref:'agg-001',evidence:'technical'}]);
 assert.equal(x.stage_counts.cta_intent,9);
 assert.equal(x.stage_counts.booked,0);
 assert.equal(x.cta_not_a_call_or_booking,true);
});
test('optional owner aggregate paid work preserves evidence level, not fee',()=>{
 const x=summarizeGrowth([{...row,source:'unknown',source_type:'owner_aggregate',
  stage:'completed_paid',count:2,amount_cents:30000,currency:'USD',
  evidence:'client_reported',evidence_ref:'consented-aggregate'}]);
 assert.equal(x.stage_counts.completed_paid,2);
 assert.equal(x.documented_or_reported_customer_gross_cents,30000);
 assert.equal(x.verified_incremental_revenue_cents,null);
 assert.equal(x.evercraft_fee_or_commission_cents,null);
});
test('baseline rates are descriptive, not causal, and require observed data',()=>{
 const x=summarizeGrowth([],{baseline:{before_completed_paid:4,after_completed_paid:9,
  before_days:7,after_days:7}});
 assert.ok(Math.abs(x.baseline.observed_daily_difference-5/7)<Number.EPSILON);
 assert.equal(x.baseline.causal_lift_established,false);
 assert.equal(summarizeGrowth([]).baseline,null);
 assert.throws(()=>summarizeGrowth([],{baseline:{before_completed_paid:0,
  after_completed_paid:1,before_days:0,after_days:7}}),/baseline_days_required/);
});
test('reject personal details, duplicates, and unsupported attribution',()=>{
 assert.throws(()=>normalizeGrowthRow({...row,phone:'555-555-1212'}),/unexpected_field_phone/);
 assert.throws(()=>normalizeGrowthRow({...row,evidence_ref:'../private.json'}),/invalid_evidence_ref/);
 assert.throws(()=>summarizeGrowth([row,row]),/duplicate_aggregate_evidence/);
 assert.throws(()=>normalizeGrowthRow({...row,source_type:'web',stage:'completed_paid'}),/web_events_cannot_establish_sales/);
 assert.throws(()=>normalizeGrowthRow({...row,source_type:'distribution',stage:'booked'}),/distribution_cannot_establish_leads/);
 assert.throws(()=>normalizeGrowthRow({...row,source_type:'owner_aggregate',stage:'completed_paid',
  amount_cents:100,currency:'USD'}),/money_requires_paid_stage_and_outcome_evidence/);
 assert.throws(()=>normalizeGrowthRow({...row,count:-1}),/count_must_be_nonnegative_integer/);
 assert.throws(()=>normalizeGrowthRow({...row,day:'2026-13-44'}),/invalid_day/);
});
