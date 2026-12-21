// Offline evidence consistency only. No host access, launch, stop, or admission.
// Reuses fail-closed principles from EO-001 #2037/#2038/#2055/#2122.
// Supplied references are not independently authenticated observations.
import {createHash,createPublicKey,verify as verifySignature} from 'node:crypto';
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
    'evercraft.saban.containment-plan.v2',plan.platform,plan.source_commit,
    plan.scope_digest,plan.challenge_digest,plan.issued_at_ms,plan.expires_at_ms,...limitKeys.map(k=>plan.limits[k])
  ];
  return 'sha256:'+createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
const hold=reason=>Object.freeze({
  schema:'evercraft.saban.partner-containment-review.v2',
  state:'HOLD',reason,external_evidence_authenticated:false,
  hardware_isolation_verified:false,execution_authorized:false,
  partner_enrollment_authorized:false,
});
export function assessContainmentEvidence({plan,evidence,nowMs}={}){
  if(!keys(plan,['platform','source_commit','plan_digest','scope_digest','challenge_digest','issued_at_ms','expires_at_ms','limits'])||
     !['linux','windows'].includes(plan.platform)||!pin(plan.source_commit)||
     !hash(plan.plan_digest)||!hash(plan.scope_digest)||
     !hash(plan.challenge_digest)||!positive(nowMs)||!positive(plan.issued_at_ms)||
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
    schema:'evercraft.saban.partner-containment-review.v2',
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
