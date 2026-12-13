// Trusted resident-only bridge into existing durable goal dispatcher and Gate.
// This is not an HTTP tool, queue, scheduler, scanner, or host authority.
// The existing Systemia admission layer must supply its admitted goal file.
// Physical allocation, scanner invocation and independent readback are
// privileged runtime bindings, NOT client-supplied callbacks.
import {createHash} from 'node:crypto';
import {EvercraftExecutionGate,requestFingerprint} from './gate.mjs';
import {CENSUS,censusLeaseId,censusRequestFingerprint,isCensusLease,normalizeCensusRequest} from './research-census-admission.mjs';
import {readGoalState} from '../organism/goal-store.mjs';
import {createCapabilityRegistry} from '../organism/capability-runtime.mjs';
import {executePersistedGoalWork} from '../organism/goal-durable-dispatch.mjs';

const hash=x=>typeof x==='string'&&/^sha256:[a-f0-9]{64}$/.test(x);
const workType='research_census_read';
const workKey='research-census-v1';
const hold=reason=>({status:'held',reason,execution_verified:false});
const equal=(a,b)=>requestFingerprint({request:a})===requestFingerprint({request:b});
export function censusGoalBinding({request,actor,grantId,sourceSha,rootManifestHash}){
 const req=normalizeCensusRequest(request);
 if(!actor||!grantId||!(/^[a-f0-9]{40}$/).test(sourceSha)||!hash(rootManifestHash))throw Error('invalid_binding');
 const leaseId=censusLeaseId(actor,req.request_id);
 const fingerprint=censusRequestFingerprint({request:req,actor,grantId,sourceSha,rootManifestHash});
 return {leaseId,fingerprint,contextRefs:[leaseId,fingerprint],workKey,workType,
  plan:{work_key:workKey,work_type:workType,provider_key:CENSUS.node,impact:'read_only_research',dedupe_key:leaseId}};
}
export function createCensusResidentDispatch({gate,verifyAdmission,reserveOwnedCapacity,runOwnedScanner,verifyIndependentReadback,sourceSha,rootManifestHash}={}){
 if(!(gate instanceof EvercraftExecutionGate)||[verifyAdmission,reserveOwnedCapacity,runOwnedScanner,verifyIndependentReadback].some(f=>typeof f!=='function')||
 !/^[a-f0-9]{40}$/.test(sourceSha||'')||!hash(rootManifestHash))throw Error('trusted_resident_bindings_required');
 return async function dispatch({filePath,request,actor,grantId}={}){
  try{
   const binding=censusGoalBinding({request,actor,grantId,sourceSha,rootManifestHash});
   const state=await readGoalState(filePath),task=state.tasks?.find(t=>t.work_key===workKey);
   if(!task||task.work_type!==workType||task.provider_key!==CENSUS.node||task.dedupe_key!==binding.leaseId||
      task.human_gate_required||task.attempt!==0||!state.next_work_keys.includes(workKey)||
      !binding.contextRefs.every(ref=>state.context_refs.includes(ref)))return hold('goal_not_ready_or_mismatched');
   // verifyAdmission is the existing trusted mission admission lookup, not
   // a Boolean taken from the request/goal. Recheck after the durable claim.
   const admitted=async()=>await verifyAdmission({mission_key:state.mission_key,goal_key:state.goal_key,
    work_key:workKey,actor,grant_id:grantId,request_fingerprint:binding.fingerprint,request:normalizeCensusRequest(request)})===true;
   const active=()=>{const a=gate.passport.authorize({subject_ref:actor,product:CENSUS.product,scope:CENSUS.scope,resource_ref:CENSUS.resource});return a.decision==='allow'&&a.grant_id===grantId;};
   if(!await admitted()||!active())return hold('admission_or_scope_denied');
   const registry=createCapabilityRegistry([{capability_key:CENSUS.capability,work_types:[workType],provider_key:CENSUS.node,authority:'read-only',execute:async({work,goal})=>{
    let allocation,started=false,startAttempted=false,prepared=false,finalizationAttempted=false;
    const identity={lease_id:binding.leaseId,request_fingerprint:binding.fingerprint,mission_key:goal.mission_key,
      goal_key:goal.goal_key,work_key:work.work_key,attempt_key:work.attempt_key,attempt:work.attempt,
      node:CENSUS.node,source_sha:sourceSha,root_manifest_sha256:rootManifestHash};
    const matches=x=>Object.entries(identity).every(([k,v])=>x?.[k]===v);
    try{
     if(work.attempt!==1||!await admitted()||!active())throw Error('admission_changed');
     allocation=await reserveOwnedCapacity({...identity,budget:CENSUS.budget});
     if(!matches(allocation)||allocation?.approved!==true||allocation.resource_limits_enforced!==true||
        allocation.network_disabled!==true||allocation.source_read_only!==true||allocation.zero_spend!==true||
        !equal(allocation.budget,CENSUS.budget)||!hash(allocation.allocation_receipt_ref)||
        !(Date.parse(allocation.expires_at)>=Date.now()+CENSUS.budget.wall_seconds*1000)||
        typeof allocation.finalize!=='function')throw Error('capacity_unverified');
     // Prepare only NOW, after the heartbeat selected work and persisted
     // its attempt; never depend on a 120s permit surviving a 300s queue wait.
     if(gate.getLease(binding.leaseId)||!await admitted()||!active())throw Error('lease_exists_or_authority_changed');
     const p=gate.prepareExecution({lease_id:binding.leaseId,idempotency_key:binding.leaseId+':prepare',
      actor_ref:actor,passport_product:CENSUS.product,scope:CENSUS.scope,resource_ref:CENSUS.resource,
      specialist_slug:CENSUS.dispatcher,route_mode:'registered_internal',request_fingerprint:binding.fingerprint,
      meter:{subject_ref:actor,product:CENSUS.product,metric:CENSUS.metric,quantity:1,unit:'request'},hold_seconds:120,permit_ttl_seconds:120});
     prepared=p.state==='prepared'&&!p.duplicate&&isCensusLease(p.lease,{actor,leaseId:binding.leaseId,fingerprint:binding.fingerprint});
     if(!prepared||p.lease.authorization_grant_id!==grantId||!await admitted()||!active()||
        !(Date.parse(allocation.expires_at)>=Date.now()+CENSUS.budget.wall_seconds*1000))throw Error('prepare_held');
     startAttempted=true;
     const start=gate.startExecution({lease_id:binding.leaseId,idempotency_key:binding.leaseId+':start',
       start_evidence_ref:requestFingerprint({request:{...identity,allocation:allocation.allocation_receipt_ref}})});
     if(start.state!=='started'||start.duplicate||start.dispatch_allowed!==true||
        !isCensusLease(start.lease,{actor,leaseId:binding.leaseId,fingerprint:binding.fingerprint})||
        !hash(start.lease.meter_commit_receipt)||!hash(start.lease.permit_consumption_receipt))throw Error('start_held');
     started=true;
     const output=await runOwnedScanner({...identity,budget:CENSUS.budget,allocation_receipt_ref:allocation.allocation_receipt_ref});
     if(!matches(output)||!hash(output.receipt_ref)||!hash(output.output_sha256)||!hash(output.input_manifest_sha256))throw Error('producer_result_invalid');
     const observed=await verifyIndependentReadback({...identity,receipt_ref:output.receipt_ref});
     if(!matches(observed)||observed?.verified!==true||observed.receipt_ref!==output.receipt_ref||
        observed.output_sha256!==output.output_sha256||observed.input_manifest_sha256!==output.input_manifest_sha256||
        !hash(observed.verification_receipt_ref))throw Error('readback_unverified');
     // Completion cannot precede verified allocation teardown. A failed or
     // ambiguous release is an unknown outcome, never an automatic retry.
     finalizationAttempted=true;
     const cleanup=await allocation.finalize({state:'completed',receipt_ref:observed.verification_receipt_ref});
     if(!matches(cleanup)||cleanup.allocation_receipt_ref!==allocation.allocation_receipt_ref||
        cleanup.verification_receipt_ref!==observed.verification_receipt_ref||
        cleanup.descendant_cleanup_verified!==true||cleanup.capacity_released!==true||
        !hash(cleanup.cleanup_receipt_ref)||cleanup.cleanup_receipt_ref===output.receipt_ref||
        cleanup.cleanup_receipt_ref===observed.verification_receipt_ref)throw Error('allocation_cleanup_unverified');
     const done=gate.completeExecution({lease_id:binding.leaseId,idempotency_key:binding.leaseId+':complete',
      outcome_state:'verified_candidate_inventory',outcome_evidence_ref:observed.verification_receipt_ref});
     if(done.state!=='completed'||done.duplicate||done.lease.outcome_evidence_ref!==observed.verification_receipt_ref)throw Error('completion_held');
     return {result:'complete',receipt_ref:observed.verification_receipt_ref,evidence_refs:[output.receipt_ref,cleanup.cleanup_receipt_ref]};
    }catch{
     if(prepared&&!startAttempted)try{gate.cancelExecution({lease_id:binding.leaseId,idempotency_key:binding.leaseId+':cancel',reason:'resident_prestart_hold'})}catch{}
     if(!finalizationAttempted&&typeof allocation?.finalize==='function')try{await allocation.finalize({state:started||startAttempted?'unknown':'not_dispatched'})}catch{}
     return {result:'blocked'};
    }
   }}]);
   // Fence the exact admission-reviewed goal inside the existing durable CAS.
   // If a concurrent writer changes the plan while admission is awaited,
   // no capacity reservation or scanner callback may occur.
   const expectedContinuation={revision:state.revision,
    state_sha256:createHash('sha256').update(JSON.stringify(state)).digest('hex'),
    mission_key:state.mission_key,goal_key:state.goal_key,dedupe_key:binding.leaseId,
    capability_key:CENSUS.capability};
   const result=await executePersistedGoalWork({filePath,workKey,registry,expectedContinuation});
   return {status:result.ok?'verified_candidate_inventory':'held',execution_verified:result.ok===true};
  }catch{return hold('resident_dispatch_held')}
 };
}
