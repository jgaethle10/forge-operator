// Owner-local bridge only. Never expose these arguments to a browser or model.
// Uses existing Passport and Intake Fabric. No admission, inference or dispatch.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {EvercraftPassport} from '../../passport/passport.mjs';
import {EvercraftIntakeFabric} from '../../intake-fabric/intake.mjs';
import {reconcileContinuationInventory,prepareScopedContinuationWork} from '../goal-continuation-inventory.mjs';
import {projectNextAction,makePlanningGoal,readPromptForgeSession} from '../../prompt-forge/durable-planning.mjs';
import {normalizePlanningReview,prepareIntakeCandidate} from './planning-intake-preflight.mjs';
const hash=v=>'sha256:'+createHash('sha256').update(v).digest('hex');
const MAX=128*1024;
const ACTOR=/^adapter:[a-z0-9][a-z0-9-]{1,90}$/;
function privateDir(dir){
 if(typeof dir!=='string'||!path.isAbsolute(dir)||path.resolve(dir)!==dir||fs.realpathSync(dir)!==dir)throw Error('private_dir_required');
 const s=fs.lstatSync(dir);
 if(!s.isDirectory()||s.isSymbolicLink()||typeof process.getuid!=='function'||s.uid!==process.getuid()||(s.mode&0o077))throw Error('private_dir_required');
 return dir;
}
function readPrivate(file){
 const dir=privateDir(path.dirname(file));
 if(path.join(dir,path.basename(file))!==file||fs.realpathSync(file)!==file)throw Error('private_file_required');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const s=fs.fstatSync(fd);
  if(!s.isFile()||s.uid!==process.getuid()||s.nlink!==1||(s.mode&0o077)||s.size>MAX)throw Error('private_file_required');
  const b=Buffer.alloc(MAX+1);let n=0;
  while(n<b.length){const k=fs.readSync(fd,b,n,b.length-n,null);if(!k)break;n+=k}
  if(n>MAX||n!==s.size)throw Error('private_file_changed');
  return b.subarray(0,n);
 }finally{fs.closeSync(fd)}
}
function syncDir(dir){const fd=fs.openSync(dir,fs.constants.O_RDONLY);try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
function storeExact(dir,digest,content){
 const bytes=Buffer.from(content,'utf8');
 if(bytes.length>MAX||hash(bytes)!==digest)throw Error('custody_binding_hold');
 const file=path.join(dir,digest.slice(7)+'.json'),temp=path.join(dir,'.pending-'+randomUUID());
 const fd=fs.openSync(temp,'wx',0o600);
 try{try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  try{fs.linkSync(temp,file)}catch(e){if(e.code!=='EEXIST')throw e}
 }finally{fs.unlinkSync(temp)}
 syncDir(dir);
 if(!readPrivate(file).equals(bytes))throw Error('custody_readback_mismatch');
}
const base={schema:'evercraft.one-body.owned-intake-receipt.v1',admission_granted:false,
 execution_authorized:false,inference_authorized:false,independent_verification:false};
const hold=reason=>({...base,status:'HOLD',reason});
export function stageOwnedPlanningReview({envelopeFile,custodyDir,intakeStateDir,passportStateDir,adapterActorRef,at=new Date().toISOString()}={}){
 let custody,intakeDir,passportDir,receivedAt;
 try{
  custody=privateDir(custodyDir);intakeDir=privateDir(intakeStateDir);passportDir=privateDir(passportStateDir);
  if(new Set([custody,intakeDir,passportDir]).size!==3||!ACTOR.test(adapterActorRef||''))throw Error('adapter_context');
  receivedAt=new Date(at).toISOString();
 }catch{return hold('owner_private_context_required')}
 const auth=()=>new EvercraftPassport({stateDir:passportDir}).authorize({subject_ref:adapterActorRef,product:'evercraft-intake',scope:'intake.write.form',at:receivedAt});
 try{if(auth().decision!=='allow')return hold('passport_write_denied')}catch{return hold('passport_unavailable')}
 let prepared;
 try{
  if(typeof envelopeFile!=='string'||!path.isAbsolute(envelopeFile)||path.resolve(envelopeFile)!==envelopeFile)throw Error('input_path');
  const envelope=JSON.parse(readPrivate(envelopeFile).toString('utf8'));
  const canonical=JSON.stringify(normalizePlanningReview(envelope)),digest=hash(canonical);
  prepared=prepareIntakeCandidate({envelope,adapterActorRef,privateContentRef:'one-body-private:'+digest,receivedAt});
  storeExact(custody,digest,prepared.canonicalContent);
 }catch{return hold('proposal_or_custody_hold')}
 try{
  if(auth().decision!=='allow')return hold('passport_write_denied');
  const result=new EvercraftIntakeFabric({stateDir:intakeDir,passportStateDir:passportDir}).ingest(prepared.candidate);
  const c=result.candidate,p=prepared.candidate;
  if(!['candidate_only','duplicate','deduplicated'].includes(result.state)||!c||
     ['idempotency_key','adapter_actor_ref','source_type','source_ref','external_event_id','content_ref','content_fingerprint','source_trust_state'].some(k=>c[k]!==p[k])||
     c.execution_authority_granted!==false||c.external_side_effects_authorized!==false||c.payload_authority_claims_ignored!==true||
     !/^candidate_[a-f0-9-]{36}$/i.test(c.candidate_id||'')||!/^sha256:[a-f0-9]{64}$/.test(result.receipt?.receipt_hash||''))return hold('intake_receipt_binding_hold');
  return {...base,status:result.state==='candidate_only'?'STAGED_FOR_REVIEW':'DUPLICATE_REVIEW_CANDIDATE',
   candidate_id:c.candidate_id,content_fingerprint:c.content_fingerprint,intake_receipt_hash:result.receipt.receipt_hash,
   private_custody_readback:true,next_action:'authorized_systemia_intake_read_and_canonical_mission_reconciliation'};
 }catch{return hold('existing_intake_rejected')}
}

// Separate read path: write permission does not grant read permission.
// Returns private untrusted claims to a trusted local reviewer, never a browser.
export function readOwnedPlanningReview({candidateId,expectedFingerprint,custodyDir,intakeStateDir,passportStateDir,readerActorRef,at=new Date().toISOString()}={}){
 const base={schema:'evercraft.one-body.owned-review-readback.v1',admission_granted:false,execution_authorized:false,inference_authorized:false,independent_verification:false};
 const deny=reason=>({...base,status:'HOLD',reason});
 let custody,intakeDir,passportDir,observedAt;
 try{
  custody=privateDir(custodyDir);intakeDir=privateDir(intakeStateDir);passportDir=privateDir(passportStateDir);
  if(new Set([custody,intakeDir,passportDir]).size!==3||!ACTOR.test(readerActorRef||'')||
   !/^candidate_[a-f0-9-]{36}$/i.test(candidateId||'')||!/^sha256:[a-f0-9]{64}$/.test(expectedFingerprint||''))throw Error('context');
  observedAt=new Date(at).toISOString();
 }catch{return deny('owner_private_read_context_required')}
 try{
  const passport=new EvercraftPassport({stateDir:passportDir});
  const auth=()=>passport.authorize({subject_ref:readerActorRef,product:'evercraft-intake',scope:'intake.read',resource_ref:candidateId,at:observedAt});
  if(auth().decision!=='allow')return deny('passport_read_denied');
  const intake=new EvercraftIntakeFabric({stateDir:intakeDir,passportStateDir:passportDir});
  const c=intake.getCandidate(candidateId,{actor_ref:readerActorRef,at:observedAt});
  if(!c)return deny('candidate_missing_or_denied');
  if(c.schema!=='evercraft.intake.mission-candidate.v1'||c.candidate_id!==candidateId||
   c.content_fingerprint!==expectedFingerprint||c.content_ref!=='one-body-private:'+expectedFingerprint||
   c.source_ref!=='systemia:one-body:planning-review'||c.source_type!=='form'||c.source_trust_state!=='untrusted_external'||
   c.execution_authority_granted!==false||c.external_side_effects_authorized!==false||c.payload_authority_claims_ignored!==true||
   c.admission_state!=='candidate_only'||c.quarantine_required!==false||c.quarantine_released!==false||
   c.latest_admission_decision!==null||!Array.isArray(c.attachments)||c.attachments.length!==0)
   return deny('candidate_identity_or_state_hold');
  const {receipt_hash,latest_admission_decision,...body}=c;
  if(hash(JSON.stringify(body))!==receipt_hash)return deny('candidate_receipt_integrity_hold');
  const bytes=readPrivate(path.join(custody,expectedFingerprint.slice(7)+'.json'));
  if(hash(bytes)!==expectedFingerprint)return deny('custody_digest_hold');
  const r=JSON.parse(bytes.toString('utf8'));
  // Reconstruct the original envelope using only normalized, retained fields.
  // This does not adopt requirements supplied by the original client.
  const envelope={schema:'evercraft.one-body.planning-review.v1',authority:'review_only',
   dispatch_authorized:false,inference_authorized:false,independent_verification:false,
   source:{initiative_id:r.initiative_id,github_ref:r.github_ref,proposal_key:r.proposal_key,proposal_created_at:r.proposal_created_at},
   unverified_claims:{contributor:r.contributor,proposed_owner:r.proposed_owner,proposed_status:r.proposed_status,requested_action:r.requested_action,blocker:r.blocker,evidence_candidate:r.evidence_candidate,claimed_outcome:r.claimed_outcome},
   review_requirements:[],next_step:'systemia_operator_reconciliation_required'};
  const prepared=prepareIntakeCandidate({envelope,adapterActorRef:c.adapter_actor_ref,privateContentRef:c.content_ref,receivedAt:c.received_at});
  if(!Buffer.from(prepared.canonicalContent,'utf8').equals(bytes)||
    Object.keys(prepared.candidate).some(k=>JSON.stringify(prepared.candidate[k])!==JSON.stringify(c[k])))return deny('proposal_candidate_binding_hold');
  if(auth().decision!=='allow')return deny('passport_read_denied');
  const current=intake.getCandidate(candidateId,{actor_ref:readerActorRef,at:observedAt});
  if(JSON.stringify(current)!==JSON.stringify(c))return deny('candidate_revision_changed');
  return {...base,status:'READY_FOR_CANONICAL_MISSION_RECONCILIATION',candidate_id:candidateId,
   content_fingerprint:expectedFingerprint,candidate_receipt_hash:receipt_hash,
   unverified_claims:r,private_custody_readback:true,canonical_mission_verified:false,
   next_action:'resolve_existing_systemia_mission_and_revision'};
 }catch{return deny('private_review_readback_hold')}
}

// Resolve one proposal against the existing owner-private company inventory.
// The mapping is supplied by a trusted local operator, never by the proposal.
// No admission, planning invocation, goal write, capacity grant or dispatch.
export async function reconcileOwnedPlanningReview({readOptions,authorityRoot,mappingFile,now=new Date()}={}){
 const base={schema:'evercraft.one-body.canonical-review.v1',admission_granted:false,
 execution_authorized:false,inference_authorized:false,independent_verification:false,coverage_verified:false};
 const deny=reason=>({...base,status:'HOLD',reason});
 const instant=new Date(now),clock=+instant;
 if(!Number.isFinite(clock))return deny('clock_hold');
 const review=readOwnedPlanningReview({...readOptions,at:instant.toISOString()});
 if(review.status!=='READY_FOR_CANONICAL_MISSION_RECONCILIATION')return deny('private_review_hold');
 try{
  const root=privateDir(authorityRoot);
  if(root===path.parse(root).root||typeof mappingFile!=='string'||path.dirname(mappingFile)!==root||
    !/^one-body-review-[a-f0-9]{64}\.json$/.test(path.basename(mappingFile))||
    path.basename(mappingFile)!=='one-body-review-'+review.content_fingerprint.slice(7)+'.json')return deny('owner_mapping_path_hold');
  const raw=readPrivate(mappingFile),m=JSON.parse(raw.toString('utf8'));
  const keys=['schema','candidate_id','content_fingerprint','github_ref','mission_key','goal_key','goal_revision','admission_sha256','goal_state_sha256','expires_at'];
  if(m&&Object.hasOwn(m,'kaidance_decision_ref'))keys.push('kaidance_decision_ref');
  if(!m||Object.keys(m).sort().join('|')!==keys.sort().join('|')||
   (Object.hasOwn(m,'kaidance_decision_ref')&&!/^sha256:[a-f0-9]{64}$/.test(m.kaidance_decision_ref||''))||
   m.schema!=='evercraft.one-body.owner-mission-review-binding.v1'||m.candidate_id!==review.candidate_id||
   m.content_fingerprint!==review.content_fingerprint||m.github_ref!==review.unverified_claims.github_ref||
   ![m.mission_key,m.goal_key].every(v=>typeof v==='string'&&v.trim()&&v.length<=240)||
   !Number.isSafeInteger(m.goal_revision)||m.goal_revision<2||
   ![m.admission_sha256,m.goal_state_sha256].every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v))||
   !Number.isFinite(Date.parse(m.expires_at))||Date.parse(m.expires_at)<=clock)return deny('owner_mapping_hold');
  const inventory=privateDir(path.join(root,'kaidance-rd-continuity'));
  const rosterFile=path.join(inventory,'company-expected-missions.json'),bindingsFile=path.join(inventory,'company-inventory-bindings.json');
  const rosterBytes=readPrivate(rosterFile),bindingBytes=readPrivate(bindingsFile);
  const roster=JSON.parse(rosterBytes.toString('utf8')),bindings=JSON.parse(bindingBytes.toString('utf8'));
  const age=clock-Date.parse(roster.observed_at);
  if(roster.schema!=='evercraft.systemia.expected-mission-set.v1'||!Number.isFinite(age)||age<0||age>86400000||
   !Array.isArray(roster.mission_keys)||!roster.mission_keys.includes(m.mission_key)||
   bindings.schema!=='evercraft.systemia.company-inventory-bindings.v1'||bindings.enabled!==true||bindings.scope!=='all_estate_observation'||
   bindings.expected_sha256!==hash(rosterBytes).slice(7)||!Array.isArray(bindings.records)||
   bindings.records.filter(x=>x?.mission_key===m.mission_key).length!==1)return deny('existing_inventory_binding_hold');
  const record=bindings.records.find(x=>x.mission_key===m.mission_key);
  if(record.admission_sha256!==m.admission_sha256)return deny('admission_binding_hold');
  const options={authorityRoot:root,expectedMissionKeys:[m.mission_key],records:[record],registry:null,now:instant};
  const observation=await reconcileContinuationInventory(options);
  const row=observation.rows[0];
  if(observation.execution_authorized!==false||observation.dispatches!==0||row?.expected!==true||
    !['admission_checkpoint_reconciled_registry_unbound','completed_goal_successor_review_required'].includes(row.status)||
    row.goal_key!==m.goal_key||row.goal_revision!==m.goal_revision||row.admission_sha256!==m.admission_sha256||
    row.goal_state_sha256!==m.goal_state_sha256)return deny('canonical_checkpoint_hold');
  // Re-read all source bindings and the checkpoint; no stale snapshot promotion.
  if(!readPrivate(mappingFile).equals(raw)||!readPrivate(rosterFile).equals(rosterBytes)||!readPrivate(bindingsFile).equals(bindingBytes))return deny('owner_binding_changed');
  const current=await reconcileContinuationInventory(options);
  if(JSON.stringify(current)!==JSON.stringify(observation))return deny('canonical_checkpoint_changed');
  const fresh=readOwnedPlanningReview({...readOptions,at:instant.toISOString()});
  if(fresh.status!==review.status||fresh.candidate_receipt_hash!==review.candidate_receipt_hash||fresh.content_fingerprint!==review.content_fingerprint)return deny('private_review_changed');
  return {...base,status:'CANONICAL_CHECKPOINT_RECONCILED_REVIEW_ONLY',
   candidate_id:review.candidate_id,content_fingerprint:review.content_fingerprint,
   mission_key:m.mission_key,goal_key:m.goal_key,goal_revision:m.goal_revision,
   goal_state_sha256:m.goal_state_sha256,admission_sha256:m.admission_sha256,
   owner_mapping_sha256:hash(raw),canonical_checkpoint_matched:true,
   owner_bound_decision_ref:m.kaidance_decision_ref||null,
   next_action:'existing_kaidance_priority_and_systemia_operator_review_required'};
 }catch{return deny('canonical_reconciliation_hold')}
}

