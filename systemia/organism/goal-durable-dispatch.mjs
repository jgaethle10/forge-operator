/**
 * Owned file-adapter dispatch with a durable execution checkpoint BEFORE any
 * capability callback. It is an explicit operator library, not a resident
 * scheduler or grant of external execution authority.
 */
import {createHash} from 'node:crypto';
import {readGoalState,mutateGoalState} from './goal-store.mjs';
import {startGoalWork,recordGoalOutcome,refreshGoal,goalSnapshot} from './goal-runtime.mjs';
import {selectCapabilityAdapter} from './capability-runtime.mjs';

const clean=x=>String(x??'').trim();
const nowIso=now=>now instanceof Date?now.toISOString():new Date(now).toISOString();
const unique=values=>[...new Set((values||[]).map(clean).filter(Boolean))].slice(0,100);

function boundAdapter(registry,work){
 const adapter=selectCapabilityAdapter(registry,work);
 if(!adapter)return {adapter:null,reason:'no_adapter'};
 if(adapter.human_gate_required&&!work.human_gate_required){
  return {adapter:null,reason:'adapter_requires_human_gate'};
 }
 // An adapter with external effects cannot opt out by omitting a gate,
 // even if a raw plan labels the task generic research/execute.
 if(adapter.authority!=='read-only'&&!(adapter.human_gate_required&&work.human_gate_required)){
  return {adapter:null,reason:'stateful_adapter_requires_signed_human_gate'};
 }
 if(work.provider_key&&adapter.provider_key!==work.provider_key){
  return {adapter:null,reason:'provider_binding_mismatch'};
 }
 return {adapter,reason:null};
}

function quarantineUncertainOutcome({state,workKey,expectedAttempt,now=new Date(),sourceResult='unknown'}){
 const next=structuredClone(state);
 const task=next.tasks.find(x=>x.work_key===workKey);
 if(!task||task.status!=='executing'||task.recovery_hold||
   task.attempt!==expectedAttempt||!Number.isSafeInteger(expectedAttempt)||
   expectedAttempt<1)throw Error('attempt changed: refuse uncertain-outcome quarantine');
 const stamp=nowIso(now);
 task.status='blocked';
 task.last_result='external_effect_unknown_after_dispatch';
 task.recovery_hold={
  schema:'evercraft.systemia.interrupted-attempt-hold.v1',
  attempt:task.attempt,attempt_key:task.attempt_key,
  last_heartbeat_at:task.last_heartbeat_at||task.updated_at,
  held_at:stamp,effect_state:'unknown',
  producer_outcome_verified:false,
  require_authoritative_reconciliation:true,
  auto_replay_allowed:false,
  source_reported_result:clean(sourceResult).slice(0,60),
 };
 task.blockers=[...new Set([...(task.blockers||[]),
  'dispatched_attempt_requires_authoritative_provider_reconciliation'])];
 task.updated_at=stamp;
 next.revision+=1;
 next.updated_at=stamp;
 return refreshGoal(next,now);
}

