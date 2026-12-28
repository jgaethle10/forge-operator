// Source-only review of owner-confirmed hackathon welcomes on the EXISTING company clock.
// No account login, network fetch, payment, submission, worker, or scheduler.
import fs from 'node:fs';
import path from 'node:path';

const KEY=/^[a-z0-9][a-z0-9-]{2,90}$/;
const UTC=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const ALLOWED=new Set([
  'deckthepixels.devpost.com','qnx.devpost.com','codegeist2026.devpost.com',
  'cloud9.devpost.com','twilio.devpost.com'
]);

export function planHackathonIntake(registry,{now=new Date(),limit=3}={}){
  if(registry?.schema!=='evercraft.kaidance.hackathon-intake.v1'||
     registry?.authority!=='official_rules_and_owner_registration_welcome_only'||
     !Array.isArray(registry.records)||registry.records.length>24||
     registry.records.length===0)throw Error('hackathon_registry_invalid');
  const at=now instanceof Date?now:new Date(now);
  if(!Number.isFinite(at.getTime())||!Number.isInteger(limit)||limit<1||limit>10)
    throw Error('hackathon_review_clock_or_limit_invalid');
  const seen=new Set();
  const rows=registry.records.map(r=>{
    if(!KEY.test(r?.key)||seen.has(r.key))throw Error('hackathon_key_invalid_or_duplicate');
    seen.add(r.key);
    if(typeof r.name!=='string'||r.name.length>110||
       !UTC.test(r.deadline_utc||'')||
       !Number.isFinite(Date.parse(r.deadline_utc))||
       new Date(r.deadline_utc).toISOString()!==r.deadline_utc.replace('Z','.000Z'))
      throw Error('hackathon_deadline_invalid');
    let url;
    try{url=new URL(r.official_url)}catch{throw Error('hackathon_official_url_invalid')}
    if(url.protocol!=='https:'||url.username||url.password||
       !ALLOWED.has(url.hostname)||url.pathname!=='/rules')
      throw Error('hackathon_official_url_invalid');
    if(!Number.isInteger(r.cash_prize_pool_usd)||r.cash_prize_pool_usd<0||
       r.registration_state!=='welcome_email_observed'||
       r.eligibility_state!=='unverified'||
       r.submission_state!=='not_verified'||
       r.prior_source_reuse!=='requires_rules_review'||
       typeof r.next_gate!=='string'||r.next_gate.length<18||
       !Array.isArray(r.required_technology)||r.required_technology.length<1||
       r.required_technology.some(x=>typeof x!=='string'||!KEY.test(x)))
      throw Error('hackathon_authority_or_terms_invalid');
    const remaining_ms=Date.parse(r.deadline_utc)-at.getTime();
    return {
      key:r.key,name:r.name,official_rules:r.official_url,deadline_utc:r.deadline_utc,
      days_remaining:Math.max(0,Math.ceil(remaining_ms/86400000)),
      deadline_state:remaining_ms>0?'upcoming':'passed',
      registration_evidence:'welcome_email_observed_not_portal_admission',
      eligibility_verified:false,submission_verified:false,
      award_verified:false,prize_cash_received_verified:false,
      possible_prize_pool_usd:r.cash_prize_pool_usd,
      next_gate:r.next_gate,source_reuse_approval_required:true,
      execution_authorized:false
    };
  }).sort((a,b)=>Date.parse(a.deadline_utc)-Date.parse(b.deadline_utc)||a.key.localeCompare(b.key));
  const active=rows.filter(x=>x.deadline_state==='upcoming');
  // Review only: no duplicate tasks are created; this is a fresh snapshot per existing tick.
  const candidates=active.slice(0,limit).map(row=>({
    work_key:'hackathon:'+row.key+':rules-and-submission-gate',
    lane_key:'hackathon-prizes',priority:1,
    action:'verify_eligibility_required_technology_and_actual_working_submission',
    evidence_ref:row.official_rules,deadline:row.deadline_utc,
    owner_next_gate:row.next_gate,
    authority:'founder_review_required',
    execution_authorized:false,submission_authorized:false,
    budget_authorized:false,
    reward_received:false
  }));
  return {schema:'evercraft.kaidance.hackathon-intake-report.v1',
    source_status:'owner_welcome_emails_and_official_rules_only',
    observed_at:at.toISOString(),registered_welcome_emails_observed:rows.length,
    portal_eligibility_verified:0,submissions_verified:0,awards_verified:0,
    actual_cash_receipts_verified:0,
    candidate_count:candidates.length,
    requires_further_rules_review:true,
    no_new_scheduler:true,no_execution_authority:true,projects:rows,candidates};
}

export function inspectHackathonIntake({root,now=new Date()}={}){
  try{
    if(typeof root!=='string'||!path.isAbsolute(root))throw Error('source_root_invalid');
    const p=path.join(root,'registry/kaidance-hackathon-intake.v1.json');
    const st=fs.lstatSync(p);
    if(!st.isFile()||st.isSymbolicLink()||st.size>120000)
      throw Error('registry_file_unsafe');
    return planHackathonIntake(JSON.parse(fs.readFileSync(p,'utf8')),{now});
  }catch{
    return {schema:'evercraft.kaidance.hackathon-intake-report.v1',
      source_status:'held_registry_unavailable_or_invalid',
      registered_welcome_emails_observed:0,portal_eligibility_verified:0,
      submissions_verified:0,awards_verified:0,actual_cash_receipts_verified:0,
      candidate_count:0,no_new_scheduler:true,no_execution_authority:true,
      projects:[],candidates:[]};
  }
}
