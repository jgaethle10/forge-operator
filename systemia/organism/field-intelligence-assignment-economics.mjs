// FIELD-001: evaluate a proposed assignment, not an earned payment.
// Amounts are integer cents. Unknown inputs fail closed. No external actions.
const money=n=>Number.isSafeInteger(n)&&n>=0&&n<=100000000;
const minutes=n=>Number.isSafeInteger(n)&&n>=0&&n<=100000;
export function assessFieldAssignment(input){
 const x=input||{};
 const blockers=[];
 for(const key of ['source_rechecked','scope_confirmed','engagement_terms_confirmed','eligibility_confirmed','rights_confirmed','capacity_confirmed','written_payment_terms_confirmed']){
  if(x[key]!==true)blockers.push(key);
 }
 for(const key of ['gross_cents','direct_cost_cents','travel_cost_cents','fee_cents','upfront_cost_cents','minimum_net_hourly_cents']){
  if(!money(x[key]))blockers.push(key+'_unknown_or_invalid');
 }
 for(const key of ['production_minutes','travel_minutes','revision_minutes','administration_minutes']){
  if(!minutes(x[key]))blockers.push(key+'_unknown_or_invalid');
 }
 if(!Number.isSafeInteger(x.payout_days)||x.payout_days<0||x.payout_days>365)blockers.push('payout_days_unknown_or_invalid');
 if(money(x.upfront_cost_cents)&&x.upfront_cost_cents>0)blockers.push('upfront_spend_not_authorized');
 let estimate=null;
 if(['gross_cents','direct_cost_cents','travel_cost_cents','fee_cents','upfront_cost_cents','minimum_net_hourly_cents'].every(k=>money(x[k]))&&
 ['production_minutes','travel_minutes','revision_minutes','administration_minutes'].every(k=>minutes(x[k]))){
  const total=x.production_minutes+x.travel_minutes+x.revision_minutes+x.administration_minutes;
  if(total===0)blockers.push('zero_time_invalid');
  else{
   const cost=x.direct_cost_cents+x.travel_cost_cents+x.fee_cents+x.upfront_cost_cents;
   const net=x.gross_cents-cost;
   const hourly=Math.floor(net*60/total);
   estimate={gross_cents:x.gross_cents,estimated_cost_cents:cost,estimated_net_cents:net,
    estimated_net_hourly_cents:hourly,total_minutes:total,before_tax:true};
   if(net<=0)blockers.push('nonpositive_net');
   if(hourly<x.minimum_net_hourly_cents)blockers.push('below_minimum_net_hourly');
  }
 }
 return {schema:'evercraft.field-intelligence.assignment-economics.v1',status:blockers.length?'held':'reviewable_estimate',
  blockers,estimate,payout_days:Number.isSafeInteger(x.payout_days)&&x.payout_days>=0&&x.payout_days<=365?x.payout_days:null,
  earned_revenue_cents:0,payment_verified:false,assignment_accepted:false,application_authorized:false,
  outreach_authorized:false,execution_authorized:false,revenue_desk_admission_authorized:false};
}
