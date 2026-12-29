import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EvercraftPassport} from '../passport/passport.mjs';
import {EvercraftIntakeFabric} from '../intake-fabric/intake.mjs';
import {mapAdvancementConsumers} from './one-body-consumer-impact.mjs';
import {prepareConsumerReview,stageConsumerReview,observeConsumerReview,observeConsumerMission,observeConsumerDisposition} from './one-body-consumer-intake.mjs';

function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'consumer-intake-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const dir=name=>{const p=path.join(root,name);fs.mkdirSync(p,{mode:0o700});return p};
 const intakeStateDir=dir('intake'),passportStateDir=dir('passport');
 const review={schema:'evercraft.one-body.advancement-review.v1',contribution_key:'materials-research',
  base:'1'.repeat(40),head:'2'.repeat(40),installed_revision:'3'.repeat(40),
  files:[{path:'research/materials.mjs'},{path:'tests/materials.test.mjs'}],
  consumers:[{lane:'science-research'}]};
 const mesh={schema:'evercraft.capability-mesh.coverage.v1',summary:{public_product_count:1},
  products:[{product_key:'material-atlas',lane_evidence:{context:[{ref:'research/materials.mjs',present:true}]}}]};
 const registry={schema:'evercraft.kaidance.company-lanes.v1',lanes:[
  {lane_key:'science-research',products:['material-atlas'],source_files:['research/materials.mjs']},
  {lane_key:'education',products:['material-atlas']}]};
 const impact=mapAdvancementConsumers({review,mesh,registry});
 assert.equal(impact.status,'explicit_reference_review_ready');
 const reviewKey=impact.recipients.find(x=>x.key==='science-research').review_key;
 const adapterActorRef='adapter:consumer-proof';
 return {intakeStateDir,passportStateDir,review,mesh,registry,reviewKey,adapterActorRef};
}
function grant(passport,actor,scopes){
 passport.issueGrant({grant_id:actor,idempotency_key:actor,subject_ref:actor,
   issuer_ref:'evercraft:identity-authority',product:'evercraft-intake',scopes,
   starts_at:new Date(Date.now()-3600000).toISOString(),
   ends_at:new Date(Date.now()+3600000).toISOString(),
   authority_state:'verified_identity_authority',authority_receipt_ref:'identity:synthetic-proof'});
}
test('selected consumer review uses real Passport and Intake; replay is inert and admission remains separate',t=>{
 const f=fixture(t),plan=prepareConsumerReview(f);
 const input={...f,expectedFingerprint:plan.fingerprint};
 assert.equal(plan.candidate.source_trust_state,'untrusted_external');
 assert.equal(plan.admission_granted,false);
 const passport=new EvercraftPassport({stateDir:f.passportStateDir});
 assert.throws(()=>stageConsumerReview(input),/consumer_review_adapter_not_authorized/);
 assert.throws(()=>stageConsumerReview({...input,expectedFingerprint:'sha256:'+'0'.repeat(64)}),/fingerprint_mismatch/);
 grant(passport,f.adapterActorRef,['intake.write.agent']);
 const reader='adapter:consumer-reader';
 grant(passport,reader,['intake.read']);
 const first=stageConsumerReview(input);
 assert.equal(first.state,'candidate_only');
 assert.equal(first.admission_granted,false);
 assert.equal(first.execution_granted,false);
 assert.equal(first.live_adoption_verified,false);
 const replay=stageConsumerReview({...input,review:{...f.review,installed_revision:'4'.repeat(40)}});
 assert.equal(replay.state,'duplicate');
 assert.equal(replay.candidate_id,first.candidate_id);
 const intake=new EvercraftIntakeFabric({stateDir:f.intakeStateDir,passportStateDir:f.passportStateDir});
 assert.throws(()=>intake.buildSystemiaAdmissionPacket(first.candidate_id,{actor_ref:reader}),/candidate_not_accepted/);
 assert.throws(()=>stageConsumerReview({...input,adapterActorRef:'adapter:consumer-denied'}),/adapter_not_authorized/);
 const changed={...f,registry:{...f.registry,lanes:f.registry.lanes.map(l=>l.lane_key==='science-research'?
   {...l,proof_tests:['tests/materials.test.mjs']}:l)}};
 const next=prepareConsumerReview(changed);
 assert.notEqual(next.fingerprint,plan.fingerprint);
 assert.throws(()=>stageConsumerReview({...changed,expectedFingerprint:plan.fingerprint}),/fingerprint_mismatch/);
 assert.throws(()=>stageConsumerReview({...changed,expectedFingerprint:next.fingerprint}),/intake_replay_conflict/);
 assert.equal(fs.readFileSync(path.join(f.intakeStateDir,'candidates.jsonl'),'utf8').trim().split('\n').length,1);
});
test('invalid or unselected source review fails without generating a candidate',t=>{
 const f=fixture(t);
 assert.throws(()=>prepareConsumerReview({...f,mesh:null}),/consumer_impact_held/);
 assert.throws(()=>prepareConsumerReview({...f,reviewKey:'impact-'+'0'.repeat(32)}),/consumer_review_not_found/);
 assert.throws(()=>prepareConsumerReview({...f,adapterActorRef:'unknown'}),/identity_invalid/);
 const plan=prepareConsumerReview(f);
 assert.throws(()=>stageConsumerReview({...f,expectedFingerprint:plan.fingerprint,intakeStateDir:f.passportStateDir}),/state_overlap/);
});

