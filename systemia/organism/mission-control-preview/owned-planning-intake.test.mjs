import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EvercraftPassport} from '../../passport/passport.mjs';
import {stageOwnedPlanningReview,readOwnedPlanningReview,reconcileOwnedPlanningReview,readOwnedKaidancePlanningHandoff,readOwnedPlanningFeedback,prepareOwnedReviewedContinuation} from './owned-planning-intake.mjs';
const at='2026-12-19T19:01:00Z';
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'one-body-intake-'));fs.chmodSync(root,0o700);
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const [custodyDir,intakeStateDir,passportStateDir]=['custody','intake','passport'].map(n=>{const d=path.join(root,n);fs.mkdirSync(d,{mode:0o700});return d});
 const envelopeFile=path.join(root,'review.json'),adapterActorRef='adapter:one-body';
 const e={schema:'evercraft.one-body.planning-review.v1',authority:'review_only',dispatch_authorized:false,inference_authorized:false,independent_verification:false,source:{initiative_id:'gh:2709',github_ref:'https://github.com/jgaethle10/forge-operator/issues/2709',proposal_key:JSON.stringify(['gh:2709','active','reviewer','review parts inquiry evidence','','','']),proposal_created_at:'2026-12-19T19:00:00Z'},unverified_claims:{contributor:'synthetic',proposed_owner:'reviewer',proposed_status:'active',requested_action:'Review parts inquiry evidence',blocker:'',evidence_candidate:null,claimed_outcome:null},review_requirements:['untrusted'],next_step:'systemia_operator_reconciliation_required'};
 const write=()=>fs.writeFileSync(envelopeFile,JSON.stringify(e),{mode:0o600});write();
 const grant=()=>new EvercraftPassport({stateDir:passportStateDir}).issueGrant({
 grant_id:'grant-one-body-test',idempotency_key:'grant-one-body-test',subject_ref:adapterActorRef,issuer_ref:'evercraft:identity-authority',product:'evercraft-intake',scopes:['intake.write.form'],starts_at:'2026-01-01T00:00:00Z',ends_at:'2027-01-01T00:00:00Z',authority_state:'verified_identity_authority',authority_receipt_ref:'identity:synthetic-test'});
 const opts={custodyDir,intakeStateDir,passportStateDir,envelopeFile,adapterActorRef,at};
 return {root,e,write,grant,opts,stage:(overrides={})=>stageOwnedPlanningReview({...opts,...overrides})};
}
test('no Passport grant means no custody or candidate write',t=>{const f=fixture(t);assert.equal(f.stage().reason,'passport_write_denied');assert.deepEqual(fs.readdirSync(f.opts.custodyDir),[]);assert.deepEqual(fs.readdirSync(f.opts.intakeStateDir),[])});
test('synthetic FindMyPart proposal stages inert metadata after private readback',t=>{
 const f=fixture(t);f.grant();const r=f.stage();assert.equal(r.status,'STAGED_FOR_REVIEW');assert.equal(r.private_custody_readback,true);assert.equal(r.admission_granted,false);assert.equal(r.execution_authorized,false);assert.equal(r.inference_authorized,false);
 const raw=fs.readFileSync(path.join(f.opts.intakeStateDir,'candidates.jsonl'),'utf8');assert.ok(!raw.includes('Review parts inquiry evidence'));const c=JSON.parse(raw.trim());assert.equal(c.source_trust_state,'untrusted_external');assert.equal(c.execution_authority_granted,false);
 const file=path.join(f.opts.custodyDir,r.content_fingerprint.slice(7)+'.json');assert.equal(fs.statSync(file).mode&0o777,0o600);assert.equal(JSON.parse(fs.readFileSync(file,'utf8')).requested_action,'Review parts inquiry evidence');
});
test('exact replay deduplicates and expired grant cannot replay',t=>{const f=fixture(t);f.grant();const a=f.stage(),b=f.stage();assert.equal(b.status,'DUPLICATE_REVIEW_CANDIDATE');assert.equal(b.candidate_id,a.candidate_id);assert.equal(f.stage({at:'2028-01-01T00:00:00Z'}).reason,'passport_write_denied');assert.equal(fs.readFileSync(path.join(f.opts.intakeStateDir,'candidates.jsonl'),'utf8').trim().split('\n').length,1)});
test('same event with changed contributor requires reconciliation',t=>{const f=fixture(t);f.grant();assert.equal(f.stage().status,'STAGED_FOR_REVIEW');f.e.unverified_claims.contributor='changed';f.write();assert.equal(f.stage().status,'HOLD')});
test('corrupt canonical bytes block subsequent intake',t=>{const f=fixture(t);f.grant();const a=f.stage();assert.equal(a.status,'STAGED_FOR_REVIEW');fs.writeFileSync(path.join(f.opts.custodyDir,a.content_fingerprint.slice(7)+'.json'),'tamper');assert.equal(f.stage().reason,'proposal_or_custody_hold')});
test('insecure input or directory and symlinks fail closed',t=>{const f=fixture(t);f.grant();fs.chmodSync(f.opts.envelopeFile,0o644);assert.equal(f.stage().reason,'proposal_or_custody_hold');fs.chmodSync(f.opts.envelopeFile,0o600);const alias=path.join(f.root,'alias.json');fs.symlinkSync(f.opts.envelopeFile,alias);assert.equal(f.stage({envelopeFile:alias}).reason,'proposal_or_custody_hold');fs.chmodSync(f.opts.custodyDir,0o755);assert.equal(f.stage().reason,'owner_private_context_required');assert.deepEqual(fs.readdirSync(f.opts.intakeStateDir),[])});
test('forged authority does not stage a candidate',t=>{const f=fixture(t);f.grant();f.e.dispatch_authorized=true;f.write();assert.equal(f.stage().reason,'proposal_or_custody_hold');assert.deepEqual(fs.readdirSync(f.opts.intakeStateDir),[])});

