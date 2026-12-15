// Historical evidence reconciliation for the existing Systemia integration review.
// No admission, worker, scheduler, retirement, or authority side effect.
const valid=x=>typeof x==='string'&&x.length>0&&x.length<=240;
const unique=a=>new Set(a).size===a.length;
const refs=x=>Array.isArray(x)?x.filter(v=>typeof v==='string'&&v.length>0):[];
const priorities=['critical','high','normal'];
const terminal=new Set(['completed','superseded','cancelled','retired']);
const order=(a,b)=>a<b?-1:a>b?1:0;
export function reviewHistoricalEstate({missionRecords,standingPrograms,observations=[]}={}){
 if(!Array.isArray(missionRecords)||missionRecords.length>2000||
    !Array.isArray(standingPrograms)||standingPrograms.length>2000||
    !Array.isArray(observations)||observations.length>4000||
    !missionRecords.every(r=>r&&valid(r.id)&&valid(r.mission_key)&&valid(r.status))||
    !standingPrograms.every(r=>r&&valid(r.id)&&valid(r.program_key)&&valid(r.mission_key)&&valid(r.status))||
    !observations.every(r=>r&&valid(r.mission_key)&&['original_plan_candidates','goal_checkpoint_candidates','source_workflow_refs'].every(k=>r[k]===undefined||
      (Array.isArray(r[k])&&r[k].length<=2000&&r[k].every(valid)&&unique(r[k]))))||
    !unique(missionRecords.map(r=>r.id))||!unique(standingPrograms.map(r=>r.id))||
    !unique(observations.map(r=>r.mission_key)))throw Error('invalid historical recovery input');
 const ms=new Map(),ps=new Map(),os=new Map(observations.map(r=>[r.mission_key,r]));
 for(const r of missionRecords){if(!ms.has(r.mission_key))ms.set(r.mission_key,[]);ms.get(r.mission_key).push(r)}
 for(const r of standingPrograms){if(!ps.has(r.mission_key))ps.set(r.mission_key,[]);ps.get(r.mission_key).push(r)}
 const keys=[...new Set([...ms.keys(),...ps.keys(),...os.keys()])].sort(order);
 if(keys.length>4000)throw Error('estate review bound');
 const items=keys.map(mission_key=>{
  const m=ms.get(mission_key)||[],p=ps.get(mission_key)||[],o=os.get(mission_key)||{};
  const states=[...new Set(m.map(r=>r.status))].sort(order);
  const plans=o.original_plan_candidates||[],goals=o.goal_checkpoint_candidates||[],workflows=o.source_workflow_refs||[];
  const priority=priorities.find(v=>[...m,...p].some(r=>r.priority===v))||'unclassified';
  const terminal_review=m.some(r=>terminal.has(r.status))||p.some(r=>r.status==='paused'||terminal.has(r.status));
  const evidence={
   historical_next_actions:m.reduce((n,r)=>n+refs(r.next_actions).length,0),
   historical_blockers:m.reduce((n,r)=>n+refs(r.blockers).length,0),
   historical_evidence_refs:m.reduce((n,r)=>n+refs(r.evidence_refs).length,0),
   historical_checkpoint_refs:m.reduce((n,r)=>n+refs(r.checkpoint_refs).length,0),
   historical_acceptance_tests:m.reduce((n,r)=>n+refs(r.acceptance_tests).length,0),
   historical_program_deliverables:p.reduce((n,r)=>n+refs(r.deliverables).length,0),
   historical_program_quality_gates:p.reduce((n,r)=>n+refs(r.quality_gates).length,0)
  };
  const actions=[];
  if(m.length>1)actions.push(states.length>1?'resolve_conflicting_historical_status':'reconcile_duplicate_historical_rows');
  if(terminal_review)actions.push('review_founder_disposition_receipt');
  if(p.length&&!m.length)actions.push('recover_missing_historical_mission_link');
  if(plans.length>1||goals.length>1)actions.push('resolve_ambiguous_current_custody');
  else if(plans.length===1&&goals.length===1)actions.push('verify_exact_original_and_goal_binding');
  else if(goals.length===1)actions.push('recover_original_admission_bytes');
  else if(plans.length===1)actions.push('locate_existing_goal_checkpoint');
  else actions.push('recover_current_lineage_or_prepare_new_admission_review');
  if(!workflows.length)actions.push('identify_current_source_workflow');
  if(!evidence.historical_next_actions&&!evidence.historical_program_deliverables)
   actions.push('recover_objective_and_next_action_evidence');
  return {mission_key,priority,historical_record_ids:m.map(r=>r.id).sort(order),
   historical_statuses:states,historical_program_keys:[...new Set(p.map(r=>r.program_key))].sort(order),
   source_workflow_count:workflows.length,original_plan_candidate_count:plans.length,
   goal_checkpoint_candidate_count:goals.length,evidence,review_actions:actions,
   retirement_verified:false,admission_verified:false,execution_authorized:false};
 });
 items.sort((a,b)=>{
  const rank=v=>v==='unclassified'?3:priorities.indexOf(v);
  return rank(a.priority)-rank(b.priority)||order(a.mission_key,b.mission_key);
 });
 const action_counts={};
 for(const row of items)for(const action of row.review_actions)action_counts[action]=(action_counts[action]||0)+1;
 return {schema:'evercraft.systemia.historical-estate-recovery-review.v1',
  historical_mission_records:missionRecords.length,historical_unique_mission_keys:ms.size,
  standing_programs:standingPrograms.length,observed_candidate_keys:items.length,
  action_counts,items,coverage_verified:false,authoritative_roster:false,
  admission_authority:false,execution_authorized:false,dispatches:0,new_scheduler_created:false};
}
