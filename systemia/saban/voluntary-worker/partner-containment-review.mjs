// Offline evidence consistency only. No host access, launch, stop, or admission.
// Reuses fail-closed principles from EO-001 #2037/#2038/#2055/#2122.
// Supplied references are not independently authenticated observations.
import {createHash,createPublicKey,verify as verifySignature} from 'node:crypto';
import {evaluateAmbientTrust} from '../ambient-device-trust.mjs';
import {normalizeMicroDeviceManifest} from '../microseed-device-bridge.mjs';
const readbackKeys=Object.freeze({cpu_limit_readback:'cpu_millicores',memory_limit_readback:'memory_bytes',process_limit_readback:'process_count',scratch_quota_readback:'scratch_bytes'});
const limitKeys=Object.freeze(['cpu_millicores','memory_bytes','process_count','scratch_bytes']);
const controls=Object.freeze([
  'cpu_limit_readback','memory_limit_readback','process_limit_readback',
  'scratch_quota_readback','over_limit_denied','protected_data_denied',
  'forbidden_network_denied','independent_descendant_termination',
  'offline_local_stop','stale_lease_rejected','rollback_verified',
]);
export const requiredContainmentControls=controls;
const hash=v=>typeof v==='string'&&/^sha256:[0-9a-f]{64}$/.test(v);
const pin=v=>typeof v==='string'&&/^[0-9a-f]{40}$/.test(v);
const own=(o,k)=>Object.hasOwn(o,k);
const record=o=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&
  (Object.getPrototypeOf(o)===Object.prototype||Object.getPrototypeOf(o)===null);