test('consumer decision readback is source-bound and never confuses acceptance with mission adoption',t=>{
 const f=fixture(t),plan=prepareConsumerReview(f);
 const passport=new EvercraftPassport({stateDir:f.passportStateDir});
 const reader='adapter:consumer-reader',admitter='adapter:consumer-admitter';
 grant(passport,f.adapterActorRef,['intake.write.agent']);
 grant(passport,reader,['intake.read']);
 grant(passport,admitter,['intake.admit']);
 const first=stageConsumerReview({...f,expectedFingerprint:plan.fingerprint});
 const opts={...f,expectedFingerprint:plan.fingerprint,candidateId:first.candidate_id,readerActorRef:reader};
 assert.equal(observeConsumerReview(opts).status,'awaiting_intake_decision');
 assert.equal(observeConsumerReview({...opts,readerActorRef:'adapter:consumer-denied'}).status,'candidate_missing_or_read_denied');
 assert.throws(()=>observeConsumerReview({...opts,expectedFingerprint:'sha256:'+'0'.repeat(64)}),/fingerprint_mismatch/);
 const changed={...f,registry:{...f.registry,lanes:f.registry.lanes.map(l=>l.lane_key==='science-research'?{...l,proof_tests:['tests/materials.test.mjs']}:l)}};
 const next=prepareConsumerReview(changed);
 assert.equal(observeConsumerReview({...opts,...changed,expectedFingerprint:next.fingerprint}).status,'candidate_binding_conflict');
 const intake=new EvercraftIntakeFabric({stateDir:f.intakeStateDir,passportStateDir:f.passportStateDir});
 const decision={candidate_id:first.candidate_id,actor_ref:admitter,reason:'isolated synthetic review',evidence_ref:'proof:consumer-admission'};
 intake.decideAdmission({...decision,idempotency_key:'consumer-hold-proof',decision:'hold'});
 assert.equal(observeConsumerReview(opts).status,'intake_hold');
 intake.decideAdmission({...decision,idempotency_key:'consumer-accept-proof',decision:'accept',mission_ref:'mission:consumer-review-proof'});
 const accepted=observeConsumerReview(opts);
 assert.equal(accepted.status,'intake_accepted_mission_admission_unverified');
 assert.equal(accepted.intake_acceptance_observed,true);
 assert.equal(accepted.mission_ref,'mission:consumer-review-proof');
 for(const key of ['mission_admission_verified','source_custody_verified','execution_granted','live_adoption_verified','heartbeat_connected'])assert.equal(accepted[key],false);
 assert.match(accepted.packet_receipt_hash,/^sha256:[a-f0-9]{64}$/);
 assert.deepEqual(observeConsumerReview(opts),accepted);
 const file=path.join(f.intakeStateDir,'admission-decisions.jsonl');
 const rows=fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
 rows[rows.length-1].mission_ref='mission:tampered';
 fs.writeFileSync(file,rows.map(x=>JSON.stringify(x)).join('\n')+'\n');
 assert.equal(observeConsumerReview(opts).status,'decision_binding_conflict');
});

