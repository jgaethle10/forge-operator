// Explicit owner-selected consumer review through EXISTING Passport and Intake.
// No automatic admission, grant creation, dispatch, or new state ledger.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,createPublicKey} from 'node:crypto';
import {verifyAttestation,attestations} from '../lineage/signatures.mjs';
import {EvercraftIntakeFabric} from '../intake-fabric/intake.mjs';
import {EvercraftPassport} from '../passport/passport.mjs';
import {mapAdvancementConsumers} from './one-body-consumer-impact.mjs';
import {reconcileContinuationInventory} from './goal-continuation-inventory.mjs';
const HEX=/^sha256:[a-f0-9]{64}$/;
const ACTOR=/^adapter:[a-z0-9][a-z0-9-]{2,71}$/;
const REVIEW=/^impact-[a-f0-9]{32}$/;
const digest=x=>'sha256:'+createHash('sha256').update(JSON.stringify(x)).digest('hex');
function existingPrivateDir(dir){
 if(typeof dir!=='string'||!path.isAbsolute(dir)||fs.realpathSync(dir)!==path.resolve(dir))
  throw Error('consumer_review_private_state_required');
 const s=fs.lstatSync(dir);
 if(!s.isDirectory()||s.isSymbolicLink()||(s.mode&0o077)!==0||
    typeof process.getuid!=='function'||s.uid!==process.getuid())
  throw Error('consumer_review_private_state_required');
 return path.resolve(dir);
}
// Recompute the mapping from the supplied source review and existing registry
// observations rather than accepting a free-form candidate. Caller must supply
// owner-reviewed observations from its existing authorized composition root.
// This adapter binds those observations; it does not attest their custody.
export function prepareConsumerReview({review,mesh,registry,reviewKey,adapterActorRef}={}){
 if(!ACTOR.test(adapterActorRef||'')||!REVIEW.test(reviewKey||''))
  throw Error('consumer_review_identity_invalid');
 const impact=mapAdvancementConsumers({review,mesh,registry});
 if(impact.status!=='explicit_reference_review_ready')throw Error('consumer_impact_held');
 const selected=impact.recipients.find(r=>r.review_key===reviewKey);
 if(!selected)throw Error('consumer_review_not_found');
 // Installed checkout can advance without creating another candidate for the
 // same contribution/recipient. Changed recipient evidence requires review.
 const fingerprint=digest([review.contribution_key,review.base,review.head,
   selected.kind,selected.key,selected.reasons,selected.matched_paths]);
 const key='one-body-consumer:'+reviewKey;
 const candidate={
   idempotency_key:key,external_event_id:key,adapter_actor_ref:adapterActorRef,
   source_type:'agent',source_ref:'systemia:one-body-consumer-review',
   source_trust_state:'untrusted_external',
   content_ref:'private:one-body-consumer:'+fingerprint.slice(7),
   content_fingerprint:fingerprint,
   intent_excerpt:'Review a source-bound engineering advancement for reuse or not-applicable disposition. No execution or external action authorized.',
   requested_capability_hints:['one-body-consumer-review',selected.key],
   claimed_priority:'normal',attachments:[]
 };
 return {schema:'evercraft.one-body.consumer-review-plan.v1',review_key:reviewKey,
  recipient:{kind:selected.kind,key:selected.key},fingerprint,candidate,
  source_custody_verified:false,admission_granted:false,execution_granted:false};
}
export function stageConsumerReview({intakeStateDir,passportStateDir,expectedFingerprint,...options}={}){
 const plan=prepareConsumerReview(options);
 if(!HEX.test(expectedFingerprint||'')||expectedFingerprint!==plan.fingerprint)
  throw Error('consumer_review_fingerprint_mismatch');
 const intakeDir=existingPrivateDir(intakeStateDir),passportDir=existingPrivateDir(passportStateDir);
 if(intakeDir===passportDir)throw Error('consumer_review_state_overlap');
 const at=new Date().toISOString();
 const candidate={...plan.candidate,received_at:at};
 const passport=new EvercraftPassport({stateDir:passportDir});
 if(passport.authorize({subject_ref:candidate.adapter_actor_ref,product:'evercraft-intake',
   scope:'intake.write.agent',at}).decision!=='allow')
   throw Error('consumer_review_adapter_not_authorized');
 const intake=new EvercraftIntakeFabric({stateDir:intakeDir,passportStateDir:passportDir});
 const result=intake.ingest(candidate),stored=result.candidate;
 if(stored?.content_fingerprint!==candidate.content_fingerprint||
    stored?.idempotency_key!==candidate.idempotency_key||
    stored?.external_event_id!==candidate.external_event_id||
    stored?.source_ref!==candidate.source_ref||
    stored?.adapter_actor_ref!==candidate.adapter_actor_ref||
    stored?.execution_authority_granted!==false||
    stored?.external_side_effects_authorized!==false||
    !HEX.test(result.receipt?.receipt_hash||''))
   throw Error('consumer_review_intake_binding_conflict');
 return {schema:'evercraft.one-body.consumer-intake-receipt.v1',
  review_key:plan.review_key,recipient:plan.recipient,state:result.state,
  candidate_id:stored.candidate_id,receipt_hash:result.receipt.receipt_hash,
  fingerprint:plan.fingerprint,source_custody_verified:false,
  admission_granted:false,execution_granted:false,live_adoption_verified:false,
  heartbeat_connected:false};
}


