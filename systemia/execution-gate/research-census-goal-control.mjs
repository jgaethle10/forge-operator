// Private lifecycle of a staged Census goal. Existing goal-store CAS is
// the only queued cancellation fence; no competing queue or remote kill.
import path from 'node:path';
import {EvercraftExecutionGate,requestFingerprint} from './gate.mjs';
import {CENSUS,normalizeCensusRequest,censusLeaseId,isCensusLease} from './research-census-admission.mjs';
import {censusPrivateGoalRoot,assertCensusPrivateGoalFile} from './research-census-goal-checkpoint.mjs';
import {readGoalState,mutateGoalState} from '../organism/goal-store.mjs';
import {refreshGoal} from '../organism/goal-runtime.mjs';
const hash=x=>typeof x==='string'&&/^sha256:[a-f0-9]{64}$/.test(x);
const unavailable=()=>({status:'unavailable',execution_verified:false});
const allowedStates=new Set(['pending','executing','blocked','complete','skipped']);
export function createCensusGoalControl({gate,privateGoalDir,resolvePrincipal,verifyIndependentReadback,sourceSha,rootManifestHash}={}){
 if(!(gate instanceof EvercraftExecutionGate)||typeof resolvePrincipal!=='function'||typeof verifyIndependentReadback!=='function'||
 !/^[a-f0-9]{40}$/.test(sourceSha||'')||!hash(rootManifestHash))throw Error('trusted_goal_control_required');
 const root=censusPrivateGoalRoot(privateGoalDir);
 function inspect(state,id){
  const t=state.tasks?.[0],refs=state.context_refs;
  if(state.goal_key!==id||state.mission_key!==id||state.tasks?.length!==1||!Array.isArray(refs)||refs.length!==3||
   refs[0]!==id||!hash(refs[1])||!hash(refs[2])||t?.work_key!==CENSUS.capability||t.work_type!=='research_census_read'||
   t.provider_key!==CENSUS.node||t.dedupe_key!==id||t.human_gate_required!==false||!allowedStates.has(t.status))throw Error('goal_binding_invalid');
  return {task:t,fingerprint:refs[1]};
 }
 async function resolve(request,context,scope){
  const req=normalizeCensusRequest(request),p=await resolvePrincipal(context);
  if(typeof p?.subject_ref!=='string'||!p.subject_ref||p.subject_ref.length>200||!(Date.parse(p.expires_at)>Date.now()))return null;
  const actor=p.subject_ref,id=censusLeaseId(actor,req.request_id);
  const active=()=>Date.parse(p.expires_at)>Date.now()&&gate.passport.authorize({subject_ref:actor,product:CENSUS.product,scope,resource_ref:CENSUS.resource}).decision==='allow';
  if(!active())return null;
  censusPrivateGoalRoot(root);const file=path.join(root,id+'.goal.json');
  assertCensusPrivateGoalFile(file);
  const state=await readGoalState(file),checked=inspect(state,id);
  return {actor,id,file,state,active,...checked};
 }
 function cancelled(t){return t.status==='skipped'&&t.attempt===0&&t.last_result==='census_cancelled_before_claim';}
 return Object.freeze({
  async status(request,context){
   try{
    const r=await resolve(request,context,CENSUS.read_scope);if(!r||!r.active())return unavailable();
    return {status:'recorded',goal_state:cancelled(r.task)?'cancelled':r.task.status,execution_verified:false};
   }catch{return unavailable();}
  },
  async cancelQueued(request,context){
   try{
    const r=await resolve(request,context,CENSUS.cancel_scope);if(!r||!r.active())return unavailable();
    if(cancelled(r.task))return {status:'cancelled',execution_verified:false};
    if(r.task.status!=='pending'||r.task.attempt!==0||gate.getLease(r.id))return {status:'not_cancellable',execution_verified:false};
    await mutateGoalState(r.file,state=>{
     const checked=inspect(state,r.id),t=checked.task;
     if(checked.fingerprint!==r.fingerprint||t.status!=='pending'||t.attempt!==0||!r.active()||gate.getLease(r.id))throw Error('claim_or_authority_changed');
     const now=new Date();t.status='skipped';t.last_result='census_cancelled_before_claim';
     t.receipt_refs=[requestFingerprint({request:{goal_key:r.id,request_fingerprint:r.fingerprint,action:'cancel_before_claim'}})];
     t.updated_at=now.toISOString();state.revision++;state.updated_at=now.toISOString();
     return refreshGoal(state,now);
    });
    return {status:'cancelled',execution_verified:false};
   }catch{return unavailable();}
  },
  async receipt(request,context){
   try{
    const r=await resolve(request,context,CENSUS.read_scope);
    if(!r||r.task.status!=='complete'||r.task.attempt!==1||r.task.recovery_hold||!r.active())return unavailable();
    const lease=gate.getLease(r.id);
    if(!isCensusLease(lease,{actor:r.actor,leaseId:r.id,fingerprint:r.fingerprint})||
     lease.state!=='completed'||lease.outcome_state!=='verified_candidate_inventory'||!hash(lease.outcome_evidence_ref)||
     r.task.receipt_refs?.length!==1||r.task.receipt_refs[0]!==lease.outcome_evidence_ref||
     r.task.evidence_refs?.length!==2||!r.task.evidence_refs.every(hash)||new Set(r.task.evidence_refs).size!==2||r.task.attempt_key!==r.id+':attempt:1')return unavailable();
    const identity={lease_id:r.id,request_fingerprint:r.fingerprint,mission_key:r.id,goal_key:r.id,work_key:r.task.work_key,
     attempt_key:r.task.attempt_key,attempt:1,node:CENSUS.node,source_sha:sourceSha,root_manifest_sha256:rootManifestHash,
     receipt_ref:r.task.evidence_refs[0]};
    // Trusted owned-node verifier must re-read the preserved artifact, not
    // echo producer JSON. Return only fixed digest fields, no private paths.
    const observed=await verifyIndependentReadback(identity);
    if(!r.active()||observed?.verified!==true||!Object.entries(identity).every(([k,v])=>observed[k]===v)||
     observed.verification_receipt_ref!==lease.outcome_evidence_ref||!hash(observed.output_sha256)||!hash(observed.input_manifest_sha256))return unavailable();
    return {status:'verified_candidate_inventory',execution_verified:true,receipt_ref:identity.receipt_ref,
     verification_receipt_ref:lease.outcome_evidence_ref,output_sha256:observed.output_sha256,input_manifest_sha256:observed.input_manifest_sha256,
     source_sha:sourceSha,root_manifest_sha256:rootManifestHash};
   }catch{return unavailable();}
  }
 });
}