// Reuse the EXISTING arbitration output. No new candidate, priority or decision
// is added; a different selected action always wins. Owner-local read only.
export async function readOwnedKaidancePlanningHandoff({companyOutDir,now=new Date(),...reconcileOptions}={}){
 const base={schema:'evercraft.one-body.kaidance-planning-handoff.v1',admission_granted:false,
  inference_authorized:false,execution_authorized:false,independent_verification:false};
 const hold=reason=>({...base,status:'HOLD',reason});
 const clock=+new Date(now);
 if(!Number.isFinite(clock))return hold('clock_hold');
 try{
  const out=privateDir(companyOutDir);
  if(path.basename(out)!=='kaidance-company-heartbeat')return hold('company_output_hold');
  const reportFile=path.join(out,'next-action.json'),stateFile=path.join(out,'next-action-state.json');
  const rb=readPrivate(reportFile),sb=readPrivate(stateFile);
  const report=JSON.parse(rb.toString('utf8')),state=JSON.parse(sb.toString('utf8')),a=report.current_next_action;
  const age=clock-Date.parse(report.observed_at);
  const hashRef=/^sha256:[a-f0-9]{64}$/;
  const key=v=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,200}$/.test(v);
  const evidence=v=>v===null||(typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_./:-]{0,240}$/.test(v));
  if(report.schema!=='evercraft.kaidance.next-action.v1'||!['handoff_candidate','requires_reconciliation'].includes(report.status)||
   !Number.isFinite(age)||age<0||age>120000||report.execution_performed!==false||report.adapter_dispatched!==false||
   ['checkout_mutations','publication_actions','customer_contacts','code_changes'].some(k=>report[k]!==0)||
   !a||a.dispatch_authorized!==false||!['work_key','lane_key','action_key','authority'].every(k=>key(a[k]))||
   !evidence(a.evidence_ref)||!Number.isFinite(a.priority)||a.priority<0||
   report.status!==(a.priority===0?'requires_reconciliation':'handoff_candidate')||
   !Number.isSafeInteger(report.candidate_count)||report.candidate_count<1||
   !Array.isArray(report.candidates)||report.candidates.length!==Math.min(10,report.candidate_count)||
   JSON.stringify(report.candidates[0])!==JSON.stringify(a)||
   report.candidates.some((c,i)=>!c||!Number.isFinite(c.priority)||!key(c.work_key)||c.dispatch_authorized!==false||
    (i>0&&(c.priority<report.candidates[i-1].priority||
      (c.priority===report.candidates[i-1].priority&&c.work_key.localeCompare(report.candidates[i-1].work_key)<0))))||
   !hashRef.test(report.decision_ref||'')||
   hash(JSON.stringify({action:a.work_key,action_key:a.action_key,evidence:a.evidence_ref,authority:a.authority}))!==report.decision_ref||
   state.schema!=='evercraft.kaidance.next-action-state.v1'||state.decision_ref!==report.decision_ref||
   state.observed_at!==report.observed_at)return hold('current_kaidance_decision_hold');
  const review=await reconcileOwnedPlanningReview({...reconcileOptions,now});
  if(review.status!=='CANONICAL_CHECKPOINT_RECONCILED_REVIEW_ONLY')return hold('canonical_review_hold');
  if(review.owner_bound_decision_ref!==report.decision_ref)return hold('different_or_unbound_current_priority');
  // Reuse the actual Prompt Forge projection and goal constructor. This is
  // in-memory compatibility preflight only; never create a session or policy.
  const projected=projectNextAction(report,new Date(clock));
  const draftGoal=makePlanningGoal(projected,new Date(clock));
  if(projected.decision_ref!==report.decision_ref||draftGoal.tasks.length!==2||
     draftGoal.tasks.some(t=>t.attempt!==0||t.status!=='pending'))return hold('prompt_forge_contract_hold');
  // A replaced report or owner binding is not the same reviewed observation.
  const fresh=await reconcileOwnedPlanningReview({...reconcileOptions,now});
  if(JSON.stringify(fresh)!==JSON.stringify(review)||!readPrivate(reportFile).equals(rb)||!readPrivate(stateFile).equals(sb))
   return hold('review_or_decision_changed');
  return {...base,status:'CURRENT_KAIDANCE_DECISION_MATCHED_REVIEW_ONLY',
   candidate_id:review.candidate_id,content_fingerprint:review.content_fingerprint,
   mission_key:review.mission_key,goal_key:review.goal_key,goal_revision:review.goal_revision,
   goal_state_sha256:review.goal_state_sha256,owner_mapping_sha256:review.owner_mapping_sha256,
   decision_ref:report.decision_ref,observed_at:report.observed_at,
   planning_goal_key:draftGoal.goal_key,planning_goal_revision:draftGoal.revision,
   prompt_forge_contract_matched:true,planning_session_created:false,
   priority_policy:'existing_kaidance_selection_unchanged',
   next_action:'existing_prompt_forge_owner_policy_and_resident_readback_required'};
 }catch{return hold('private_kaidance_readback_hold')}
}