export async function executePersistedGoalWork({
 filePath,workKey,registry,context={},trustedPublicKeys={},now=new Date(),expectedContinuation=null
}={}){
 if(!clean(filePath)||!clean(workKey))throw Error('filePath and workKey required');
 const workName=clean(workKey);
 const latest=await readGoalState(filePath);
 const planned=latest.tasks.find(t=>t.work_key===workName);
 if(!planned)throw Error('unknown work key');
 const selection=boundAdapter(registry,planned);
 if(!selection.adapter){
  return {schema:'evercraft.goal.durable-dispatch-receipt.v1',
   executed:false,ok:false,reason:selection.reason,
   state:goalSnapshot(latest),dispatch_authorized:false};
 }
 const adapter=selection.adapter;
 // Read/validate/start/persist happens in a CAS transaction. Never keep the
 // file lock during the network call. If the write fails, do NOT call adapter.
 const started=await mutateGoalState(filePath,state=>{
  const current=state.tasks.find(t=>t.work_key===workName);
  if(!current)throw Error('unknown work key');
  const nextSelection=boundAdapter(registry,current);
  if(nextSelection.adapter!==adapter)throw Error('adapter eligibility changed');
  // Optional stricter fence for the existing resident's read-only continuation.
  // Recheck inside the CAS boundary, not merely during batch selection.
  if(expectedContinuation!==null){
   const e=expectedContinuation;
   if(state.revision!==e.revision||(e.state_sha256!==undefined&&
      createHash('sha256').update(JSON.stringify(state)).digest('hex')!==e.state_sha256)||state.mission_key!==e.mission_key||
      state.goal_key!==e.goal_key||current.dedupe_key!==e.dedupe_key||
      current.mission_key!==state.mission_key||current.goal_key!==state.goal_key||
      current.status!=='pending'||current.attempt!==0||current.recovery_hold||
      current.human_gate_required||current.human_gate_unresolved||
      adapter.authority!=='read-only'||adapter.human_gate_required||
      adapter.capability_key!==e.capability_key||!adapter.work_types.includes(current.work_type)||
      state.tasks.some(t=>t.status==='executing'||t.recovery_hold)||
      !current.dependency_keys.every(key=>state.tasks.some(t=>
       t.work_key===key&&t.status==='complete'&&t.last_result==='complete'&&
       Number.isSafeInteger(t.attempt)&&t.attempt>0&&
       ((Array.isArray(t.receipt_refs)&&t.receipt_refs.some(Boolean))||
        (Array.isArray(t.evidence_refs)&&t.evidence_refs.some(Boolean))))))
    throw Error('continuation checkpoint changed or held');
  }
  return startGoalWork({state,workKey:workName,trustedPublicKeys,now});
 });
 const startedState=started.state;
 const liveWork=startedState.tasks.find(t=>t.work_key===workName);
 const attempt=liveWork.attempt;
 let outcome,exception=false;
 try {
  outcome=await adapter.execute({
   work:structuredClone(liveWork),
   goal:goalSnapshot(startedState),
   context:structuredClone(context),
  });
 } catch {
  // Never store provider error bodies: these may contain tokens or customer PII.
  outcome={result:'exception'};
  exception=true;
 }
 const result=clean(outcome?.result).toLowerCase();
 // Only persist a bounded status token; never pass provider error prose or
 // echoed request secrets into the durable recovery receipt.
 const resultCode=exception?'exception':
  ['complete','blocked','retry','skipped'].includes(result)?result:'invalid';
 const receiptRef=clean(outcome?.receipt_ref);
 const evidenceRefs=unique(outcome?.evidence_refs);
 const localReadonlyComplete=adapter.authority==='read-only'&&
   !adapter.human_gate_required&&!liveWork.human_gate_required&&
   result==='complete'&&(Boolean(receiptRef)||evidenceRefs.length>0)&&!exception;

 // A provider's self-reported complete, skipped, retry, or exception is NOT
 // an independently checked external outcome. Only demonstrably scoped
 // read-only work may complete from its local adapter receipt.
 // An adapter can run longer than one heartbeat. Never reuse the dispatch
 // clock when committing the postflight result: it could rewind updated_at,
 // causing a still-live attempt to be misclassified as abandoned.
 const returnedAt=Date.now();
 const dispatchAt=new Date(now).getTime();
 const outcomeAt=Math.max(returnedAt,dispatchAt);
 const finished=await mutateGoalState(filePath,state=>{
  const current=state.tasks.find(t=>t.work_key===workName);
  if(!current||current.status!=='executing'||current.recovery_hold||
     current.attempt!==attempt||current.attempt_key!==liveWork.attempt_key){
   throw Error('attempt changed: refuse stale adapter outcome');
  }
  const lastAt=Date.parse(current.updated_at);
  if(!Number.isFinite(lastAt))throw Error('invalid persisted task heartbeat timestamp');
  // Guard clock adjustments and heartbeats that landed during the callback.
  const recordedAt=new Date(Math.max(outcomeAt,lastAt));
  return localReadonlyComplete
   ? recordGoalOutcome({state,workKey:workName,expectedAttempt:attempt,
      result:'complete',receiptRef,evidenceRefs,now:recordedAt})
   : quarantineUncertainOutcome({state,workKey:workName,
      expectedAttempt:attempt,sourceResult:resultCode,now:recordedAt});
 });
 return {
  schema:'evercraft.goal.durable-dispatch-receipt.v1',
  mission_key:finished.state.mission_key,goal_key:finished.state.goal_key,
  work_key:workName,attempt,attempt_key:liveWork.attempt_key,
  adapter_capability_key:adapter.capability_key,
  source_adapter_authority:adapter.authority,
  execution_checkpoint_persisted:true,
  start_storage_revision:started.receipt.revision,
  end_storage_revision:finished.receipt.revision,
  outcome_recorded_at:finished.state.tasks.find(t=>t.work_key===workName).updated_at,
  executed:true,ok:localReadonlyComplete,
  state:goalSnapshot(finished.state),
  result:localReadonlyComplete?'local_readonly_completed':'provider_reconciliation_required',
  external_effect_verified:false,
  provider_outcome_independently_refetched:false,
  replay_authorized:false,
  side_effect_authority_from_this_receipt:false,
 };
}