// Read back the actual existing Intake decision for a specific selected review.
// The owner composition root supplies the source observations and pinned receipt.
// No admission, grant, goal mutation, dispatch, or adoption is performed here.
// Intake acceptance is deliberately not Systemia durable mission admission.
export function observeConsumerReview({intakeStateDir,passportStateDir,expectedFingerprint,
 candidateId,readerActorRef,...options}={}){
 const plan=prepareConsumerReview(options);
 if(!HEX.test(expectedFingerprint||'')||expectedFingerprint!==plan.fingerprint)
  throw Error('consumer_review_fingerprint_mismatch');
 if(!ACTOR.test(readerActorRef||'')||typeof candidateId!=='string'||
    !/^candidate_[a-f0-9-]{36}$/.test(candidateId))
  throw Error('consumer_review_read_identity_invalid');
 const intakeDir=existingPrivateDir(intakeStateDir),passportDir=existingPrivateDir(passportStateDir);
 if(intakeDir===passportDir||intakeDir.startsWith(passportDir+path.sep)||
    passportDir.startsWith(intakeDir+path.sep))throw Error('consumer_review_state_overlap');
 const result={schema:'evercraft.one-body.consumer-admission-observation.v1',
  review_key:plan.review_key,fingerprint:plan.fingerprint,recipient:plan.recipient,
  status:'held',intake_acceptance_observed:false,mission_admission_verified:false,
  source_custody_verified:false,execution_granted:false,live_adoption_verified:false,
  heartbeat_connected:false};
 const intake=new EvercraftIntakeFabric({stateDir:intakeDir,passportStateDir:passportDir});
 const at=new Date().toISOString(),actor={actor_ref:readerActorRef,at};
 const row=intake.getCandidate(candidateId,actor);
 if(!row)return {...result,status:'candidate_missing_or_read_denied'};
 const c=plan.candidate;
 if(row.candidate_id!==candidateId||
    ['idempotency_key','external_event_id','adapter_actor_ref','source_ref','content_ref',
     'content_fingerprint','source_type','source_trust_state'].some(k=>row[k]!==c[k])||
    row.execution_authority_granted!==false||row.external_side_effects_authorized!==false)
  return {...result,status:'candidate_binding_conflict'};
 const decision=row.latest_admission_decision;
 if(!decision)return {...result,status:'awaiting_intake_decision'};
 const {receipt_hash,...body}=decision;
 if(decision.schema!=='evercraft.intake.admission-decision.v1'||
    decision.candidate_id!==candidateId||receipt_hash!==digest(body)||
    !['accept','hold','reject'].includes(decision.decision)||
    decision.execution_authority_granted!==false||decision.external_side_effects_authorized!==false||
    !Number.isFinite(Date.parse(decision.decided_at))||Date.parse(decision.decided_at)>Date.parse(at))
  return {...result,status:'decision_binding_conflict'};
 if(decision.decision!=='accept')return {...result,status:'intake_'+decision.decision};
 const packet=intake.buildSystemiaAdmissionPacket(candidateId,actor);
 const {receipt_hash:packetHash,...packetBody}=packet;
 if(packet.schema!=='evercraft.intake.systemia-admission-packet.v1'||
    packetHash!==digest(packetBody)||packet.admission_decision_receipt!==receipt_hash||
    packet.candidate_id!==candidateId||packet.content_fingerprint!==plan.fingerprint||
    packet.source_ref!==c.source_ref||packet.content_ref!==c.content_ref||
    typeof packet.mission_ref!=='string'||!packet.mission_ref||
    packet.mission_ref!==decision.mission_ref||
    packet.execution_authority_granted!==false||packet.external_side_effects_authorized!==false)
  return {...result,status:'admission_packet_binding_conflict'};
 return {...result,status:'intake_accepted_mission_admission_unverified',
  intake_acceptance_observed:true,mission_ref:packet.mission_ref,
  candidate_id:candidateId,decision_receipt_hash:receipt_hash,packet_receipt_hash:packetHash};
}


