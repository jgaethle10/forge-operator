// Reconcile exact source service bindings with observed supervisor receipts.
// Read-only classification. No admission, execution, scheduler, or retirement.
const valid=v=>typeof v==='string'&&v.length>0&&v.length<=240;
const time=v=>typeof v==='string'?Date.parse(v):NaN;
const hash=v=>typeof v==='string'&&/^sha256:[a-f0-9]{64}$/.test(v);
const modes=new Set(['cycle','resident']);
const types=new Set(['cycle.started','cycle.completed','cycle.held','cycle.disabled','resident.started','resident.exited','resident.stopped','resident.held','resident.disabled','supervisor.started','supervisor.stopped','deployment.receipt.bound']);
export function reconcileResidentEstate({services,manifests,health,receipts,startupAt,now,verifyReceipt}={}){
 const start=time(startupAt),clock=time(now);
 if(!Number.isFinite(start)||!Number.isFinite(clock)||start>clock||
    !Array.isArray(services)||services.length>500||
    !Array.isArray(manifests)||manifests.length>500||
    !Array.isArray(receipts)||receipts.length>50000||
    !services.every(s=>s&&valid(s.service_key)&&valid(s.manifest)&&modes.has(s.mode))||
    new Set(services.map(s=>s.service_key)).size!==services.length||
    !manifests.every(m=>m&&valid(m.path)&&m.schema==='evercraft.systemia.workflow-manifest.v1')||
    new Set(manifests.map(m=>m.path)).size!==manifests.length||
    typeof verifyReceipt!=='function')throw Error('invalid resident reconciliation inputs');
 if(health?.schema!=='evercraft.systemia.resident-supervisor-health.v1'||health.running!==true||
    !Array.isArray(health.services)||health.services.length>500||
    !health.services.every(s=>s&&valid(s.service_key))||
    new Set(health.services.map(s=>s.service_key)).size!==health.services.length||
    health.service_count!==health.services.length||
    !Number.isFinite(time(health.observed_at))||time(health.observed_at)<start||time(health.observed_at)>clock)
  throw Error('invalid current supervisor observation');
 const source=new Map(manifests.map(m=>[m.path,m]));
 const observed=new Map(health.services.map(s=>[s.service_key,s]));
 const byHash=new Map(),ambiguous=new Set(),lastCompleted=new Map();
 let invalidReceipts=0,priorReleaseReceipts=0,postSnapshotReceipts=0;
 const observedAt=time(health.observed_at);
 for(const r of receipts){
  let verified=false;
  try{verified=!!r&&r.schema==='evercraft.systemia.resident-supervisor-receipt.v1'&&hash(r.receipt_hash)&&types.has(r.type)&&Number.isFinite(time(r.at))&&time(r.at)<=clock&&verifyReceipt(r)===true}catch{/* fail closed */}
  if(!verified){invalidReceipts++;continue;}
  if(time(r.at)<start){priorReleaseReceipts++;continue;}
  if(time(r.at)>observedAt){postSnapshotReceipts++;continue;}
  if(byHash.has(r.receipt_hash)){ambiguous.add(r.receipt_hash);continue;}
  byHash.set(r.receipt_hash,r);
  if(r.type==='cycle.completed'&&r.exit_code===0&&valid(r.service_key)){
   const last=lastCompleted.get(r.service_key);
   if(!last||time(r.at)>time(last.at))lastCompleted.set(r.service_key,r);
  }
 }
 const rows=services.map(s=>{
  const m=source.get(s.manifest),h=observed.get(s.service_key);
  if(!m)throw Error('source manifest missing');
  const mission=valid(m.mission_key)?m.mission_key:null;
  const base={service_key:s.service_key,mission_key:mission,manifest:s.manifest,mode:s.mode,
   source_mission_associated:mission!==null,admission_verified:false,work_outcome_verified:false};
  if(!h)return {...base,status:'source_service_not_observed',receipt_matched:false};
  const r=byHash.get(h.last_receipt_hash);
  const matched=!!r&&!ambiguous.has(h.last_receipt_hash)&&r.service_key===s.service_key;
  let status='current_receipt_missing_or_unmatched';
  let cycleSuccess=false;
  const cadence=Number.isSafeInteger(s.cadence_seconds)&&s.cadence_seconds>0?s.cadence_seconds:300;
  const freshMs=(cadence+90)*1000;
  if(h.mode!==s.mode)status='resident_mode_mismatch';
  else if(matched){
   if(h.status==='disabled'&&r.type===s.mode+'.disabled')status='observed_disabled';
   else if(h.status==='held'&&r.type===s.mode+'.held')status='observed_held';
   else if(h.status==='failed'&&r.type===(s.mode==='cycle'?'cycle.completed':'resident.exited')&&r.exit_code===h.last_exit_code&&(s.mode==='resident'||r.exit_code!==0))status='observed_failed';
   else if(s.mode==='cycle'&&h.status==='idle'&&r.type==='cycle.completed'&&r.exit_code===0&&h.last_exit_code===0&&
           Number.isFinite(time(h.last_completed_at))&&Math.abs(time(r.at)-time(h.last_completed_at))<=1000){
    cycleSuccess=clock-time(r.at)<=freshMs;
    status=cycleSuccess?'fresh_cycle_completion_observed':'cycle_completion_stale';
   }else if(h.status==='running'&&r.type===(s.mode==='cycle'?'cycle.started':'resident.started')&&
            r.run_count===h.run_count&&Number.isFinite(time(h.last_started_at))&&
            Math.abs(time(r.at)-time(h.last_started_at))<=1000)
    status=s.mode==='resident'?'resident_start_observed_not_health_proof':'cycle_start_observed_not_completion';
   else status='receipt_state_mismatch';
  }
  const last=lastCompleted.get(s.service_key);
  return {...base,status,reported_state:h.status,receipt_matched:matched,
   fresh_successful_cycle:cycleSuccess,receipt_ref:matched?r.receipt_hash:null,
   last_successful_cycle_at:last&&!ambiguous.has(last.receipt_hash)?last.at:null};
 });
 const expected=new Set(services.map(s=>s.service_key)),counts={};
 for(const r of rows)counts[r.status]=(counts[r.status]||0)+1;
 return {schema:'evercraft.systemia.resident-estate-reconciliation.v1',observed_at:now,startup_at:startupAt,
  source_service_count:services.length,observed_service_count:health.services.length,
  unexpected_service_count:health.services.filter(s=>!expected.has(s.service_key)).length,
  source_mission_keys:[...new Set(rows.map(r=>r.mission_key).filter(Boolean))].sort(),
  unassociated_service_count:rows.filter(r=>!r.source_mission_associated).length,
  current_receipts_checked:byHash.size,invalid_receipts:invalidReceipts,
  prior_release_receipts_ignored:priorReleaseReceipts,post_snapshot_receipts_ignored:postSnapshotReceipts,ambiguous_receipt_hashes:ambiguous.size,
  status_counts:counts,rows,coverage_verified:false,execution_authorized:false,dispatches:0,
  new_scheduler_created:false};
}
