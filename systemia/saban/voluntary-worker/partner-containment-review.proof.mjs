import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {createAmbientTrustRecord,markAmbientCandidate,authorizeAmbientDevice,heartbeatAmbientDevice,revokeAmbientDevice} from '../ambient-device-trust.mjs';
import {normalizeMicroDeviceManifest} from '../microseed-device-bridge.mjs';
import {assessContainmentEvidence,requiredContainmentControls,containmentPlanDigest,assessContainmentArtifactBundle,assessSignedContainmentBundle,containmentObserverSigningPayload,assessAmbientContainmentBundle,containmentSubjectDigest} from './partner-containment-review.mjs';

const nowMs=1800000000000;
const digest=c=>'sha256:'+c.repeat(64);
const expectedSubject={device_id:'fixture-subject',attestation_identity:'fixture-subject-identity'};
const plan={platform:'windows',source_commit:'a'.repeat(40),plan_digest:digest('b'),
  scope_digest:digest('c'),subject_digest:containmentSubjectDigest(expectedSubject),challenge_digest:digest('e'),issued_at_ms:nowMs-1000,expires_at_ms:nowMs+1000,
  limits:{cpu_millicores:250,memory_bytes:268435456,process_count:4,scratch_bytes:1048576}};
plan.plan_digest=containmentPlanDigest(plan);
const readbacks={cpu_limit_readback:'cpu_millicores',memory_limit_readback:'memory_bytes',process_limit_readback:'process_count',scratch_quota_readback:'scratch_bytes'};
const evidence=Object.fromEntries(requiredContainmentControls.map(k=>[k,{
  outcome:'observed_pass',source_commit:plan.source_commit,plan_digest:plan.plan_digest,
  scope_digest:plan.scope_digest,challenge_digest:plan.challenge_digest,platform:plan.platform,observer:'independent_supervisor',
  artifact_digest:digest('d'),observed_at_ms:nowMs-1,
  ...(Object.hasOwn(readbacks,k)?{observed_limit:plan.limits[readbacks[k]]}:{}),
}]));
const check=(p=plan,e=evidence)=>assessContainmentEvidence({plan:p,evidence:e,nowMs});
const deny=(p,e)=>{const r=check(p,e);assert.equal(r.state,'HOLD');assert.equal(r.execution_authorized,false);};
const good=check();
assert.equal(good.state,'CONSISTENT_PACKET_REVIEW_REQUIRED');
assert.equal(good.controls_present,11);
for(const key of ['execution_authorized','partner_enrollment_authorized','external_evidence_authenticated','hardware_isolation_verified'])
  assert.equal(good[key],false);
