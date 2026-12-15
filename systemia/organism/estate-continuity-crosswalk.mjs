// Join existing historical recovery and resident observations by exact mission key.
// Produces review candidates only; no admission, execution, or retirement.
const key=v=>typeof v==='string'&&v.length>0&&v.length<=240;
const unique=a=>new Set(a).size===a.length;
const order=(a,b)=>a<b?-1:a>b?1:0;
const liveStatuses=new Set(['fresh_cycle_completion_observed','resident_start_observed_not_health_proof','cycle_start_observed_not_completion','cycle_completion_stale','observed_disabled','observed_held','observed_failed','source_service_not_observed','resident_mode_mismatch','current_receipt_missing_or_unmatched','receipt_state_mismatch']);
const priorities=['critical','high','normal','unclassified'];
export function crosswalkEstateContinuity({historical,resident}={}){
 if(historical?.schema!=='evercraft.systemia.historical-estate-recovery-review.v1'||
    resident?.schema!=='evercraft.systemia.resident-estate-reconciliation.v1'||
    historical.execution_authorized!==false||resident.execution_authorized!==false||
    historical.coverage_verified!==false||resident.coverage_verified!==false||
    !Array.isArray(historical.items)||historical.items.length>4000||
    !Array.isArray(resident.rows)||resident.rows.length>500||
    !historical.items.every(x=>x&&key(x.mission_key)&&priorities.includes(x.priority)&&
      Array.isArray(x.review_actions)&&x.review_actions.length<=32&&x.review_actions.every(key)&&
      Array.isArray(x.historical_record_ids)&&x.historical_record_ids.length<=2000&&x.historical_record_ids.every(key)&&
      x.execution_authorized===false&&x.admission_verified===false&&x.retirement_verified===false)||
    !resident.rows.every(x=>x&&key(x.service_key)&&(x.mission_key===null||key(x.mission_key))&&
      liveStatuses.has(x.status)&&x.admission_verified===false&&x.work_outcome_verified===false)||
    !unique(historical.items.map(x=>x.mission_key))||
    !unique(resident.rows.map(x=>x.service_key)))throw Error('invalid estate evidence crosswalk');
 const hist=new Map(historical.items.map(x=>[x.mission_key,x]));
 const byMission=new Map(),unassociated=[];
 for(const row of resident.rows){
  const service={service_key:row.service_key,status:row.status,
    process_completion_observed:row.status==='fresh_cycle_completion_observed'&&row.fresh_successful_cycle===true&&row.receipt_matched===true};
  if(row.mission_key===null){unassociated.push({...service,review_action:'recover_explicit_mission_association',execution_authorized:false});continue;}
  if(!byMission.has(row.mission_key))byMission.set(row.mission_key,[]);
  byMission.get(row.mission_key).push(service);
 }
 const keys=[...new Set([...hist.keys(),...byMission.keys()])].sort(order);
 if(keys.length>4500)throw Error('crosswalk bound');
 const rows=keys.map(mission_key=>{
  const h=hist.get(mission_key),services=(byMission.get(mission_key)||[]).sort((a,b)=>order(a.service_key,b.service_key));
  const historicalRecordPresent=!!h?.historical_record_ids.length;
  const actions=new Set(h?.review_actions||[]);
  if(!h)actions.add('recover_current_lineage_or_prepare_new_admission_review');
  if(!historicalRecordPresent)actions.add('review_current_source_identity');
  if(!services.length)actions.add('recover_resident_or_external_work_evidence');
  if(services.some(s=>!s.process_completion_observed))actions.add('review_service_state_or_independent_outcome');
  if(services.some(s=>s.process_completion_observed))actions.add('verify_work_artifact_and_original_admission');
  return {mission_key,priority:h?.priority||'unclassified',
   historical_record_present:historicalRecordPresent,source_service_count:services.length,
   fresh_process_completions:services.filter(s=>s.process_completion_observed).length,
   services,review_actions:[...actions].sort(order),
   admission_verified:false,work_outcome_verified:false,retirement_verified:false,execution_authorized:false};
 });
 const counts={candidate_mission_keys:rows.length,historical_mission_keys:rows.filter(r=>r.historical_record_present).length,
  exact_historical_resident_matches:rows.filter(r=>r.historical_record_present&&r.source_service_count>0).length,
  source_service_only_mission_keys:rows.filter(r=>!r.historical_record_present&&r.source_service_count>0).length,
  historical_without_resident_association:rows.filter(r=>r.historical_record_present&&r.source_service_count===0).length,
  missions_with_fresh_process_completion:rows.filter(r=>r.fresh_process_completions>0).length,
  unassociated_services:unassociated.length,independently_verified_work:0};
 return {schema:'evercraft.systemia.estate-continuity-crosswalk.v1',counts,rows,
  unassociated_services:unassociated.sort((a,b)=>order(a.service_key,b.service_key)),
  coverage_verified:false,authoritative_roster:false,execution_authorized:false,dispatches:0,new_scheduler_created:false};
}
