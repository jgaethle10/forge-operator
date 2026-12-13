// Pure daily acquisition review. Existing discovery, Passport and Interaction Ledger remain authoritative.
// Counts evidence-backed screenings, not contact permissions, delivery, sales or revenue.
export const DAILY_LANE_TARGETS=Object.freeze({buyer_request:150,agency_overflow:100,public_problem:100,permissioned_inbound:50});
const validDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const key=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9:_-]{0,127}$/.test(s);
const lanes=Object.keys(DAILY_LANE_TARGETS);
const validLane=s=>lanes.includes(s);
const validEvidence=s=>{try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password&&!!u.hostname;}catch{return false;}};
// Paid-demand evidence is reviewer-supplied, not independently authenticated.
// It is stricter than generic review readiness and never authorizes work or contact.
function paidDemandHold(r,dayOf,day){
 const e=r.paid_demand_evidence;
 if(!e||typeof e!=='object'||Array.isArray(e))return 'missing_paid_evidence';
 const prohibited=u=>{try{const h=new URL(u).hostname.toLowerCase().replace(/\.$/,'');return h==='upwork.com'||h.endsWith('.upwork.com');}catch{return false;}};
 if(prohibited(r.source_url)||prohibited(e.terms_url)||e.channel_allowed!==true||e.no_application_fee!==true)return 'channel_or_fee_hold';
 if(e.original_source_verified!==true||e.current_status!=='open'||dayOf(e.verified_at)!==day||Date.parse(e.verified_at)>Date.parse(r.screened_at))return 'source_or_freshness_hold';
 if(!key(e.payer_key)||e.payer_verified!==true||e.entity_eligible!==true||e.ai_rules_reviewed!==true||e.scope_verified!==true)return 'payer_scope_or_eligibility_hold';
 if(!validEvidence(e.terms_url)||e.payment_terms_verified!==true||!['fixed_price','hourly','funded_milestone'].includes(e.payment_basis)||e.contingent!==false||e.competitive!==false)return 'payment_terms_hold';
 return null;
}
export function reviewDailyAcquisition({day,timeZone='America/Los_Angeles',records=[]}={}){
 if(!validDate(day)||!Array.isArray(records)||records.length>20000)throw Error('invalid_daily_review_input');
 const formatter=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
 const dayOf=t=>{if(typeof t!=='string'||!/(Z|[+-]\d\d:\d\d)$/.test(t)||!Number.isFinite(Date.parse(t)))return null;const p=Object.fromEntries(formatter.formatToParts(new Date(t)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
 const groups=new Map(),holds={},paidDemandHolds={};
 const hold=reason=>{holds[reason]=(holds[reason]||0)+1;};
 for(const r of records){
  if(!key(r?.opportunity_key)){hold('invalid_identity');continue;}
  if(dayOf(r.screened_at)!==day){hold('outside_review_day_or_invalid_time');continue;}
  if(!groups.has(r.opportunity_key))groups.set(r.opportunity_key,[]);
  groups.get(r.opportunity_key).push(r);
 }
 const counts=Object.fromEntries(lanes.map(l=>[l,{target:DAILY_LANE_TARGETS[l],screened:0,review_ready:0,suppressed:0,paid_demand_ready:0}]));
 let duplicates=0;
 for(const rows of groups.values()){
  duplicates+=rows.length-1;
  const assigned=new Set(rows.map(r=>r.lane));
  if(assigned.size!==1||!validLane(rows[0].lane)){hold('lane_conflict_or_invalid_lane');continue;}
  const c=counts[rows[0].lane];
  if(rows.some(r=>!validEvidence(r.source_url)||r.screened!==true)){hold('missing_screening_evidence');continue;}
  c.screened++;
  // A later positive signal never overrides suppression or an unresolved identity conflict.
  if(rows.some(r=>r.suppressed===true||r.opted_out===true||r.bounced===true)){c.suppressed++;continue;}
  // This is review readiness only, not authorization to contact.
  if(rows.every(r=>r.offer_fit===true&&r.route_verified===true&&r.channel_rules_reviewed===true&&r.identity_verified===true)){
   c.review_ready++;
   const reasons=new Set(rows.map(r=>paidDemandHold(r,dayOf,day)).filter(Boolean));
   if(!reasons.size&&new Set(rows.map(r=>r.paid_demand_evidence.payer_key)).size!==1)reasons.add('payer_conflict');
   if(!reasons.size)c.paid_demand_ready++;
   else for(const reason of reasons)paidDemandHolds[reason]=(paidDemandHolds[reason]||0)+1;
  }
  else hold('qualification_incomplete');
 }
 const totals=Object.values(counts).reduce((a,c)=>({screened:a.screened+c.screened,review_ready:a.review_ready+c.review_ready,suppressed:a.suppressed+c.suppressed,paid_demand_ready:a.paid_demand_ready+c.paid_demand_ready}),{screened:0,review_ready:0,suppressed:0,paid_demand_ready:0});
 return {schema:'evercraft.proof-first-sales.daily-acquisition-review.v1',day,time_zone:timeZone,targets:400,records_received:records.length,duplicate_rows:duplicates,lanes:counts,totals,holds,paid_demand_holds:paidDemandHolds,paid_demand_evidence_authenticated:false,coverage_complete:false,review_only:true,outreach_authorized:false,payment_verified:false};
}
