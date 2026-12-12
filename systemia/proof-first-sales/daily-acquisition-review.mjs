// Pure daily acquisition review. Existing discovery, Passport and Interaction Ledger remain authoritative.
// Counts evidence-backed screenings, not contact permissions, delivery, sales or revenue.
export const DAILY_LANE_TARGETS=Object.freeze({buyer_request:150,agency_overflow:100,public_problem:100,permissioned_inbound:50});
const validDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const key=s=>typeof s==='string'&&/^[a-z0-9][a-z0-9:_-]{0,127}$/.test(s);
const lanes=Object.keys(DAILY_LANE_TARGETS);
const validLane=s=>lanes.includes(s);
const validEvidence=s=>{try{const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password&&!!u.hostname;}catch{return false;}};
export function reviewDailyAcquisition({day,timeZone='America/Los_Angeles',records=[]}={}){
 if(!validDate(day)||!Array.isArray(records)||records.length>20000)throw Error('invalid_daily_review_input');
 const formatter=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
 const dayOf=t=>{if(typeof t!=='string'||!/(Z|[+-]\d\d:\d\d)$/.test(t)||!Number.isFinite(Date.parse(t)))return null;const p=Object.fromEntries(formatter.formatToParts(new Date(t)).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
 const groups=new Map(),holds={};
 const hold=reason=>{holds[reason]=(holds[reason]||0)+1;};
 for(const r of records){
  if(!key(r?.opportunity_key)){hold('invalid_identity');continue;}
  if(dayOf(r.screened_at)!==day){hold('outside_review_day_or_invalid_time');continue;}
  if(!groups.has(r.opportunity_key))groups.set(r.opportunity_key,[]);
  groups.get(r.opportunity_key).push(r);
 }
 const counts=Object.fromEntries(lanes.map(l=>[l,{target:DAILY_LANE_TARGETS[l],screened:0,review_ready:0,suppressed:0}]));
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
  if(rows.every(r=>r.offer_fit===true&&r.route_verified===true&&r.channel_rules_reviewed===true&&r.identity_verified===true))c.review_ready++;
  else hold('qualification_incomplete');
 }
 const totals=Object.values(counts).reduce((a,c)=>({screened:a.screened+c.screened,review_ready:a.review_ready+c.review_ready,suppressed:a.suppressed+c.suppressed}),{screened:0,review_ready:0,suppressed:0});
 return {schema:'evercraft.proof-first-sales.daily-acquisition-review.v1',day,time_zone:timeZone,targets:400,records_received:records.length,duplicate_rows:duplicates,lanes:counts,totals,holds,coverage_complete:false,review_only:true,outreach_authorized:false,payment_verified:false};
}