import {admitMission} from '../control-plane/control-plane.mjs';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {createAttestationPayload,signAttestation} from '../lineage/signatures.mjs';
test('accepted review requires original mission custody and exact durable consumer linkage',async t=>{
 const f=fixture(t),plan=prepareConsumerReview(f);
 const passport=new EvercraftPassport({stateDir:f.passportStateDir});
 const reader='adapter:consumer-reader',admitter='adapter:consumer-admitter';
 grant(passport,f.adapterActorRef,['intake.write.agent']);
 grant(passport,reader,['intake.read']);
 grant(passport,admitter,['intake.admit']);
 const first=stageConsumerReview({...f,expectedFingerprint:plan.fingerprint});
 const opts={...f,expectedFingerprint:plan.fingerprint,candidateId:first.candidate_id,readerActorRef:reader};
 assert.equal((await observeConsumerMission(opts)).status,'awaiting_intake_decision');
 const intake=new EvercraftIntakeFabric({stateDir:f.intakeStateDir,passportStateDir:f.passportStateDir});
 const mission='consumer-review-proof';
 intake.decideAdmission({candidate_id:first.candidate_id,actor_ref:admitter,
  reason:'isolated proof',evidence_ref:'proof:consumer',idempotency_key:'consumer-mission-proof',
  decision:'accept',mission_ref:mission});
 const accepted=observeConsumerReview(opts);
 assert.equal((await observeConsumerMission(opts)).mission_admission_verified,false);
 const authorityRoot=fs.mkdtempSync(path.join(os.tmpdir(),'consumer-mission-'));
 fs.chmodSync(authorityRoot,0o700);t.after(()=>fs.rmSync(authorityRoot,{recursive:true,force:true}));
 const context_refs=['systemia:intake:'+first.candidate_id,
  'systemia:intake-packet:'+accepted.packet_receipt_hash,
  'systemia:intake-decision:'+accepted.decision_receipt_hash,
  'systemia:one-body-review:'+accepted.fingerprint,
  'systemia:one-body-review-key:'+accepted.review_key];
 function writePlan(refs=context_refs,candidate=first.candidate_id){
  const p=admitMission({request:{mission_key:mission,objective:'Review consumer advancement',
   context_refs:refs,tasks:[{work_key:'review',title:'Review advancement',work_type:'research',intake_candidate_ref:candidate}]}});
  const raw=JSON.stringify(p);fs.writeFileSync(path.join(authorityRoot,'admission.json'),raw,{mode:0o600});
  fs.writeFileSync(path.join(authorityRoot,'goal.json'),JSON.stringify(p.goal),{mode:0o600});
  return {mission_key:mission,admission_relpath:'admission.json',goal_relpath:'goal.json',
   admission_sha256:createHash('sha256').update(raw).digest('hex')};
 }
 const bound=writePlan(),input={...opts,authorityRoot,missionRecord:bound};
 const bytes=fs.readFileSync(path.join(authorityRoot,'goal.json'),'utf8');
 const result=await observeConsumerMission(input);
 assert.equal(result.status,'consumer_mission_checkpoint_reconciled');
 assert.equal(result.mission_admission_verified,true);
 assert.equal(result.durable_checkpoint_observed,true);
 for(const k of ['execution_granted','live_adoption_verified','heartbeat_connected','source_custody_verified'])assert.equal(result[k],false);
 assert.deepEqual(await observeConsumerMission(input),result);
 assert.equal(fs.readFileSync(path.join(authorityRoot,'goal.json'),'utf8'),bytes);
 const held=async record=>assert.equal((await observeConsumerMission({...input,missionRecord:record})).mission_admission_verified,false);
 await held({...bound,mission_key:'other'});
 await held({...bound,admission_sha256:'0'.repeat(64)});
 const drift=JSON.parse(bytes);drift.context_refs=drift.context_refs.slice(1);
 fs.writeFileSync(path.join(authorityRoot,'goal.json'),JSON.stringify(drift));await held(bound);
 await held(writePlan(context_refs.slice(1)));
 await held(writePlan(context_refs,'candidate_'+'0'.repeat(36)));
 const final=writePlan();fs.chmodSync(path.join(authorityRoot,'goal.json'),0o644);await held(final);
 fs.chmodSync(path.join(authorityRoot,'goal.json'),0o600);
 const goalPath=path.join(authorityRoot,'goal.json');
 let calls=0;
 const registry=createCapabilityRegistry([{capability_key:'consumer-proof',work_types:['research'],
  authority:'read-only',execute:async()=>{calls++;return {result:'complete',receipt_ref:'fixture:consumer-result'};}}]);
 const receipt=await executePersistedGoalWork({filePath:goalPath,workKey:'review',registry});
 assert.equal(receipt.ok,true);assert.equal(calls,1);
 const receiptPath=path.join(authorityRoot,'dispatch.json');
 function writeOutcome(value){
  const raw=JSON.stringify(value);fs.writeFileSync(receiptPath,raw,{mode:0o600});
  return {work_key:'review',receipt_relpath:'dispatch.json',
   receipt_sha256:createHash('sha256').update(raw).digest('hex')};
 }
 const outcome=writeOutcome(receipt),outOpts={...input,missionRecord:{...final,outcome}};
 const checkpointBytes=fs.readFileSync(goalPath,'utf8');
 const done=await observeConsumerMission(outOpts);
 assert.equal(done.mission_admission_verified,true);
 assert.equal(done.local_readonly_outcome_reconciled,true);
 assert.equal(done.outcome_status,'readonly_outcome_checkpoint_reconciled');
 assert.equal(done.outcome_receipt_sha256,outcome.receipt_sha256);
 assert.equal(done.live_adoption_verified,false);assert.equal(done.execution_granted,false);
 assert.deepEqual(await observeConsumerMission(outOpts),done);
 assert.equal(fs.readFileSync(goalPath,'utf8'),checkpointBytes);
 const holdOutcome=async locator=>{
  const result=await observeConsumerMission({...input,missionRecord:{...final,outcome:locator}});
  assert.equal(result.mission_admission_verified,true);
  assert.equal(result.local_readonly_outcome_reconciled,false);
  assert.equal(result.outcome_status,'outcome_receipt_held');
 };
 await holdOutcome({...outcome,receipt_sha256:'0'.repeat(64)});
 await holdOutcome({...outcome,receipt_relpath:'missing.json'});
 await holdOutcome({...outcome,receipt_relpath:'goal.json'});
 await holdOutcome(writeOutcome({...receipt,attempt:2}));
 await holdOutcome(writeOutcome({...receipt,attempt_key:'wrong'}));
 await holdOutcome(writeOutcome({...receipt,source_adapter_authority:'bounded'}));
 await holdOutcome(writeOutcome({...receipt,end_storage_revision:receipt.end_storage_revision-1}));
 await holdOutcome(writeOutcome({...receipt,external_effect_verified:true}));
 await holdOutcome(writeOutcome({...receipt,state:{...receipt.state,evidence_refs:[]}}));
 const restored=writeOutcome(receipt);fs.chmodSync(receiptPath,0o644);await holdOutcome(restored);
 fs.chmodSync(receiptPath,0o600);
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const trust={status:'active',role:'one-body-consumer-reviewer',
  recipient_kind:done.recipient.kind,recipient_key:done.recipient.key,key_id:'fixture-consumer-key',
  actor_id:'fixture-consumer',actor_type:'human',public_key_pem:publicKey.export({type:'spki',format:'pem'})};
 const claims={scope:'systemia.one-body.consumer-disposition',review_key:done.review_key,
  fingerprint:done.fingerprint,recipient_kind:done.recipient.kind,recipient_key:done.recipient.key,
  mission_key:done.mission_ref,goal_key:done.goal_key,goal_revision:done.goal_revision,
  goal_sha256:done.goal_sha256,admission_sha256:done.admission_sha256,
  outcome_receipt_sha256:done.outcome_receipt_sha256,work_key:done.outcome_work_key,
  disposition:'reuse_reported',evidence_sha256:'a'.repeat(64)};
 const sign=(changes={},extra={})=>signAttestation(createAttestationPayload({
  subjectType:'one-body-consumer-disposition',subjectId:done.review_key,
  actor:{id:trust.actor_id,type:trust.actor_type},keyId:trust.key_id,
  claims:{...claims,...changes},issuedAt:new Date().toISOString(),...extra}),privateKey);
 const envelope=sign(),dispositionOpts={...outOpts,consumerTrust:trust,consumerAttestation:envelope};
 const assessed=await observeConsumerDisposition(dispositionOpts);
 assert.equal(assessed.consumer_signature_verified,true);
 assert.equal(assessed.consumer_disposition_status,'reuse_reported');
 assert.equal(assessed.consumer_adoption_evidence_verified,false);
 assert.equal(assessed.live_adoption_verified,false);
 assert.equal(assessed.execution_granted,false);
 assert.deepEqual(await observeConsumerDisposition(dispositionOpts),assessed);
 const checkHeld=async changes=>{
  const result=await observeConsumerDisposition({...dispositionOpts,...changes});
  assert.equal(result.consumer_signature_verified,false);
  assert.equal(result.consumer_disposition_status,'consumer_disposition_held');
  assert.equal(result.live_adoption_verified,false);
 };
 await checkHeld({consumerTrust:undefined});
 await checkHeld({consumerTrust:{...trust,status:'revoked'}});
 await checkHeld({consumerTrust:{...trust,recipient_key:'other'}});
 await checkHeld({consumerTrust:{...trust,actor_id:'other'}});
 await checkHeld({consumerAttestation:sign({fingerprint:'sha256:'+'0'.repeat(64)})});
 await checkHeld({consumerAttestation:sign({goal_revision:done.goal_revision+1})});
 await checkHeld({consumerAttestation:sign({outcome_receipt_sha256:'0'.repeat(64)})});
 await checkHeld({consumerAttestation:sign({disposition:'adoption_verified'})});
 await checkHeld({consumerAttestation:sign({}, {issuedAt:'2000-01-01T00:00:00Z'})});
 await checkHeld({consumerAttestation:sign({}, {subjectId:'other'})});
 await checkHeld({consumerAttestation:{...envelope,signature:'AAAA'}});
 await checkHeld({missionRecord:{...final,outcome:{...outcome,receipt_sha256:'0'.repeat(64)}}});
 const na=await observeConsumerDisposition({...dispositionOpts,consumerAttestation:sign({disposition:'not_applicable_reported'})});
 assert.equal(na.consumer_disposition_status,'not_applicable_reported');
 assert.equal(na.live_adoption_verified,false);
 assert.equal(fs.readFileSync(goalPath,'utf8'),checkpointBytes);
 assert.equal(calls,1);
});


import {createCapabilityRegistry} from './capability-runtime.mjs';
import {executePersistedGoalWork} from './goal-durable-dispatch.mjs';