function reader(f,r,{grant=true}={}){
 const readerActorRef='adapter:systemia-review';
 if(grant)new EvercraftPassport({stateDir:f.opts.passportStateDir}).issueGrant({
 grant_id:'grant-review-reader',idempotency_key:'grant-review-reader',subject_ref:readerActorRef,issuer_ref:'evercraft:identity-authority',product:'evercraft-intake',scopes:['intake.read'],resource_refs:[r.candidate_id],starts_at:'2026-01-01T00:00:00Z',ends_at:'2027-01-01T00:00:00Z',authority_state:'verified_identity_authority',authority_receipt_ref:'identity:synthetic-reader'});
 const opts={custodyDir:f.opts.custodyDir,intakeStateDir:f.opts.intakeStateDir,passportStateDir:f.opts.passportStateDir,readerActorRef,candidateId:r.candidate_id,expectedFingerprint:r.content_fingerprint,at};
 return (overrides={})=>readOwnedPlanningReview({...opts,...overrides});
}
test('write authority is not read authority; no claims returned on hold',t=>{
 const f=fixture(t);f.grant();const r=f.stage();assert.equal(r.status,'STAGED_FOR_REVIEW');
 const read=reader(f,r,{grant:false});const a=read({readerActorRef:f.opts.adapterActorRef});
 assert.equal(a.reason,'passport_read_denied');assert.equal(a.unverified_claims,undefined);
});
test('separate exact-resource reader recovers private synthetic FindMyPart proposal only',t=>{
 const f=fixture(t);f.grant();const r=f.stage(),read=reader(f,r);
 const a=read();assert.equal(a.status,'READY_FOR_CANONICAL_MISSION_RECONCILIATION');
 assert.equal(a.unverified_claims.initiative_id,'gh:2709');assert.equal(a.unverified_claims.requested_action,'Review parts inquiry evidence');
 assert.equal(a.canonical_mission_verified,false);assert.equal(a.admission_granted,false);assert.equal(a.execution_authorized,false);assert.equal(a.inference_authorized,false);
 assert.equal(read({at:'2028-01-01T00:00:00Z'}).reason,'passport_read_denied');
 assert.equal(read({expectedFingerprint:'sha256:'+'f'.repeat(64)}).status,'HOLD');
 assert.equal(read({candidateId:'candidate_00000000-0000-0000-0000-000000000000'}).reason,'passport_read_denied');
});
test('private byte corruption prevents review readback',t=>{
 const f=fixture(t);f.grant();const r=f.stage(),read=reader(f,r);
 fs.writeFileSync(path.join(f.opts.custodyDir,r.content_fingerprint.slice(7)+'.json'),'tamper');
 const a=read();assert.equal(a.reason,'custody_digest_hold');assert.equal(a.unverified_claims,undefined);
});
test('candidate ledger tampering fails receipt integrity',t=>{
 const f=fixture(t);f.grant();const r=f.stage(),read=reader(f,r);
 const file=path.join(f.opts.intakeStateDir,'candidates.jsonl'),c=JSON.parse(fs.readFileSync(file,'utf8'));
 c.claimed_priority='urgent';fs.writeFileSync(file,JSON.stringify(c)+'\n');
 const a=read();assert.equal(a.reason,'candidate_receipt_integrity_hold');assert.equal(a.unverified_claims,undefined);
});