// Correlate an independently read Intake acceptance with original Systemia
// admission bytes and the existing durable goal, using the existing inventory.
// The caller supplies owner-reviewed locators and digest, never a new mission.
// No dispatch, goal writes, or adoption inference.
export async function observeConsumerMission({authorityRoot,missionRecord,...options}={}){
 const observed=observeConsumerReview(options);
 if(!observed.intake_acceptance_observed)return observed;
 const held={...observed,status:'intake_accepted_mission_admission_unverified'};
 if(!missionRecord||missionRecord.mission_key!==observed.mission_ref||
    !/^[a-f0-9]{64}$/.test(missionRecord.admission_sha256||'')||
    typeof missionRecord.admission_relpath!=='string'||
    typeof missionRecord.goal_relpath!=='string')return held;
 try{
  const record={mission_key:observed.mission_ref,
   admission_relpath:missionRecord.admission_relpath,
   goal_relpath:missionRecord.goal_relpath,
   admission_sha256:missionRecord.admission_sha256,
   consumer_binding:{candidate_id:observed.candidate_id,review_key:observed.review_key,
    fingerprint:observed.fingerprint,packet_receipt_hash:observed.packet_receipt_hash,
    decision_receipt_hash:observed.decision_receipt_hash}};
  if(missionRecord.outcome!==undefined)record.consumer_outcome=missionRecord.outcome;
  const inventory=await reconcileContinuationInventory({authorityRoot,
   expectedMissionKeys:[observed.mission_ref],records:[record]});
  const row=inventory.rows.find(r=>r.mission_key===observed.mission_ref);
  if(!row||row.consumer_binding_reconciled!==true||!Number.isSafeInteger(row.goal_revision)||
     !['admission_checkpoint_reconciled_registry_unbound','completed_goal_successor_review_required'].includes(row.status)||
     row.admission_sha256!==missionRecord.admission_sha256)return held;
  return {...observed,status:'consumer_mission_checkpoint_reconciled',
   mission_admission_verified:true,goal_key:row.goal_key,goal_revision:row.goal_revision,
   admission_sha256:row.admission_sha256,goal_sha256:row.goal_sha256,
   durable_checkpoint_observed:true,
   ...(missionRecord.outcome===undefined?{}:{
    outcome_status:row.consumer_outcome_status||'outcome_receipt_held',
    local_readonly_outcome_reconciled:row.consumer_outcome_status==='readonly_outcome_checkpoint_reconciled',
    outcome_receipt_sha256:row.consumer_outcome_receipt_sha256??null,
    outcome_work_key:row.consumer_outcome_work_key??null,
    outcome_recorded_at:row.consumer_outcome_recorded_at??null}),
   execution_granted:false,live_adoption_verified:false,
   heartbeat_connected:false};
 }catch{return held;}
}