const keys=(o,expected)=>record(o)&&Object.keys(o).length===expected.length&&expected.every(k=>own(o,k));
const positive=v=>Number.isSafeInteger(v)&&v>0;
// Canonical binding, not a signature or independent attestation.
export function containmentPlanDigest(plan){
  const canonical=[
    'evercraft.saban.containment-plan.v3',plan.platform,plan.source_commit,
    plan.scope_digest,plan.subject_digest,plan.challenge_digest,plan.issued_at_ms,plan.expires_at_ms,...limitKeys.map(k=>plan.limits[k])
  ];
  return 'sha256:'+createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
const hold=reason=>Object.freeze({
  schema:'evercraft.saban.partner-containment-review.v3',
  state:'HOLD',reason,external_evidence_authenticated:false,
  hardware_isolation_verified:false,execution_authorized:false,
  partner_enrollment_authorized:false,
});
export function assessContainmentEvidence({plan,evidence,nowMs}={}){
  if(!keys(plan,['platform','source_commit','plan_digest','scope_digest','subject_digest','challenge_digest','issued_at_ms','expires_at_ms','limits'])||
     !['linux','windows'].includes(plan.platform)||!pin(plan.source_commit)||
     !hash(plan.plan_digest)||!hash(plan.scope_digest)||
     !hash(plan.subject_digest)||!hash(plan.challenge_digest)||!positive(nowMs)||!positive(plan.issued_at_ms)||
     !positive(plan.expires_at_ms)||plan.issued_at_ms>nowMs||plan.expires_at_ms<=nowMs||
     plan.expires_at_ms-plan.issued_at_ms>86400000)
    return hold('PLAN_MISSING_INVALID_OR_EXPIRED');
  if(!keys(plan.limits,limitKeys)||!limitKeys.every(k=>positive(plan.limits[k])))
    return hold('FINITE_RESOURCE_PLAN_REQUIRED');
  if(containmentPlanDigest(plan)!==plan.plan_digest)return hold('PLAN_DIGEST_MISMATCH');
  if(!keys(evidence,controls))return hold('EVIDENCE_SET_INCOMPLETE_OR_UNKNOWN');
  for(const control of controls){
    const row=evidence[control];
    const limitKey=Object.hasOwn(readbackKeys,control)?readbackKeys[control]:null;
    const rowKeys=['outcome','source_commit','plan_digest','scope_digest','platform',
      'observer','artifact_digest','observed_at_ms','challenge_digest'];
    if(limitKey)rowKeys.push('observed_limit');
    if(!keys(row,rowKeys)||
      row.outcome!=='observed_pass'||row.source_commit!==plan.source_commit||
      row.plan_digest!==plan.plan_digest||row.scope_digest!==plan.scope_digest||
      row.challenge_digest!==plan.challenge_digest||
      row.platform!==plan.platform||row.observer!=='independent_supervisor'||
      !hash(row.artifact_digest)||!positive(row.observed_at_ms)||
      row.observed_at_ms<plan.issued_at_ms||row.observed_at_ms>nowMs||
      row.observed_at_ms>=plan.expires_at_ms)
      return hold('CONTROL_EVIDENCE_INVALID:'+control);
    if(limitKey&&(!positive(row.observed_limit)||row.observed_limit!==plan.limits[limitKey]))
      return hold('RESOURCE_READBACK_MISMATCH:'+control);
  }
  // A consistent packet is only a candidate for independent human review.
  // The caller must supply the independently issued challenge from trusted state.
  // No actual readback, signature validation, replay ledger, policy approval, or execution.
  return Object.freeze({
    schema:'evercraft.saban.partner-containment-review.v3',
    state:'CONSISTENT_PACKET_REVIEW_REQUIRED',
    controls_present:controls.length,
    external_evidence_authenticated:false,hardware_isolation_verified:false,
    execution_authorized:false,partner_enrollment_authorized:false,
  });
}

// Caller supplies bounded, already collected artifact bytes. No file reads,
// parsing of artifact contents, signature validation or trust enrollment here.
export function assessContainmentArtifactBundle({plan,evidence,artifacts,nowMs}={}){
  const review=assessContainmentEvidence({plan,evidence,nowMs});
  if(review.state==='HOLD')return review;
  if(!keys(artifacts,controls))return hold('ARTIFACT_SET_INCOMPLETE_OR_UNKNOWN');
  const rows=[];
  for(const control of controls){
    const bytes=artifacts[control];
    if(!Buffer.isBuffer(bytes)||bytes.length===0||bytes.length>65536)
      return hold('ARTIFACT_BYTES_INVALID:'+control);
    const actual='sha256:'+createHash('sha256').update(bytes).digest('hex');
    const row=evidence[control];
    if(actual!==row.artifact_digest)return hold('ARTIFACT_DIGEST_MISMATCH:'+control);
    rows.push([control,row.outcome,row.observer,row.observed_at_ms,
      actual,Object.hasOwn(row,'observed_limit')?row.observed_limit:null]);
  }
  const packet=['evercraft.saban.containment-artifact-bundle.v1',plan.plan_digest,rows];
  return Object.freeze({...review,
    state:'ARTIFACT_BYTES_MATCH_REVIEW_REQUIRED',
    artifact_bytes_matched:true,
    artifact_bundle_digest:'sha256:'+createHash('sha256').update(JSON.stringify(packet)).digest('hex'),
    artifact_contents_semantically_verified:false,
  });
}

// Separate domain from MicroSeed execution receipts: never relabel a worker
// execution signature as a supervisor containment observation.
// The trust anchor MUST come from trusted caller configuration, not the packet.
// Ambient Registry integration and durable challenge consumption remain held.
const signerId=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v);
export function containmentObserverSigningPayload(attestation){
  return Buffer.from(JSON.stringify([
    'evercraft.saban.containment-observer-attestation.v1',
    attestation.key_id,attestation.manifest_digest,attestation.scope_digest,
    attestation.challenge_digest,attestation.plan_digest,attestation.bundle_digest,
    attestation.signed_at_ms
  ]));
}
export function assessSignedContainmentBundle({plan,evidence,artifacts,attestation,trustedAnchor,nowMs}={}){
  const review=assessContainmentArtifactBundle({plan,evidence,artifacts,nowMs});
  if(review.state==='HOLD')return review;
  if(!keys(trustedAnchor,['key_id','public_key_pem','role','platform','scope_digest',
    'manifest_digest','valid_from_ms','valid_until_ms','revoked'])||
    !signerId(trustedAnchor.key_id)||trustedAnchor.role!=='containment_supervisor'||
    trustedAnchor.platform!==plan.platform||trustedAnchor.scope_digest!==plan.scope_digest||
    !hash(trustedAnchor.manifest_digest)||trustedAnchor.revoked!==false||
    !positive(trustedAnchor.valid_from_ms)||!positive(trustedAnchor.valid_until_ms)||
    trustedAnchor.valid_from_ms>nowMs||trustedAnchor.valid_until_ms<=nowMs||
    typeof trustedAnchor.public_key_pem!=='string'||trustedAnchor.public_key_pem.length>4096)
    return hold('OBSERVER_TRUST_ANCHOR_INVALID');
  if(!keys(attestation,['schema','key_id','manifest_digest','scope_digest','challenge_digest',
    'plan_digest','bundle_digest','signed_at_ms','signature_base64'])||
    attestation.schema!=='evercraft.saban.containment-observer-attestation.v1'||
    attestation.key_id!==trustedAnchor.key_id||attestation.manifest_digest!==trustedAnchor.manifest_digest||
    attestation.scope_digest!==plan.scope_digest||attestation.challenge_digest!==plan.challenge_digest||
    attestation.plan_digest!==plan.plan_digest||attestation.bundle_digest!==review.artifact_bundle_digest||
    !positive(attestation.signed_at_ms)||attestation.signed_at_ms<plan.issued_at_ms||
    attestation.signed_at_ms<trustedAnchor.valid_from_ms||attestation.signed_at_ms>nowMs||
    controls.some(k=>evidence[k].observed_at_ms>attestation.signed_at_ms)||
    typeof attestation.signature_base64!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(attestation.signature_base64))
    return hold('OBSERVER_ATTESTATION_INVALID');
  try{
    const key=createPublicKey(trustedAnchor.public_key_pem);
    const signature=Buffer.from(attestation.signature_base64,'base64');
    if(key.asymmetricKeyType!=='ed25519'||signature.length!==64||
      signature.toString('base64')!==attestation.signature_base64||
      !verifySignature(null,containmentObserverSigningPayload(attestation),key,signature))
      return hold('OBSERVER_SIGNATURE_INVALID');
  }catch{return hold('OBSERVER_SIGNATURE_INVALID');}
  return Object.freeze({...review,state:'PINNED_OBSERVER_SIGNATURE_MATCH_REVIEW_REQUIRED',
    observer_signature_matches_supplied_key:true,
    // Supplied anchor provenance and physical observer independence are not verified.
    external_evidence_authenticated:false,
    current_registry_trust_verified:false,
    challenge_consumption_verified:false,
  });
}

