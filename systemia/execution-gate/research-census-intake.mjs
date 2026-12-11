// Private ChatGPT intake -> existing Intake Fabric. No admission decision,
// goal creation, execution lease, scheduler, or public tool registration.
import {EvercraftIntakeFabric} from '../intake-fabric/intake.mjs';
import {EvercraftExecutionGate} from './gate.mjs';
import {CENSUS,normalizeCensusRequest} from './research-census-admission.mjs';
import {censusGoalBinding} from './research-census-resident.mjs';
const source='systemia:private-research-census';
const hash=x=>typeof x==='string'&&/^sha256:[a-f0-9]{64}$/.test(x);
const hold=()=>({status:'held',execution_authorized:false});
const actorOk=x=>typeof x==='string'&&x.length>0&&x.length<=200;
const candidateId=leaseId=>'candidate_'+leaseId;
function fields(binding,request,actor){
 return {candidate_id:candidateId(binding.leaseId),source_type:'agent',source_ref:source,
  external_event_id:binding.leaseId,content_ref:source+':'+request.request_id,
  content_fingerprint:binding.fingerprint,verified_source_identity_ref:actor};
}
function matches(row,binding,actor,request){
 return row?.candidate_id===candidateId(binding.leaseId)&&row.source_type==='agent'&&row.source_ref===source&&
  row.content_fingerprint===binding.fingerprint&&row.content_ref===source+':'+request.request_id&&
  row.source_identity?.verified_ref===actor&&row.source_identity.identity_verified_for_routing===true&&
  row.source_identity.execution_authority_derived===false&&row.execution_authority_granted===false&&
  row.external_side_effects_authorized===false&&row.content_is_instruction===false&&
  Array.isArray(row.attachments)&&row.attachments.length===0&&Array.isArray(row.risk_flags)&&row.risk_flags.length===0;
}
export function createCensusIntake({intake,gate,resolvePrincipal,adapterActor,admissionReader,sourceSha,rootManifestHash}={}){
 if(!(intake instanceof EvercraftIntakeFabric)||!(gate instanceof EvercraftExecutionGate)||typeof resolvePrincipal!=='function'||
 !actorOk(adapterActor)||!actorOk(admissionReader)||adapterActor===admissionReader||
 !/^[a-f0-9]{40}$/.test(sourceSha||'')||!hash(rootManifestHash))throw Error('trusted_intake_configuration_required');
 const authorization=(actor,scope)=>gate.passport.authorize({subject_ref:actor,product:CENSUS.product,scope,resource_ref:CENSUS.resource});
 const adapterAllowed=()=>intake.passport.authorize({subject_ref:adapterActor,product:'evercraft-intake',scope:'intake.write.agent'}).decision==='allow';
 const api=Object.freeze({
  async submit(request,transportContext){
   try{
    const req=normalizeCensusRequest(request),p=await resolvePrincipal(transportContext);
    if(!actorOk(p?.subject_ref)||!hash(p.identity_receipt_ref)||!(Date.parse(p.expires_at)>Date.now()))return hold();
    const actor=p.subject_ref,a=authorization(actor,CENSUS.scope);
    if(a.decision!=='allow'||!a.grant_id||!adapterAllowed())return hold();
    const binding=censusGoalBinding({request:req,actor,grantId:a.grant_id,sourceSha,rootManifestHash});
    const result=intake.ingest({...fields(binding,req,actor),idempotency_key:binding.leaseId+':intake',
     adapter_actor_ref:adapterActor,source_trust_state:'authenticated_external',identity_evidence_ref:p.identity_receipt_ref,
     intent_excerpt:'Fixed read-only research inventory candidate. Separate mission admission and execution gates required.',
     requested_capability_hints:[CENSUS.capability],claimed_priority:'normal',attachments:[]});
    const row=result.candidate;
    if(!matches(row,binding,actor,req)||row.adapter_actor_ref!==adapterActor||row.external_event_id!==binding.leaseId||
     row.quarantine_required!==false||!hash(result.receipt?.receipt_hash))return hold();
    return {status:'received_for_admission',request_id:req.request_id,duplicate:['duplicate','deduplicated'].includes(result.state),execution_authorized:false};
   }catch{return hold();}
  },
  // Only the existing admission operator can accept. This readback projects
  // the accepted packet into a plan for the canonical mission/goal store.
  // No second store or implicit authority is created here.
  async acceptedPlan({request,actor,grantId}={}){
   try{
    const req=normalizeCensusRequest(request),a=authorization(actor,CENSUS.scope);
    if(a.decision!=='allow'||a.grant_id!==grantId)return null;
    const b=censusGoalBinding({request:req,actor,grantId,sourceSha,rootManifestHash});
    const packet=intake.buildSystemiaAdmissionPacket(candidateId(b.leaseId),{actor_ref:admissionReader});
    if(!matches(packet,b,actor,req)||packet.mission_ref!==b.leaseId||!hash(packet.admission_decision_receipt))return null;
    return {mission_key:b.leaseId,goal_key:b.leaseId,context_refs:b.contextRefs,plan:[b.plan],admission_receipt:packet.admission_decision_receipt,
     execution_authorized:false};
   }catch{return null;}
  },
  // Trusted resident rechecks acceptance against exact request identity and
  // current Passport; the incoming envelope never supplies authority.
  async verifyAdmission({mission_key,goal_key,work_key,actor,grant_id,request_fingerprint,request}={}){
   try{
    const plan=await api.acceptedPlan({request,actor,grantId:grant_id});
    return !!plan&&plan.mission_key===mission_key&&plan.goal_key===goal_key&&
     plan.plan[0].work_key===work_key&&plan.context_refs.includes(request_fingerprint);
   }catch{return false;}
  }
 });
 return api;
}