// Accountable downstream disposition, not proof of operational adoption.
// Trusted entry MUST be separately owner-pinned by the authorized composition
// root; never derive it from the envelope or an untrusted candidate.
// Neither this observation nor its signature grants authority or closes a
// Sentinel finding. Evidence artifact custody and actual reuse are separate.
export async function observeConsumerDisposition({consumerAttestation,consumerTrust,...options}={}){
 const observed=await observeConsumerMission(options);
 const held={...observed,consumer_disposition_status:'consumer_disposition_held',
  consumer_signature_verified:false,consumer_adoption_evidence_verified:false};
 if(observed.local_readonly_outcome_reconciled!==true)return held;
 try{
  const e=consumerTrust,p=consumerAttestation?.payload,c=p?.claims;
  const identity=/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
  if(e?.status!=='active'||e.role!=='one-body-consumer-reviewer'||
     e.recipient_kind!==observed.recipient.kind||e.recipient_key!==observed.recipient.key||
     !identity.test(e.key_id||'')||!identity.test(e.actor_id||'')||
     !['human','service','agent'].includes(e.actor_type)||
     typeof e.public_key_pem!=='string'||e.public_key_pem.length>2000||
     p?.key_id!==e.key_id||p.actor?.id!==e.actor_id||p.actor?.type!==e.actor_type||
     consumerAttestation.algorithm!=='Ed25519')return held;
  const key=createPublicKey(e.public_key_pem);
  if(key.asymmetricKeyType!=='ed25519')return held;
  const expected={
   scope:'systemia.one-body.consumer-disposition',
   review_key:observed.review_key,fingerprint:observed.fingerprint,
   recipient_kind:observed.recipient.kind,recipient_key:observed.recipient.key,
   mission_key:observed.mission_ref,goal_key:observed.goal_key,
   goal_revision:observed.goal_revision,goal_sha256:observed.goal_sha256,
   admission_sha256:observed.admission_sha256,
   outcome_receipt_sha256:observed.outcome_receipt_sha256,
   work_key:observed.outcome_work_key};
  if(!c||Object.keys(c).sort().join('|')!==[...Object.keys(expected),'disposition','evidence_sha256'].sort().join('|')||
     Object.entries(expected).some(([k,v])=>c[k]!==v)||
     !['reuse_reported','not_applicable_reported','further_review_required'].includes(c.disposition)||
     !/^[a-f0-9]{64}$/.test(c.evidence_sha256||'')||
     !Number.isFinite(Date.parse(p.issued_at))||Date.parse(p.issued_at)>Date.now()||
     Date.parse(p.issued_at)<Date.parse(observed.outcome_recorded_at)||
     !Number.isFinite(Date.parse(observed.outcome_recorded_at)))return held;
  const verified=verifyAttestation(consumerAttestation,{publicKey:key,
   expectedSubject:{type:'one-body-consumer-disposition',id:observed.review_key}});
  if(verified.ok!==true)return held;
  return {...held,consumer_disposition_status:c.disposition,
   consumer_signature_verified:true,consumer_attestation_sha256:attestations.digest(consumerAttestation),
   consumer_reported_evidence_sha256:c.evidence_sha256,
   live_adoption_verified:false,heartbeat_connected:false};
 }catch{return held;}
}