import {createHash} from 'node:crypto';
import {admitMission} from '../../control-plane/control-plane.mjs';
const sha=v=>createHash('sha256').update(v).digest('hex');
function canonicalFixture(t){
 const f=fixture(t);f.grant();const staged=f.stage();assert.equal(staged.status,'STAGED_FOR_REVIEW');reader(f,staged);
 const root=path.join(f.root,'authority');fs.mkdirSync(root,{mode:0o700});
 const inventory=path.join(root,'kaidance-rd-continuity');fs.mkdirSync(inventory,{mode:0o700});
 const now=new Date(at),mission='synthetic-findmypart-review';
 const plan=admitMission({request:{mission_key:mission,objective:'Review synthetic parts evidence',tasks:[{work_key:'review',title:'Read evidence',work_type:'research'}]},now});
 const put=(file,v)=>fs.writeFileSync(file,JSON.stringify(v),{mode:0o600});
 const admission=path.join(root,'admission.json'),goal=path.join(root,'goal.json');
 put(admission,plan);put(goal,plan.goal);
 const roster={schema:'evercraft.systemia.expected-mission-set.v1',source_ref:'fixture:roster',observed_at:at,mission_keys:[mission]};
 const rosterFile=path.join(inventory,'company-expected-missions.json');put(rosterFile,roster);
 const bindings={schema:'evercraft.systemia.company-inventory-bindings.v1',scope:'all_estate_observation',enabled:true,expected_sha256:sha(fs.readFileSync(rosterFile)),records:[{mission_key:mission,admission_relpath:'admission.json',goal_relpath:'goal.json',admission_sha256:sha(fs.readFileSync(admission))}]};
 const bindingFile=path.join(inventory,'company-inventory-bindings.json');put(bindingFile,bindings);
 const m={schema:'evercraft.one-body.owner-mission-review-binding.v1',candidate_id:staged.candidate_id,content_fingerprint:staged.content_fingerprint,github_ref:f.e.source.github_ref,mission_key:mission,goal_key:plan.goal.goal_key,goal_revision:plan.goal.revision,admission_sha256:bindings.records[0].admission_sha256,goal_state_sha256:sha(JSON.stringify(plan.goal)),expires_at:'2026-12-19T20:00:00Z'};
 const mappingFile=path.join(root,'one-body-review-'+staged.content_fingerprint.slice(7)+'.json');put(mappingFile,m);
 const opts={readOptions:{custodyDir:f.opts.custodyDir,intakeStateDir:f.opts.intakeStateDir,passportStateDir:f.opts.passportStateDir,readerActorRef:'adapter:systemia-review',candidateId:staged.candidate_id,expectedFingerprint:staged.content_fingerprint},authorityRoot:root,mappingFile,now};
 return {opts,m,put,goal,plan,roster,rosterFile,bindings,bindingFile,mappingFile};
}
test('owner mapping resolves existing synthetic mission admission and exact checkpoint, never dispatches',async t=>{
 const f=canonicalFixture(t),before=fs.readFileSync(f.goal,'utf8');
 const r=await reconcileOwnedPlanningReview(f.opts);
 assert.equal(r.status,'CANONICAL_CHECKPOINT_RECONCILED_REVIEW_ONLY');assert.equal(r.mission_key,f.m.mission_key);
 assert.equal(r.goal_revision,f.m.goal_revision);assert.equal(r.canonical_checkpoint_matched,true);
 for(const k of ['admission_granted','execution_authorized','inference_authorized','independent_verification','coverage_verified'])assert.equal(r[k],false);
 assert.equal(r.unverified_claims,undefined);assert.equal(fs.readFileSync(f.goal,'utf8'),before);
});
test('missing, expired or mismatched owner mapping is held',async t=>{
 const f=canonicalFixture(t);
 for(const patch of [{candidate_id:'wrong'},{github_ref:'https://github.com/jgaethle10/forge-operator/issues/1'},{expires_at:at}]){
  f.put(f.mappingFile,{...f.m,...patch});assert.equal((await reconcileOwnedPlanningReview(f.opts)).reason,'owner_mapping_hold');
 }
 fs.unlinkSync(f.mappingFile);assert.equal((await reconcileOwnedPlanningReview(f.opts)).status,'HOLD');
});
test('wrong or disabled inventory and stale roster are held',async t=>{
 const f=canonicalFixture(t);f.put(f.bindingFile,{...f.bindings,enabled:false});assert.equal((await reconcileOwnedPlanningReview(f.opts)).reason,'existing_inventory_binding_hold');
 f.put(f.bindingFile,{...f.bindings,expected_sha256:'0'.repeat(64)});assert.equal((await reconcileOwnedPlanningReview(f.opts)).reason,'existing_inventory_binding_hold');
});
test('same revision goal digest drift or incorrect expected revision is held',async t=>{
 const f=canonicalFixture(t);f.put(f.mappingFile,{...f.m,goal_revision:f.m.goal_revision+1});assert.equal((await reconcileOwnedPlanningReview(f.opts)).reason,'canonical_checkpoint_hold');
 f.put(f.mappingFile,f.m);f.put(f.goal,{...f.plan.goal,objective:'changed'});assert.equal((await reconcileOwnedPlanningReview(f.opts)).reason,'canonical_checkpoint_hold');
});

