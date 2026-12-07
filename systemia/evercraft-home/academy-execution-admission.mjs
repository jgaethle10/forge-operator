// Bind participant research to the EXISTING Passport + Meter + Execution Gate.
// The supervisor supplies the already-authorized local physical capacity reservation.
// This module never registers a route, issues grants, purchases compute or activates a service.
import {randomUUID,createHash} from "node:crypto";
import {EvercraftExecutionGate,requestFingerprint} from "../execution-gate/gate.mjs";
import {RESEARCH_SCOPE} from "./academy-research-pilot.mjs";
export const ACADEMY_RESEARCH_DISPATCHER="academy-research";
const hash=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const validHash=x=>typeof x==="string"&&/^sha256:[0-9a-f]{64}$/.test(x);
const held=()=>({approved:false});
export function createAcademyExecutionAdmission({gate,assertSessionActive,reserveLocal}={}){
 if(!(gate instanceof EvercraftExecutionGate)||typeof assertSessionActive!=="function"||typeof reserveLocal!=="function")throw Error("owned_gate_and_capacity_required");
 return async function admit({subject,grant_id,scope,question,session_id,issued_at,expires_at}={}){
  if(scope!==RESEARCH_SCOPE||typeof subject!=="string"||!subject||typeof grant_id!=="string"||!grant_id||typeof question!=="string"||question.trim().length<10||question.length>2000||typeof session_id!=="string"||!session_id||typeof issued_at!=="string"||!Number.isFinite(Date.parse(issued_at))||Date.parse(issued_at)>Date.now()||!(Date.parse(expires_at)>Date.now())||Date.parse(issued_at)>=Date.parse(expires_at))return held();
  const authorization=()=>gate.passport.authorize({subject_ref:subject,product:"evercraft-home",scope:RESEARCH_SCOPE});
  const active=async()=>{try{const a=authorization();return a.decision==="allow"&&a.grant_id===grant_id&&Date.parse(expires_at)>Date.now()&&await assertSessionActive({subject,session_id,issued_at,expires_at})===true}catch{return false}};
  if(!await active())return held();
  const id="academy:"+randomUUID();
  const fingerprint=requestFingerprint({request:{scope,subject,grant_id,question,request_id:id}});
  let physical=null,prepared=null,started=null,starting=false,closed=false;
  // One physical reservation per admitted request. Unknown outcomes remain held for
  // supervisor reconciliation, never released as if remote work certainly stopped.
  async function finish(outcome={}){
   if(closed)throw Error("reservation_already_finalized");closed=true;
   if(!started&&starting){await physical?.finalize?.({state:"unknown"});return false}
   if(!started){
    if(prepared?.lease?.lease_id&&prepared.state==="prepared")gate.cancelExecution({lease_id:prepared.lease.lease_id,idempotency_key:id+":cancel",reason:"academy_pre_dispatch_hold"});
    await physical?.finalize?.({state:"not_dispatched"});return false;
   }
   const success=outcome.state==="analysis_draft"&&validHash(outcome.receipt_ref);
   const evidence=success?outcome.receipt_ref:hash(JSON.stringify({id,state:"unknown_or_failed",reason:String(outcome.reason||"unknown").slice(0,100)}));
   try{
    const done=gate.completeExecution({lease_id:started.lease.lease_id,idempotency_key:id+":complete",outcome_state:success?"analysis_draft":"unknown_or_failed",outcome_evidence_ref:evidence});
    if(done.state!=="completed")throw Error("gate_completion_failed");
   }catch(e){await physical?.finalize?.({state:"unknown"});throw e}
   await physical?.finalize?.({state:success?"completed":"unknown",receipt_ref:success?evidence:null});
   return success;
  }
  try{
   physical=await reserveLocal({subject,grant_id,scope,request_fingerprint:fingerprint,workload_class:"academy.research",provider:"ollama",zero_spend_only:true});
   if(physical?.reserved!==true||physical?.local_only!==true||physical?.zero_spend_only!==true||physical?.isolated_data!==true||physical?.subject!==subject||physical?.grant_id!==grant_id||physical?.request_fingerprint!==fingerprint||typeof physical.reservation_id!=="string"||!physical.reservation_id||typeof physical.finalize!=="function"){await finish();return held()}
   prepared=gate.prepareExecution({idempotency_key:id+":prepare",actor_ref:subject,passport_product:"evercraft-home",scope:RESEARCH_SCOPE,specialist_slug:ACADEMY_RESEARCH_DISPATCHER,route_mode:"registered_internal",request_fingerprint:fingerprint,meter:{subject_ref:subject,product:"evercraft-home",metric:"academy_research_requests",quantity:1,unit:"request"},hold_seconds:120,permit_ttl_seconds:120});
   if(prepared.state!=="prepared"||prepared.duplicate||!prepared.lease?.lease_id||prepared.lease.authorization_grant_id!==grant_id||!await active()){await finish();return held()}
   starting=true;
   const candidate=gate.startExecution({lease_id:prepared.lease.lease_id,idempotency_key:id+":start",start_evidence_ref:hash(JSON.stringify({id,physical_reservation:physical.reservation_id,fingerprint}))});
   if(candidate.state!=="started"||candidate.dispatch_allowed!==true||candidate.duplicate||!candidate.lease?.meter_commit_receipt){await finish();return held()}
   started=candidate;
   return {approved:true,subject,grant_id,scope,isolated_data:true,local_only:true,compute_reserved:true,reservation_id:physical.reservation_id,finish};
  }catch(e){if(!closed)try{await finish()}catch{}return held()}
 };
}