// Owner-local result projection. No raw drafts or private credentials leave this
// function. A future authenticated phone transport must independently authorize
// access to the specific candidate and recheck this projection.
export async function readOwnedPlanningFeedback({companyOutDir,now=new Date(),...options}={}){
 const base={schema:'evercraft.one-body.planning-feedback.v1',planning_only:true,
  independent_verification:false,mission_completed:false,execution_authorized:false,inference_authorized:false};
 const hold=reason=>({...base,status:'HOLD',reason});
 try{
  const args={...options,companyOutDir,now};
  const handoff=await readOwnedKaidancePlanningHandoff(args);
  if(handoff.status!=='CURRENT_KAIDANCE_DECISION_MATCHED_REVIEW_ONLY'||handoff.prompt_forge_contract_matched!==true)
   return hold('current_review_or_priority_hold');
  const root=path.join(companyOutDir,'prompt-forge'),dir=path.join(root,handoff.decision_ref.slice(7));
  // Absence is not a failed plan. A corrupt or incomplete existing directory is a hold.
  try{fs.lstatSync(dir)}catch(e){if(e.code==='ENOENT')return {...base,status:'NOT_STARTED',decision_ref:handoff.decision_ref};throw e}
  const ref={companyOutDir,decisionRef:handoff.decision_ref};
  const first=readPromptForgeSession(ref);
  if(first.planning_only!==true||first.independent_verification!==false||first.execution_authorized!==false||
   first.decision_ref!==handoff.decision_ref||first.transport_authentication_required!==true||
   first.turns.length!==2||first.turns.map(x=>x.turn).join('|')!=='draft-plan|critique-plan')
   return hold('planning_session_binding_hold');
  const fresh=await readOwnedKaidancePlanningHandoff(args),second=readPromptForgeSession(ref);
  if(JSON.stringify(fresh)!==JSON.stringify(handoff)||JSON.stringify(first)!==JSON.stringify(second))
   return hold('planning_feedback_changed');
  const turns=first.turns.map(t=>({turn:t.turn,status:t.status,attempt:t.attempt,
   reconciliation_required:t.reconciliation_required,receipt_ref:t.receipt_ref}));
  const done=first.session_status==='complete'&&turns.every(t=>t.status==='complete'&&t.attempt===1&&
   typeof t.receipt_ref==='string'&&/^prompt-forge:sha256:[a-f0-9]{64}$/.test(t.receipt_ref));
  if(first.session_status==='complete'&&!done)return hold('planning_completion_hold');
  return {...base,status:done?'PLANNING_DRAFTS_RECORDED_REVIEW_REQUIRED':
   turns.some(t=>t.reconciliation_required||t.status==='blocked')?'PLANNING_RECONCILIATION_REQUIRED':'PLANNING_IN_PROGRESS',
   candidate_id:handoff.candidate_id,decision_ref:handoff.decision_ref,content_fingerprint:handoff.content_fingerprint,
   goal_revision:handoff.goal_revision,goal_state_sha256:handoff.goal_state_sha256,
   planning_revision:first.revision,turns,transport_authentication_required:true,
   next_action:'independent_systemia_review_required'};
 }catch{return hold('private_planning_feedback_hold')}
}