// Read-only compatibility with existing Ambient/MicroSeed trust snapshots.
// The selected device ID, record and manifest MUST originate in trusted
// operator configuration; do not accept them from an evidence submission.
// This does not read a live registry or grant any observer role.
const instant=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&
  new Date(v).toISOString()===v?Date.parse(v):NaN;
// Subject identity comes from the caller's trusted inventory, not evidence.
// A digest binds the identifiers but cannot establish physical independence.
export function containmentSubjectDigest(subject){
  return 'sha256:'+createHash('sha256').update(JSON.stringify([
    'evercraft.saban.containment-subject.v1',subject.device_id,subject.attestation_identity
  ])).digest('hex');
}
export function assessAmbientContainmentBundle({plan,evidence,artifacts,attestation,
  expectedObserverDeviceId,expectedSubject,ambientRecord,observerManifest,nowMs}={}){
  const review=assessContainmentArtifactBundle({plan,evidence,artifacts,nowMs});
  if(review.state==='HOLD')return review;
  try{
    const r=ambientRecord,m=observerManifest;
    if(!signerId(expectedObserverDeviceId)||!record(r)||!record(m)||
      r.schema!=='evercraft.saban.ambient-device-trust.v1'||
      m.schema!=='evercraft.microseed.device-manifest.v1'||
      r.device_id!==expectedObserverDeviceId||m.device_id!==expectedObserverDeviceId||
      r.state!=='active'||r.revoked_at!==null||r.revocation_ref_hash!==null||
      !hash(r.authorization_ref_hash)||r.authorization_ref_hash!==m.authorization_ref_hash||
      !hash(r.capability_manifest_hash)||r.capability_manifest_hash!==m.manifest_hash||
      normalizeMicroDeviceManifest(m).manifest_hash!==m.manifest_hash||
      !positive(r.heartbeat_target_seconds)||r.heartbeat_target_seconds>3600||
      r.attestation_mode!=='device'||m.attestation?.mode!=='device'||
      !signerId(r.attestation_identity)||r.attestation_identity!==m.attestation.device_identity||
      m.attestation.receipt_signing_required!==true||
      m.compute_execution_mode!=='none'||m.supported_workloads?.length!==0)
      return hold('AMBIENT_OBSERVER_BINDING_INVALID');
    if(!keys(expectedSubject,['device_id','attestation_identity'])||
      !signerId(expectedSubject.device_id)||!signerId(expectedSubject.attestation_identity))
      return hold('CONTAINMENT_SUBJECT_REQUIRED');
    if(expectedSubject.device_id.toLowerCase()===r.device_id.toLowerCase()||
      expectedSubject.attestation_identity.toLowerCase()===r.attestation_identity.toLowerCase())
      return hold('OBSERVER_SUBJECT_IDENTITY_OVERLAP');
    if(containmentSubjectDigest(expectedSubject)!==plan.subject_digest)
      return hold('CONTAINMENT_SUBJECT_BINDING_MISMATCH');
    const expiry=instant(r.authorization_expires_at),heartbeat=instant(r.last_heartbeat_at);
    if(!positive(expiry)||!positive(heartbeat)||expiry<=nowMs||heartbeat>nowMs||
      nowMs-heartbeat>r.heartbeat_target_seconds*2000||
      evaluateAmbientTrust(r,{now:new Date(nowMs)}).eligible!==true)
      return hold('AMBIENT_OBSERVER_NOT_CURRENT');
    const caps=m.declared_capabilities;
    if(!Array.isArray(caps)||caps.length!==1||
      caps[0].kind!=='containment_observer'||
      caps[0].operations?.length!==1||caps[0].operations[0]!=='review_evidence'||
      !keys(caps[0].metadata,['platform','scope_digest','subject_digest'])||
      caps[0].metadata.platform!==plan.platform||caps[0].metadata.scope_digest!==plan.scope_digest||
      caps[0].metadata.subject_digest!==plan.subject_digest)
      return hold('AMBIENT_OBSERVER_ROLE_NOT_BOUND');
    if(!Array.isArray(r.history)||r.history.length>10000)
      return hold('AMBIENT_OBSERVER_AUTHORIZATION_HISTORY_INVALID');
    const approval=r.history.filter(x=>x?.action==='authorize').at(-1);
    const issued=instant(approval?.authorized_at);
    if(!positive(issued)||issued>heartbeat||issued>nowMs||
      approval.device_id!==expectedObserverDeviceId||
      approval.capability_manifest_hash!==m.manifest_hash||
      approval.authorization_ref_hash!==r.authorization_ref_hash||
      approval.authorization_expires_at!==r.authorization_expires_at||
      controls.some(k=>evidence[k].observed_at_ms<issued))
      return hold('AMBIENT_OBSERVER_AUTHORIZATION_HISTORY_INVALID');
    const anchor={key_id:m.attestation.receipt_key_id,
      public_key_pem:m.attestation.receipt_public_key_pem,role:'containment_supervisor',
      platform:plan.platform,scope_digest:plan.scope_digest,manifest_digest:m.manifest_hash,
      valid_from_ms:issued,valid_until_ms:expiry,revoked:false};
    const signed=assessSignedContainmentBundle({plan,evidence,artifacts,attestation,trustedAnchor:anchor,nowMs});
    if(signed.state==='HOLD')return signed;
    return Object.freeze({...signed,state:'AMBIENT_SNAPSHOT_SIGNATURE_MATCH_REVIEW_REQUIRED',
      supplied_ambient_snapshot_matches:true,subject_observer_ids_distinct:true,
      physical_observer_independence_verified:false,current_registry_trust_verified:false,
      external_evidence_authenticated:false});
  }catch{return hold('AMBIENT_OBSERVER_SNAPSHOT_INVALID');}
}
