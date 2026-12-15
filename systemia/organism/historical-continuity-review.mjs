// Historical identity evidence must remain distinct from the current owner roster.
const id=x=>typeof x==='string'&&x.length>0&&x.length<=240;
const uniq=a=>new Set(a).size===a.length;
const order=(a,b)=>a<b?-1:a>b?1:0;
const dispositions=new Set(['completed','superseded','cancelled','retired','paused']);
export function reviewHistoricalContinuity({packet,observation,tick}={}){
 const m=packet?.mission_records,p=packet?.standing_programs,rows=observation?.rows;
 if(packet?.schema!=='evercraft.systemia.historical-estate-identity-snapshot.v1'||
    packet.source!=='base44_legacy_mission_ledger_and_standing_program'||packet.complete_current_estate!==false||
    !Array.isArray(m)||m.length<1||m.length>2000||!Array.isArray(p)||p.length>2000||
    packet.source_counts?.mission_records!==m.length||packet.source_counts?.standing_programs!==p.length||
    !m.every(x=>x&&id(x.id)&&id(x.mission_key)&&id(x.status))||
    !p.every(x=>x&&id(x.id)&&id(x.mission_key)&&id(x.program_key)&&id(x.status))||
    !uniq(m.map(x=>x.id))||!uniq(p.map(x=>x.id))||
    observation?.schema!=='evercraft.systemia.continuation-inventory-observation.v1'||
    observation.coverage_verified!==false||observation.execution_authorized!==false||
    !Array.isArray(rows)||rows.length>4000||!rows.every(r=>r&&id(r.mission_key)&&typeof r.expected==='boolean')||
    !uniq(rows.map(r=>r.mission_key))||!Number.isSafeInteger(tick)||tick<0)
  throw Error('invalid historical continuity evidence');
 const hist=new Map(),programs=new Map(),current=new Map(rows.map(r=>[r.mission_key,r]));
 for(const r of m){if(!hist.has(r.mission_key))hist.set(r.mission_key,[]);hist.get(r.mission_key).push(r)}
 for(const r of p){if(!programs.has(r.mission_key))programs.set(r.mission_key,[]);programs.get(r.mission_key).push(r)}
 const keys=[...new Set([...hist.keys(),...programs.keys()])].sort(order);
 const items=keys.map(mission_key=>{
  const records=hist.get(mission_key)||[],standing=programs.get(mission_key)||[],o=current.get(mission_key);
  const statuses=[...new Set(records.map(r=>r.status))].sort(order);
  const actions=[];
  if(records.length>1)actions.push(statuses.length>1?'resolve_historical_status_conflict':'reconcile_duplicate_historical_records');
  if([...records,...standing].some(r=>dispositions.has(r.status)))actions.push('review_founder_disposition_receipt');
  if(!records.length)actions.push('recover_missing_historical_mission_record');
  if(!o?.expected)actions.push('review_historical_identity_against_owner_roster');
  else if(!Number.isSafeInteger(o.goal_revision))actions.push('recover_original_admission_or_checkpoint');
  else actions.push('review_current_continuation_evidence');
  return {mission_key,historical_record_count:records.length,standing_program_count:standing.length,
   historical_statuses:statuses,current_owner_roster_member:o?.expected===true,
   current_observation_present:!!o,current_checkpoint_reported:Number.isSafeInteger(o?.goal_revision),
   review_actions:actions,retirement_verified:false,execution_authorized:false};
 });
 const pages=Math.max(1,Math.ceil(items.length/8)),page=tick%pages;
 return {schema:'evercraft.systemia.historical-continuity-tick-review.v1',
  historical_mission_keys:hist.size,historical_or_program_keys:keys.length,
  current_owner_roster_matches:items.filter(x=>x.current_owner_roster_member).length,
  historical_keys_outside_owner_roster:items.filter(x=>!x.current_owner_roster_member).length,
  current_checkpoint_reports:items.filter(x=>x.current_checkpoint_reported).length,
  page,pages,batch:items.slice(page*8,page*8+8),
  authoritative_roster:false,coverage_verified:false,execution_authorized:false,dispatches:0};
}

// Summarize only consecutive private review windows under identical input
// lineage. A gap, hold, or changed roster/binding resets the review window.
// This is review accounting, not an execution receipt or proof of completion.
export function summarizeHistoricalReviewWindow({review,tick,sourceSha256,rosterSha256,bindingSha256,previous}={}){
 const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 const n=review?.historical_or_program_keys,pages=review?.pages;
 if(review?.schema!=='evercraft.systemia.historical-continuity-tick-review.v1'||
    !Number.isSafeInteger(n)||n<1||n>4000||pages!==Math.ceil(n/8)||
    !Number.isSafeInteger(tick)||tick<0||review.page!==tick%pages||
    !Array.isArray(review.batch)||review.batch.length!==Math.min(8,n-review.page*8)||
    !review.batch.every(r=>r&&id(r.mission_key))||!uniq(review.batch.map(r=>r.mission_key))||
    ![sourceSha256,rosterSha256,bindingSha256].every(hash))
  throw Error('invalid historical review window');
 const p=previous?.historical_recovery_review;
 const w=p?.review_window;
 const same=previous?.company_tick===tick-1&&p?.status==='private_review_prepared'&&
  p.source_sha256===sourceSha256&&previous.expected_source_sha256===rosterSha256&&
  previous.binding_source_sha256===bindingSha256&&p.historical_or_program_keys===n&&p.pages===pages&&
  p.page===(tick-1)%pages&&w?.schema==='evercraft.systemia.historical-review-window.v1'&&
  w.last_tick===tick-1&&Number.isSafeInteger(w.consecutive_ticks)&&w.consecutive_ticks>=1&&
  w.consecutive_ticks<=pages&&w.consecutive_ticks<=tick;
 const count=same?Math.min(pages,w.consecutive_ticks+1):1;
 let reviewed=0;
 for(let i=0;i<count;i++){
  const page=(tick-i)%pages;
  reviewed+=Math.min(8,n-page*8);
 }
 return {schema:'evercraft.systemia.historical-review-window.v1',last_tick:tick,
  lineage_continued:!!same,consecutive_ticks:count,required_pages:pages,
  historical_keys_in_review_window:reviewed,historical_keys_remaining_in_window:n-reviewed,
  historical_review_window_complete:reviewed===n,
  independent_review_verified:false,current_estate_coverage_verified:false,
  engineering_progress_implied:false,execution_authorized:false};
}