import {planKaidanceNextAction} from '../kaidance-next-action.mjs';
function priorityFixture(t){
 const f=canonicalFixture(t),out=path.join(f.opts.authorityRoot,'kaidance-company-heartbeat');
 fs.mkdirSync(out,{mode:0o700});
 const companyReport={schema:'evercraft.kaidance.company-heartbeat.v1',observed_at:at,heartbeat_seconds:300};
 const companyQueue={schema:'evercraft.kaidance.company-heartbeat.queue.v1',observed_at:at,execution_authorized:false,candidates:[{action:'bind_existing_systemia_capability_or_admit_bounded_new_adapter',work_key:'product:findmypart:adapter-admission',authority:'source_review_required'}]};
 const plan=(sources={})=>planKaidanceNextAction({now:f.opts.now,companyReport,companyQueue,sources});
 const reportFile=path.join(out,'next-action.json'),stateFile=path.join(out,'next-action-state.json');
 const write=p=>{f.put(reportFile,p.report);f.put(stateFile,p.state)};
 const original=plan();write(original);
 const bound={...f.m,kaidance_decision_ref:original.report.decision_ref};f.put(f.mappingFile,bound);
 return {...f,original,bound,plan,write,reportFile,stateFile,read:overrides=>readOwnedKaidancePlanningHandoff({...f.opts,companyOutDir:out,...overrides})};
}
test('existing selected action matches owner-bound review without dispatch or inference',async t=>{
 const f=priorityFixture(t);
 const before=fs.readFileSync(f.reportFile,'utf8'),r=await f.read();
 assert.equal(r.status,'CURRENT_KAIDANCE_DECISION_MATCHED_REVIEW_ONLY');assert.equal(r.decision_ref,f.original.report.decision_ref);
 assert.equal(r.priority_policy,'existing_kaidance_selection_unchanged');assert.equal(r.execution_authorized,false);assert.equal(r.inference_authorized,false);
 assert.equal(r.unverified_claims,undefined);assert.equal(fs.readFileSync(f.reportFile,'utf8'),before);
});
test('urgent existing checkout wins and a lower-priority owner review cannot override it',async t=>{
 const f=priorityFixture(t);
 const checkout={schema:'evercraft.kaidance.offer-checkout-heartbeat.v1',observed_at:at,readiness:'exact_link_candidates_verified',changes_to_stripe_tax_settings:0,sensitive_provider_data_exported:false};
 const actions={schema:'evercraft.payments.kaidance.offer-checkout-actions.v1',observed_at:at,candidate_count:1,actions:[{action:'review'}],proposed_checkout_placements:[{offer_key:'owned-product'}],provider_write_authorized:false,publisher_write_authorized:false};
 // Schema comes from the original selector, not an alternative priority rule.
 actions.schema='evercraft.payments.kaidance-heartbeat-actions.v1';
 const p=f.plan({checkout:{status:'fresh',data:checkout},checkoutActions:{status:'fresh',data:actions}});
 assert.equal(p.report.current_next_action.work_key,'checkout:verified-candidates');
 f.write(p);assert.equal((await f.read()).reason,'different_or_unbound_current_priority');
});
test('unbound review, stale selection, mismatched state and forged action hold',async t=>{
 const f=priorityFixture(t);
 f.put(f.mappingFile,f.m);assert.equal((await f.read()).reason,'different_or_unbound_current_priority');f.put(f.mappingFile,f.bound);
 assert.equal((await f.read({now:new Date(+f.opts.now+120001)})).reason,'current_kaidance_decision_hold');
 f.put(f.stateFile,{...f.original.state,decision_ref:'sha256:'+'0'.repeat(64)});assert.equal((await f.read()).reason,'current_kaidance_decision_hold');
 f.write(f.original);f.put(f.reportFile,{...f.original.report,current_next_action:{...f.original.report.current_next_action,dispatch_authorized:true}});
 assert.equal((await f.read()).reason,'current_kaidance_decision_hold');
});