for(const key of requiredContainmentControls){
  const missing={...evidence};delete missing[key];deny(plan,missing);
}
const row=evidence.independent_descendant_termination;
for(const patch of [{outcome:'unknown'},{outcome:'failed'},{observer:'worker_self_report'},
  {scope_digest:digest('e')},{source_commit:'f'.repeat(40)},{plan_digest:digest('f')},
  {platform:'linux'},{artifact_digest:'unverified'},{observed_at_ms:nowMs+1},
  {observed_at_ms:nowMs-86400001},{observed_at_ms:plan.issued_at_ms-1},{challenge_digest:digest('f')}]){
  deny(plan,{...evidence,independent_descendant_termination:{...row,...patch}});
}
deny({...plan,expires_at_ms:nowMs},evidence);
deny({...plan,limits:{...plan.limits,memory_bytes:Infinity}},evidence);
deny({...plan,limits:{...plan.limits,scratch_bytes:0}},evidence);
deny(plan,Object.create(evidence));
deny(plan,{...evidence,unexpected:row});
for(const [control,limit] of Object.entries(readbacks)){
  const r=evidence[control];
  for(const observed_limit of [plan.limits[limit]+1,plan.limits[limit]-1,Infinity,'250']){
    deny(plan,{...evidence,[control]:{...r,observed_limit}});
  }
  const missing={...r};delete missing.observed_limit;
  deny(plan,{...evidence,[control]:missing});
}
const tampered={...plan,limits:{...plan.limits,cpu_millicores:500}};
assert.equal(check(tampered).reason,'PLAN_DIGEST_MISMATCH');
const rehashed={...tampered,plan_digest:containmentPlanDigest(tampered)};
deny(rehashed,evidence);
assert.equal(containmentPlanDigest({...plan,limits:Object.fromEntries(Object.entries(plan.limits).reverse())}),plan.plan_digest);
for(const patch of [{issued_at_ms:nowMs+1},{issued_at_ms:nowMs-86400000},{challenge_digest:'invalid'}]){
  const changed={...plan,...patch};
  changed.plan_digest=containmentPlanDigest(changed);
  deny(changed,evidence);
}
const freshChallenge={...plan,challenge_digest:digest('f')};
freshChallenge.plan_digest=containmentPlanDigest(freshChallenge);
deny(freshChallenge,evidence);
const missingChallenge={...row};delete missingChallenge.challenge_digest;
deny(plan,{...evidence,independent_descendant_termination:missingChallenge});
assert.equal(assessContainmentEvidence().state,'HOLD');
const artifacts=Object.fromEntries(requiredContainmentControls.map(k=>[k,Buffer.from('synthetic:'+k)]));
const bundledEvidence=Object.fromEntries(requiredContainmentControls.map(k=>[k,{
  ...evidence[k],artifact_digest:'sha256:'+createHash('sha256').update(artifacts[k]).digest('hex'),
}]));
const bundle=(e=bundledEvidence,a=artifacts)=>assessContainmentArtifactBundle({plan,evidence:e,artifacts:a,nowMs});
const bundleGood=bundle();
assert.equal(bundleGood.state,'ARTIFACT_BYTES_MATCH_REVIEW_REQUIRED');
assert.equal(bundleGood.artifact_contents_semantically_verified,false);
assert.equal(bundleGood.external_evidence_authenticated,false);
assert.equal(bundleGood.execution_authorized,false);
assert.equal(bundleGood.partner_enrollment_authorized,false);
assert.match(bundleGood.artifact_bundle_digest,/^sha256:[0-9a-f]{64}$/);
assert.equal(bundle(Object.fromEntries(Object.entries(bundledEvidence).reverse()),Object.fromEntries(Object.entries(artifacts).reverse())).artifact_bundle_digest,bundleGood.artifact_bundle_digest);
const first=requiredContainmentControls[0];
for(const bad of [Buffer.from('tampered'),Buffer.alloc(0),Buffer.alloc(65537),'not-bytes']){
  assert.equal(bundle(bundledEvidence,{...artifacts,[first]:bad}).state,'HOLD');
}
const incomplete={...artifacts};delete incomplete[first];
assert.equal(bundle(bundledEvidence,incomplete).state,'HOLD');
assert.equal(bundle(bundledEvidence,{...artifacts,unexpected:Buffer.from('x')}).state,'HOLD');
const changed={...bundledEvidence,[first]:{...bundledEvidence[first],observed_at_ms:nowMs-2}};
assert.notEqual(bundle(changed).artifact_bundle_digest,bundleGood.artifact_bundle_digest);
// Ephemeral fixture keys only; no runtime identity or registry changes.
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const anchor={key_id:'fixture-supervisor',public_key_pem:publicKey.export({type:'spki',format:'pem'}),
  role:'containment_supervisor',platform:plan.platform,scope_digest:plan.scope_digest,
  manifest_digest:digest('a'),valid_from_ms:nowMs-2000,valid_until_ms:nowMs+2000,revoked:false};
const unsigned={schema:'evercraft.saban.containment-observer-attestation.v1',
  key_id:anchor.key_id,manifest_digest:anchor.manifest_digest,scope_digest:plan.scope_digest,
  challenge_digest:plan.challenge_digest,plan_digest:plan.plan_digest,bundle_digest:bundleGood.artifact_bundle_digest,
  signed_at_ms:nowMs};
