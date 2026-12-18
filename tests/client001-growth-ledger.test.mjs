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

test('coded campaign + voluntary owner first paid confirmation is source-associated, not incrementality',()=>{
 const rows=[{day:'2026-12-17',source:'evercraft_social',
  source_type:'owner_aggregate',stage:'completed_paid',
  campaign:'fb-reel',source_signal:'owner_reported_campaign',
  first_time_only:true,count:2,amount_cents:21000,currency:'USD',
  evidence:'client_reported',evidence_ref:'aggregate-dec-17'}];
 const x=summarizeGrowth(rows);
 assert.equal(x.owner_supported_first_time_paid_jobs,2);
 assert.equal(x.owner_supported_campaign_associated_first_time_paid_jobs,2);
 assert.equal(x.owner_supported_campaign_associated_customer_gross_cents,21000);
 assert.equal(x.verified_incremental_revenue_cents,null);
 assert.equal(x.evercraft_fee_or_commission_cents,null);
 assert.equal(x.campaign_association_not_causal_lift,true);
 assert.equal(x.owner_outcome_confirmation_not_independent_payment_verification,true);
});

test('owner-supported first paid work without a source is NOT campaign-credited',()=>{
 const rows=[{day:'2026-12-17',source:'unknown',source_type:'owner_aggregate',
  stage:'completed_paid',first_time_only:true,count:1,evidence:'client_reported',
  evidence_ref:'general-monthly-summary'}];
 const x=summarizeGrowth(rows);
 assert.equal(x.owner_supported_first_time_paid_jobs,1);
 assert.equal(x.owner_supported_campaign_associated_first_time_paid_jobs,null);
 assert.equal(x.owner_supported_campaign_associated_customer_gross_cents,null);
});

test('missing amounts stay unknown even when first paid job counts are known',()=>{
 const example={day:'2026-12-17',source:'evercraft_social',
  source_type:'owner_aggregate',stage:'completed_paid',campaign:'fb-reel',
  source_signal:'coded_email_and_owner',first_time_only:true,
  count:1,evidence:'client_reported',evidence_ref:'aggregate-a'};
 const x=summarizeGrowth([example,{...example,evidence_ref:'aggregate-b',
  amount_cents:13000,currency:'USD'}]);
 assert.equal(x.owner_supported_campaign_associated_first_time_paid_jobs,2);
 assert.equal(x.owner_supported_campaign_associated_customer_gross_cents,null);
});

test('a coded link, click or email draft cannot manufacture a completed paid outcome',()=>{
 const base={day:'2026-12-17',source:'evercraft_social',
  source_type:'owner_aggregate',stage:'completed_paid',campaign:'fb-reel',
  first_time_only:true,source_signal:'owner_reported_campaign',
  count:1,evidence:'client_reported',evidence_ref:'owner-report-a'};
 for(const invalid of [
  {...base,evidence:'technical'},
  {...base,source_type:'web'},
  {...base,first_time_only:false},
  {...base,count:0},
  {...base,source_signal:null},
  {...base,source_signal:'click_only'},
  {...base,campaign:'winter-service'},
  {...base,source:'search'},
  {...base,customer_name:'private'},
  {...base,phone:'555-0000'}
 ])assert.throws(()=>summarizeGrowth([invalid]));
 const onlyClick=summarizeGrowth([{day:'2026-12-17',source:'evercraft_social',
  source_type:'web',stage:'cta_intent',count:50,
  evidence:'technical',campaign:'fb-reel',evidence_ref:'aggregated-cta'}]);
 assert.equal(onlyClick.owner_supported_first_time_paid_jobs,null);
 assert.equal(onlyClick.owner_supported_campaign_associated_first_time_paid_jobs,null);
});

test('the same owner paid-outcome evidence cannot be claimed for two campaigns or days',()=>{
 const base={day:'2026-12-16',source:'evercraft_social',
  source_type:'owner_aggregate',stage:'completed_paid',campaign:'fb-reel',
  source_signal:'coded_email_and_owner',first_time_only:true,
  count:2,evidence:'client_reported',evidence_ref:'owner-aggr-001'};
 assert.throws(()=>summarizeGrowth([base,{...base,day:'2026-12-17',
  campaign:'fb-post'}]),/duplicate_owner_paid_outcome_evidence/);
});

test('only paid aggregate outcomes may include first-time or source assertions',()=>{
 const base={day:'2026-12-17',source:'evercraft_social',
  source_type:'web',stage:'page_visit',count:1,
  evidence:'technical',evidence_ref:'web-summary'};
 assert.throws(()=>normalizeGrowthRow({...base,first_time_only:true}),/first_paid_requires_owner_outcome/);
 assert.throws(()=>normalizeGrowthRow({...base,source_signal:'coded_email_and_owner'}),/source_signal_requires_owner_first_paid_and_matching_campaign/);
 const normal=normalizeGrowthRow(base);
 assert.equal(normal.first_time_only,null);
 assert.equal(normal.source_signal,null);
});