test('reconciled selected decision satisfies the actual Prompt Forge planning contract without creating a session',async t=>{
 const f=priorityFixture(t),r=await f.read();
 assert.equal(r.status,'CURRENT_KAIDANCE_DECISION_MATCHED_REVIEW_ONLY');
 assert.equal(r.prompt_forge_contract_matched,true);
 assert.equal(r.planning_goal_key,'prompt-forge-'+r.decision_ref.slice(7));
 assert.equal(r.planning_session_created,false);
 assert.equal(r.inference_authorized,false);
 assert.equal(fs.existsSync(path.join(path.dirname(f.reportFile),'prompt-forge')),false);
});

import {runPromptForgeTick} from '../../prompt-forge/durable-planning.mjs';
test('synthetic phone proposal through durable planning, reviewed read-only execution and checkpoint readback',async t=>{
 const f=priorityFixture(t),companyOutDir=path.dirname(f.reportFile);
 const feedback=()=>readOwnedPlanningFeedback({...f.opts,companyOutDir});
 const initial=await feedback();assert.equal(initial.status,'NOT_STARTED');
 const home=path.join(f.opts.authorityRoot,'synthetic-home'),config=path.join(home,'.config','evercraft');
 fs.mkdirSync(config,{recursive:true,mode:0o700});
 const token_file=path.join(config,'token');fs.writeFileSync(token_file,'x'.repeat(40),{mode:0o600});
 const policy={schema:'evercraft.prompt-forge.local-planning-policy.v1',enabled:true,decision_ref:f.original.report.decision_ref,expected_model:'local-test',token_file,expires_at:'2026-12-19T20:00:00Z'};
 f.put(path.join(config,'prompt-forge-local-planning.json'),policy);
 const calls=[],draft={summary:'Synthetic private planning prose',next_questions:['Is the parts evidence current?'],acceptance_criteria:['Read an independently verified receipt']};
 const mock=async(url,opts)=>{
  calls.push(url);assert.equal(opts.headers.authorization,'Bearer '+'x'.repeat(40));
  if(url==='http://127.0.0.1:4322/health')return Response.json({ok:true,service:'raven-inference-gateway',provider:'ollama',model:'local-test',loopback_only:true,local_only_constraint_supported:true,external_side_effects_authorized:false});
  assert.equal(url,'http://127.0.0.1:4322/v1/infer');
  const request=JSON.parse(opts.body);assert.equal(request.constraints.local_only,true);assert.equal(request.constraints.no_external_actions,true);
  return Response.json({status:'completed',provider:'ollama',model:'local-test',base44_used:false,external_side_effects_authorized:false,provider_receipt:'sha256:'+'a'.repeat(64),text:JSON.stringify(draft)});
 };
 const tick=n=>runPromptForgeTick({home,companyOutDir,report:f.original.report,now:f.opts.now,tick:n,fetchImpl:mock});
 const before=fs.readFileSync(f.goal,'utf8');
 assert.equal((await tick(1)).status,'session_created');
 assert.equal((await feedback()).status,'PLANNING_IN_PROGRESS');
 assert.equal((await tick(2)).status,'draft_recorded');
 assert.equal((await tick(2)).status,'tick_already_claimed');
 const midway=await feedback();assert.equal(midway.status,'PLANNING_IN_PROGRESS');assert.equal(midway.turns[0].status,'complete');
 assert.equal((await tick(3)).status,'draft_recorded');
 const done=await feedback();assert.equal(done.status,'PLANNING_DRAFTS_RECORDED_REVIEW_REQUIRED');
 assert.equal(done.turns.length,2);assert.ok(done.turns.every(x=>x.status==='complete'&&x.attempt===1));
 assert.ok(done.planning_revision>midway.planning_revision);
 for(const k of ['independent_verification','mission_completed','execution_authorized','inference_authorized'])assert.equal(done[k],false);
 assert.equal(JSON.stringify(done).includes(draft.summary),false);assert.equal(JSON.stringify(done).includes(token_file),false);
 assert.equal(calls.filter(x=>x.endsWith('/infer')).length,2);
 assert.equal(fs.readFileSync(f.goal,'utf8'),before);

 // Independently installed owner decision and real scoped continuation selection.
 // All inputs, approvals, capacity and specialist effects in this test are synthetic.
 const reviewDecisionFile=path.join(f.opts.authorityRoot,'one-body-continuation-'+done.content_fingerprint.slice(7)+'.json');
 const sourceFile=path.join(f.opts.authorityRoot,'synthetic-specialist-source.json');
 f.put(sourceFile,{schema:'fixture.parts-evidence.v1',part:'SYNTHETIC-PART',available:true});
 let specialistCalls=0;
 const registry=createCapabilityRegistry([{capability_key:'probe',work_types:['research'],authority:'read-only',execute:async({work})=>{
  specialistCalls++;
  const checkpoint=JSON.parse(fs.readFileSync(f.goal,'utf8'));
  const current=checkpoint.tasks.find(x=>x.work_key==='review');
  assert.equal(work.work_key,'review');
  assert.equal(current.status,'executing');
  assert.equal(current.attempt,1);
  assert.equal(current.attempt_key,work.attempt_key);
  assert.ok(checkpoint.revision>f.m.goal_revision);
  const raw=fs.readFileSync(sourceFile);
  assert.equal(JSON.parse(raw).part,'SYNTHETIC-PART');
  return {result:'complete',receipt_ref:'fixture:sha256:'+sha(raw)};
 }}]);
 const prepare=(overrides={})=>prepareOwnedReviewedContinuation({...f.opts,companyOutDir,reviewDecisionFile,registry,...overrides});
 assert.equal((await prepare()).status,'HOLD');
 const canonical=await reconcileOwnedPlanningReview(f.opts);
 const approval={schema:'evercraft.one-body.owner-continuation-review.v1',decision:'prepare_readonly_work',
  candidate_id:done.candidate_id,content_fingerprint:done.content_fingerprint,
  feedback_sha256:'sha256:'+sha(JSON.stringify(done)),owner_mapping_sha256:canonical.owner_mapping_sha256,
  mission_key:canonical.mission_key,goal_key:canonical.goal_key,goal_revision:canonical.goal_revision,
  goal_state_sha256:canonical.goal_state_sha256,admission_sha256:canonical.admission_sha256,
  work_key:'review',capability_key:'probe',expires_at:'2026-12-19T20:00:00Z'};
 f.put(reviewDecisionFile,{...approval,feedback_sha256:'sha256:'+'0'.repeat(64)});
 assert.equal((await prepare()).reason,'owner_review_decision_hold');
 f.put(reviewDecisionFile,{...approval,expires_at:at});
 assert.equal((await prepare()).reason,'owner_review_decision_hold');
 f.put(reviewDecisionFile,{...approval,capability_key:'unbound'});
 assert.equal((await prepare()).reason,'existing_continuation_scope_hold');
 f.put(reviewDecisionFile,approval);
 const prepared=await prepare();
 assert.equal(prepared.status,'READONLY_CONTINUATION_PREPARED_REVIEW_ONLY');
 assert.equal(prepared.bindings.length,1);
 assert.deepEqual(prepared.bindings[0].work,[{work_key:'review',capability_key:'probe'}]);
 assert.equal(prepared.bindings[0].expected_goal_revision,canonical.goal_revision);
 assert.equal(prepared.bindings[0].expected_state_sha256,canonical.goal_state_sha256);
 assert.equal(prepared.execution_authorized,false);assert.equal(prepared.capacity_lease_verified,false);
 assert.equal(specialistCalls,0);assert.equal(fs.readFileSync(f.goal,'utf8'),before);

 const receipt=path.join(companyOutDir,'prompt-forge',done.decision_ref.slice(7),'draft-plan.json');
 const originalDraft=fs.readFileSync(receipt,'utf8');
 const corrupted=JSON.parse(originalDraft);corrupted.draft.summary='altered';f.put(receipt,corrupted);
 assert.equal((await feedback()).status,'HOLD');
 assert.equal((await prepare()).reason,'completed_planning_receipts_required');
 fs.writeFileSync(receipt,originalDraft);
 const restored=await prepare();
 assert.deepEqual(restored,prepared);
 // Capacity is allocated here only by the test harness, never by planning.
 const continuation={authorityRoot:f.opts.authorityRoot,bindings:restored.bindings,registry,now:f.opts.now};
 const deferred=await runAdmittedGoalContinuation({...continuation,maxDispatches:0});
 assert.equal(deferred.attempted,0);
 assert.equal(deferred.rows[0].status,'capacity_deferred');
 assert.equal(specialistCalls,0);
 assert.equal(fs.readFileSync(f.goal,'utf8'),before);
 const outcome=await runAdmittedGoalContinuation({...continuation,maxDispatches:1});
 assert.equal(outcome.attempted,1);
 assert.equal(outcome.completed,1);
 assert.equal(outcome.rows[0].status,'local_readonly_completed');
 assert.equal(outcome.external_effect_verified,false);
 assert.equal(outcome.new_scheduler,false);
 assert.equal(specialistCalls,1);
 const completed=JSON.parse(fs.readFileSync(f.goal,'utf8'));
 assert.ok(completed.revision>f.m.goal_revision);
 assert.equal(completed.tasks[0].status,'complete');
 assert.equal(completed.tasks[0].attempt,1);
 // Independent fixture readback, not a self-reported specialist success flag.
 const expectedReceipt='fixture:sha256:'+sha(fs.readFileSync(sourceFile));
 assert.ok(completed.tasks[0].receipt_refs.includes(expectedReceipt));
 const completedAt=new Date(Math.max(Date.now(),Date.parse(completed.updated_at),+f.opts.now));
 const inventory=await reconcileContinuationInventory({authorityRoot:f.opts.authorityRoot,
  expectedMissionKeys:[f.m.mission_key],records:f.bindings.records,registry,now:completedAt});
 const row=inventory.rows[0];
 assert.equal(row.status,'completed_goal_successor_review_required');
 assert.equal(row.goal_revision,completed.revision);
 assert.equal(row.goal_state_sha256,sha(JSON.stringify(completed)));
 assert.equal(inventory.execution_authorized,false);
 assert.equal(inventory.dispatches,0);
 // Old owner binding cannot replay a completed task or invent its successor.
 const replay=await runAdmittedGoalContinuation({...continuation,now:completedAt,maxDispatches:1});
 assert.equal(replay.attempted,0);
 assert.equal(replay.rows[0].status,'reviewed_checkpoint_changed');
 assert.equal(specialistCalls,1);
 assert.equal((await prepare()).status,'HOLD');
});

import {createCapabilityRegistry} from '../capability-runtime.mjs';

import {runAdmittedGoalContinuation} from '../goal-continuation-cycle.mjs';
import {reconcileContinuationInventory} from '../goal-continuation-inventory.mjs';