// Prepare only an already-admitted, read-only work binding after a trusted
// local operator independently reviews the planning receipts. Neither a model
// draft nor this function grants a capacity lease or executes the binding.
export async function prepareOwnedReviewedContinuation({reviewDecisionFile,registry,authorityRoot,companyOutDir,now=new Date(),...options}={}){
 const base={schema:'evercraft.one-body.reviewed-continuation.v1',execution_authorized:false,
  capacity_lease_verified:false,independent_outcome_verified:false,mission_completed:false};
 const hold=reason=>({...base,status:'HOLD',reason,bindings:[]});
 const clock=+new Date(now);
 if(!Number.isFinite(clock))return hold('clock_hold');
 try{
  const args={...options,authorityRoot,companyOutDir,now};
  const feedback=await readOwnedPlanningFeedback(args);
  if(feedback.status!=='PLANNING_DRAFTS_RECORDED_REVIEW_REQUIRED')return hold('completed_planning_receipts_required');
  const canonical=await reconcileOwnedPlanningReview({...options,authorityRoot,now});
  if(canonical.status!=='CANONICAL_CHECKPOINT_RECONCILED_REVIEW_ONLY'||
   canonical.candidate_id!==feedback.candidate_id||canonical.goal_revision!==feedback.goal_revision||
   canonical.goal_state_sha256!==feedback.goal_state_sha256||canonical.owner_bound_decision_ref!==feedback.decision_ref)
   return hold('canonical_review_hold');
  const root=privateDir(authorityRoot);
  if(typeof reviewDecisionFile!=='string'||reviewDecisionFile!==path.join(root,'one-body-continuation-'+feedback.content_fingerprint.slice(7)+'.json'))
   return hold('owner_review_decision_path_hold');
  const raw=readPrivate(reviewDecisionFile),v=JSON.parse(raw.toString('utf8'));
  const exact=['schema','decision','candidate_id','content_fingerprint','feedback_sha256','owner_mapping_sha256','mission_key','goal_key','goal_revision','goal_state_sha256','admission_sha256','work_key','capability_key','expires_at'];
  if(!v||Object.keys(v).sort().join('|')!==exact.sort().join('|')||
   v.schema!=='evercraft.one-body.owner-continuation-review.v1'||v.decision!=='prepare_readonly_work'||
   v.candidate_id!==feedback.candidate_id||v.content_fingerprint!==feedback.content_fingerprint||
   v.feedback_sha256!==hash(JSON.stringify(feedback))||v.owner_mapping_sha256!==canonical.owner_mapping_sha256||
   ['mission_key','goal_key','goal_revision','goal_state_sha256','admission_sha256'].some(k=>v[k]!==canonical[k])||
   ![v.work_key,v.capability_key].every(x=>typeof x==='string'&&x.trim()&&x.length<=240)||
   !Number.isFinite(Date.parse(v.expires_at))||Date.parse(v.expires_at)<=clock)
   return hold('owner_review_decision_hold');
  const inventory=privateDir(path.join(root,'kaidance-rd-continuity'));
  const bindingFile=path.join(inventory,'company-inventory-bindings.json');
  const rosterFile=path.join(inventory,'company-expected-missions.json');
  const bindingBytes=readPrivate(bindingFile),rosterBytes=readPrivate(rosterFile);
  const b=JSON.parse(bindingBytes.toString('utf8')),roster=JSON.parse(rosterBytes.toString('utf8'));
  if(b.schema!=='evercraft.systemia.company-inventory-bindings.v1'||b.enabled!==true||b.scope!=='all_estate_observation'||
   b.expected_sha256!==hash(rosterBytes).slice(7)||roster.schema!=='evercraft.systemia.expected-mission-set.v1'||
   !Array.isArray(roster.mission_keys)||!roster.mission_keys.includes(v.mission_key)||
   !Array.isArray(b.records)||b.records.filter(x=>x?.mission_key===v.mission_key).length!==1)
   return hold('existing_inventory_binding_hold');
  const record=b.records.find(x=>x.mission_key===v.mission_key);
  const prepared=await prepareScopedContinuationWork({authorityRoot:root,expectedMissionKeys:[v.mission_key],
   records:[record],permits:[{mission_key:v.mission_key,goal_key:v.goal_key,admission_sha256:v.admission_sha256,
   work:[{work_key:v.work_key,capability_key:v.capability_key}]}],registry,now});
  const binding=prepared.bindings[0];
  if(prepared.execution_authorized!==false||prepared.capacity_lease_verified!==false||prepared.bindings.length!==1||
   binding.expected_goal_revision!==v.goal_revision||binding.expected_state_sha256!==v.goal_state_sha256||
   binding.work.length!==1||binding.work[0].work_key!==v.work_key||binding.work[0].capability_key!==v.capability_key)
   return hold('existing_continuation_scope_hold');
  const fresh=await readOwnedPlanningFeedback(args),freshCanonical=await reconcileOwnedPlanningReview({...options,authorityRoot,now});
  if(JSON.stringify(fresh)!==JSON.stringify(feedback)||JSON.stringify(freshCanonical)!==JSON.stringify(canonical)||
   !readPrivate(reviewDecisionFile).equals(raw)||!readPrivate(bindingFile).equals(bindingBytes)||!readPrivate(rosterFile).equals(rosterBytes))
   return hold('review_or_checkpoint_changed');
  return {...base,status:'READONLY_CONTINUATION_PREPARED_REVIEW_ONLY',candidate_id:v.candidate_id,
   decision_ref:feedback.decision_ref,owner_review_decision_sha256:hash(raw),
   feedback_sha256:v.feedback_sha256,bindings:prepared.bindings,
   next_action:'existing_systemia_capacity_and_authorized_continuation_required'};
 }catch{return hold('private_continuation_review_hold')}
}