const attestation={...unsigned,signature_base64:sign(null,containmentObserverSigningPayload(unsigned),privateKey).toString('base64')};
const signed=(s=attestation,t=anchor,e=bundledEvidence,a=artifacts)=>assessSignedContainmentBundle({plan,evidence:e,artifacts:a,attestation:s,trustedAnchor:t,nowMs});
const signedGood=signed();
assert.equal(signedGood.state,'PINNED_OBSERVER_SIGNATURE_MATCH_REVIEW_REQUIRED');
assert.equal(signedGood.observer_signature_matches_supplied_key,true);
for(const k of ['external_evidence_authenticated','current_registry_trust_verified','challenge_consumption_verified','hardware_isolation_verified','execution_authorized','partner_enrollment_authorized'])
  assert.equal(signedGood[k],false);
for(const patch of [{revoked:true},{role:'worker'},{platform:'linux'},{scope_digest:digest('f')},
  {valid_until_ms:nowMs},{valid_from_ms:nowMs+1},{manifest_digest:digest('f')},
  {public_key_pem:generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'pem'})}]){
  assert.equal(signed(attestation,{...anchor,...patch}).state,'HOLD');
}
for(const patch of [{key_id:'wrong'},{challenge_digest:digest('f')},{bundle_digest:digest('f')},
  {signature_base64:Buffer.alloc(64).toString('base64')},{signed_at_ms:nowMs+1},
  {signed_at_ms:nowMs-2},{schema:'evercraft.microseed.execution-receipt.v1'}]){
  assert.equal(signed({...attestation,...patch}).state,'HOLD');
}
assert.equal(signed(attestation,anchor,changed).state,'HOLD');
assert.equal(signed(attestation,anchor,bundledEvidence,{...artifacts,[first]:Buffer.from('tampered')}).state,'HOLD');
assert.equal(assessSignedContainmentBundle({plan,evidence:bundledEvidence,artifacts,attestation,nowMs}).state,'HOLD');
const iso=n=>new Date(n).toISOString();
const observerManifest=normalizeMicroDeviceManifest({
  device_id:'fixture-observer',bridge_mode:'native_agent',compute_execution_mode:'none',
  authorization_ref:'synthetic-only-approval',supported_workloads:[],
  capabilities:[{kind:'containment_observer',operations:['review_evidence'],
    metadata:{platform:plan.platform,scope_digest:plan.scope_digest,subject_digest:plan.subject_digest}}],
  attestation:{mode:'device',device_identity:'fixture-observer-identity',receipt_signing_required:true,
    receipt_public_key_pem:anchor.public_key_pem,receipt_key_id:anchor.key_id},
  observed_at:iso(nowMs-3000),
});
let trust=createAmbientTrustRecord({device_id:observerManifest.device_id,observed_at:iso(nowMs-3000)});
trust=markAmbientCandidate(trust,{capability_manifest_hash:observerManifest.manifest_hash,observed_at:iso(nowMs-2500)});
trust=authorizeAmbientDevice(trust,{approval_ref:'synthetic-only-approval',expires_at:iso(nowMs+2000),
  heartbeat_target_seconds:30,attestation_mode:'device',attestation_identity:'fixture-observer-identity',authorized_at:iso(nowMs-2000)});
trust=heartbeatAmbientDevice(trust,{capability_manifest_hash:observerManifest.manifest_hash,
  attestation_identity:'fixture-observer-identity',observed_at:iso(nowMs-500)});
const ambientUnsigned={...unsigned,manifest_digest:observerManifest.manifest_hash};
const ambientAttestation={...ambientUnsigned,signature_base64:sign(null,containmentObserverSigningPayload(ambientUnsigned),privateKey).toString('base64')};
const ambient=(r=trust,m=observerManifest,expectedObserverDeviceId='fixture-observer',subject=expectedSubject)=>
  assessAmbientContainmentBundle({plan,evidence:bundledEvidence,artifacts,attestation:ambientAttestation,
    expectedObserverDeviceId,expectedSubject:subject,ambientRecord:r,observerManifest:m,nowMs});
const ambientGood=ambient();
assert.equal(ambientGood.state,'AMBIENT_SNAPSHOT_SIGNATURE_MATCH_REVIEW_REQUIRED');
assert.equal(ambientGood.supplied_ambient_snapshot_matches,true);
assert.equal(ambientGood.subject_observer_ids_distinct,true);
assert.equal(ambientGood.physical_observer_independence_verified,false);
for(const k of ['current_registry_trust_verified','external_evidence_authenticated','execution_authorized','partner_enrollment_authorized','hardware_isolation_verified'])
  assert.equal(ambientGood[k],false);
