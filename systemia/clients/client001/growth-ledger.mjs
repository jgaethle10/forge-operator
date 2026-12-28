#!/usr/bin/env node
// Client001 privacy-minimized, proof-first growth measurement.
// Offline pure functions. No customer data, network, cookies, pixels, or SDK.
import {knownCampaignSource} from './campaign-codes.mjs';
export const STAGES=Object.freeze([
 'distributed','page_visit','cta_intent','inquiry','booked','completed_paid'
]);
export const EVIDENCE=Object.freeze([
 'technical','observed','client_reported','documented','payment_verified'
]);
const SOURCES=new Set(['direct','evercraft_social','client_social','search','referral','offline','other','unknown']);
const SOURCETYPES=new Set(['distribution','web','owner_aggregate']);
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const validDate=s=>typeof s==='string'&&DATE.test(s)&&!Number.isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().startsWith(s);
const invalid=s=>{throw new Error(s)};
const integer=(v,label)=>Number.isSafeInteger(v)&&v>=0?v:invalid(label+'_must_be_nonnegative_integer');
export function normalizeGrowthRow(row){
 if(!row||typeof row!=='object'||Array.isArray(row))invalid('invalid_row');
 const allowed=new Set(['day','source','source_type','stage','count','evidence','amount_cents','currency','evidence_ref','campaign','first_time_only','source_signal']);
 for(const key of Object.keys(row))if(!allowed.has(key))invalid('unexpected_field_'+key);
 if(!validDate(row.day))invalid('invalid_day');
 if(!SOURCES.has(row.source))invalid('invalid_source');
 if(!SOURCETYPES.has(row.source_type))invalid('invalid_source_type');
 if(!STAGES.includes(row.stage))invalid('invalid_stage');
 if(!EVIDENCE.includes(row.evidence))invalid('invalid_evidence');
 integer(row.count,'count');
 if(!/^[a-zA-Z0-9_.:-]{1,64}$/.test(row.evidence_ref||''))invalid('invalid_evidence_ref');
 if(row.campaign!==undefined&&row.campaign!==null&&!/^[a-zA-Z0-9_.:-]{1,64}$/.test(row.campaign))invalid('invalid_campaign');
 if(row.first_time_only!==undefined&&row.first_time_only!==null&&
    typeof row.first_time_only!=='boolean')invalid('invalid_first_time_flag');
 if(row.source_signal!==undefined&&row.source_signal!==null&&
   !['owner_reported_campaign','coded_email_and_owner'].includes(row.source_signal))
  invalid('invalid_source_signal');
 if(row.source_type==='web'&&!['page_visit','cta_intent'].includes(row.stage))invalid('web_events_cannot_establish_sales');
 if(row.source_type==='distribution'&&row.stage!=='distributed')invalid('distribution_cannot_establish_leads');
 if(row.source_type==='owner_aggregate'&&['distributed','page_visit','cta_intent'].includes(row.stage))invalid('owner_aggregate_wrong_stage');
 if(row.stage==='completed_paid'&&row.source_type!=='owner_aggregate')invalid('paid_outcome_requires_owner_aggregate');
 if(row.amount_cents!==undefined&&row.amount_cents!==null){
  integer(row.amount_cents,'amount_cents');
  if(row.stage!=='completed_paid'||!['client_reported','documented','payment_verified'].includes(row.evidence))
   invalid('money_requires_paid_stage_and_outcome_evidence');
  if(row.currency!=='USD')invalid('usd_required');
 }else if(row.currency!==undefined&&row.currency!==null)invalid('currency_without_amount');
 // Never backfill a campaign-specific *paid* outcome from a URL, email
 // draft, click, or distribution receipt. It needs an owner-supported first
 // completed paid visit and a separate source assertion.
 if(row.first_time_only===true){
  if(row.stage!=='completed_paid'||row.source_type!=='owner_aggregate'||
    !['client_reported','documented','payment_verified'].includes(row.evidence)||
    row.count===0)invalid('first_paid_requires_owner_outcome');
 }
 if(row.source_signal!==undefined&&row.source_signal!==null){
  if(row.first_time_only!==true||row.stage!=='completed_paid'||
    !knownCampaignSource(row.source,row.campaign))
   invalid('source_signal_requires_owner_first_paid_and_matching_campaign');
 }
 if(row.stage==='completed_paid'&&row.campaign!=null&&row.source_signal==null)
  invalid('paid_campaign_without_owner_source_confirmation');
 if(row.stage!=='completed_paid'&&
   (row.first_time_only!==undefined&&row.first_time_only!==null||
    row.source_signal!==undefined&&row.source_signal!==null))
  invalid('paid_only_outcome_fields');
 // Money received by a customer is NOT Evercraft's revenue, and reporting
 // cannot infer causal lift from source-associated outcomes.
 return Object.freeze({day:row.day,source:row.source,source_type:row.source_type,
  stage:row.stage,count:row.count,evidence:row.evidence,
  evidence_ref:row.evidence_ref,campaign:row.campaign??null,
  amount_cents:row.amount_cents??null,currency:row.currency??null,
  first_time_only:row.first_time_only??null,source_signal:row.source_signal??null});
}
export function summarizeGrowth(rows,{baseline=null}={}){
 if(!Array.isArray(rows))invalid('rows_must_be_array');
 const ids=new Set(),ownerPaidEvidence=new Set(),
  counts=Object.fromEntries(STAGES.map(stage=>[stage,0]));
 const groups={};
 let observedAmount=0,hasAmount=false;
 const normalized=rows.map(normalizeGrowthRow);
 for(const row of normalized){
  const id=[row.day,row.source,row.source_type,row.stage,row.evidence_ref,row.campaign].join('|');
  if(ids.has(id))invalid('duplicate_aggregate_evidence');
  ids.add(id);
  if(row.source_type==='owner_aggregate'&&row.stage==='completed_paid'){
   // A single owner confirmation cannot be credited to several campaigns.
   // Require different supporting source evidence for every aggregate.
   const proof=row.evidence_ref;
   if(ownerPaidEvidence.has(proof))invalid('duplicate_owner_paid_outcome_evidence');
   ownerPaidEvidence.add(proof);
  }
  counts[row.stage]+=row.count;
  const group=groups[row.source]??={};
  group[row.stage]=(group[row.stage]??0)+row.count;
  if(row.amount_cents!==null){observedAmount+=row.amount_cents;hasAmount=true;}
 }
 const firstTime=normalized.filter(r=>r.stage==='completed_paid'&&r.first_time_only===true);
 const sourceAssociated=firstTime.filter(r=>r.source_signal!==null);
 const countOrNull=group=>group.length?
  group.reduce((sum,r)=>sum+r.count,0):null;
 const amountOrNull=group=>group.length&&group.every(r=>r.amount_cents!==null)?
  group.reduce((sum,r)=>sum+r.amount_cents,0):null;
 let baselineResult=null;
 if(baseline!==null){
  const pre=integer(baseline.before_completed_paid,'before_completed_paid');
  const post=integer(baseline.after_completed_paid,'after_completed_paid');
  const daysBefore=integer(baseline.before_days,'before_days');
  const daysAfter=integer(baseline.after_days,'after_days');
  if(!daysBefore||!daysAfter)invalid('baseline_days_required');
  const beforeRate=pre/daysBefore,afterRate=post/daysAfter;
  baselineResult={before_daily_paid_jobs:beforeRate,after_daily_paid_jobs:afterRate,
   observed_daily_difference:afterRate-beforeRate,
   causal_lift_established:false,
   notes:'Descriptive comparison only. Seasonality, capacity, referrals and other marketing may explain changes.'};
 }
 return {schema:'evercraft.client001.growth-summary.v1',rows:normalized.length,
  stage_counts:counts,by_source:groups,
  documented_or_reported_customer_gross_cents:hasAmount?observedAmount:null,
  baseline:baselineResult,
  owner_supported_first_time_paid_jobs:countOrNull(firstTime),
  owner_supported_campaign_associated_first_time_paid_jobs:countOrNull(sourceAssociated),
  owner_supported_campaign_associated_customer_gross_cents:amountOrNull(sourceAssociated),
  campaign_association_not_causal_lift:true,
  campaign_tag_alone_never_paid_outcome:true,
  owner_outcome_confirmation_not_independent_payment_verification:true,
  evercraft_fee_or_commission_cents:null,
  verified_incremental_revenue_cents:null,
  unknown_is_not_zero:true,
  distinct_people_not_proven:true,
  cta_not_a_call_or_booking:true,
  reported_source_not_causal_attribution:true,
  requires_separate_fee_agreement:true};
}