for(const patch of [{last_heartbeat_at:'invalid'},{last_heartbeat_at:iso(nowMs+1)},
  {last_heartbeat_at:iso(nowMs-60001)},{authorization_expires_at:'invalid'},
  {authorization_expires_at:iso(nowMs)},{authorization_ref_hash:digest('f')},
  {attestation_identity:'wrong'},{heartbeat_target_seconds:Infinity},{history:[]}]){
  assert.equal(ambient({...trust,...patch}).state,'HOLD');
}
assert.equal(ambient(revokeAmbientDevice(trust,{approval_ref:'fixture-revoke',revoked_at:iso(nowMs)})).state,'HOLD');
assert.equal(ambient(trust,observerManifest,'wrong-observer').state,'HOLD');
assert.equal(ambient(trust,{...observerManifest,compute_execution_mode:'native_device'}).state,'HOLD');
assert.equal(ambient(trust,{...observerManifest,declared_capabilities:[]}).state,'HOLD');
assert.equal(ambient(trust,observerManifest,'fixture-observer',null).reason,'CONTAINMENT_SUBJECT_REQUIRED');
assert.equal(ambient(trust,observerManifest,'fixture-observer',{...expectedSubject,device_id:'FIXTURE-OBSERVER'}).reason,'OBSERVER_SUBJECT_IDENTITY_OVERLAP');
assert.equal(ambient(trust,observerManifest,'fixture-observer',{...expectedSubject,attestation_identity:'fixture-observer-identity'}).reason,'OBSERVER_SUBJECT_IDENTITY_OVERLAP');
assert.equal(ambient(trust,observerManifest,'fixture-observer',{...expectedSubject,device_id:'other-subject'}).reason,'CONTAINMENT_SUBJECT_BINDING_MISMATCH');
assert.equal(check({...plan,subject_digest:digest('f')}).reason,'PLAN_DIGEST_MISMATCH');
// Regression: hosted diagnostic records are not independent partner evidence.
// These minimal projections reflect run 51093211115, not a new observation.
const hostedDiagnostics={
  process_limit_readback:{schema:'evercraft.saban.windows-appcontainer-job-membership-diagnostic.v1',phase:'ready',assigned_count:2,listed_count:2,expected_id_matches:1,other_entries:1,execution_authorized:false},
  offline_local_stop:{schema:'evercraft.saban.windows-appcontainer-hold-cleanup-observation.v1',accounting_gate_passed:false,owned_job_handle_closed:true,known_child_signaled:true,shutdown_verified:false,execution_authorized:false},
  scratch_quota_readback:{schema:'evercraft.saban.windows-appcontainer-storage-access-observation.v1',synthetic_only:true,unapproved_file_creation_explicitly_denied:true,hard_storage_quota_proven:false,execution_authorized:false},
  forbidden_network_denied:{schema:'evercraft.saban.windows-loopback-child-observation.v1',exit_code:112,explicit_access_denial:false,connect_timed_out:true,execution_authorized:false},
};
for(const [control,diagnostic] of Object.entries(hostedDiagnostics)){
  const result=check(plan,{...evidence,[control]:diagnostic});
  assert.equal(result.state,'HOLD');
  assert.equal(result.reason,'CONTROL_EVIDENCE_INVALID:'+control);
  assert.equal(result.execution_authorized,false);
  assert.equal(result.partner_enrollment_authorized,false);
}
console.log(JSON.stringify({ok:true,synthetic_only:true,controls:11,
  complete_packet_still_held_for_review:true,negative_cases:102,hosted_diagnostic_rows_rejected:true,subject_observer_identity_separation_fixture:true,ambient_snapshot_binding_fixture:true,pinned_observer_signature_fixture:true,artifact_byte_binding:true,challenge_and_observation_window_bound:true,exact_numeric_readback_required:true,plan_digest_bound:true,execution_authorized:false}));
