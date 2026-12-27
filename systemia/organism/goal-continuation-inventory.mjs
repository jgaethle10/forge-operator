// Owner-private census crosswalk for the existing Systemia continuation bridge.
// Explicit local records only. This is an observer, not a mission store or grant.
import {open,lstat,realpath,rename,unlink,link} from 'node:fs/promises';
import {constants} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import path from 'node:path';
import {EvercraftContextReceiptBridge} from '../context-fabric/receipt-bridge.mjs';
import {admitMission,assertControlPlane} from '../control-plane/control-plane.mjs';
import {preserveOriginalAdmission} from '../control-plane/admission-custody.mjs';
import {createGoalStateFile} from './goal-store.mjs';
import {selectCapabilityAdapter,createCapabilityRegistry} from './capability-runtime.mjs';
import {runAdmittedGoalContinuation} from './goal-continuation-cycle.mjs';
import {refreshGoal,goalSnapshot,FORCED_HUMAN_GATE_WORK_TYPES,FORCED_HUMAN_GATE_IMPACTS} from './goal-runtime.mjs';
const id=x=>typeof x==='string'&&x.length>0&&x.length<=240;
const digest=x=>createHash('sha256').update(x).digest('hex');
const hash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const unique=a=>Array.isArray(a)&&new Set(a).size===a.length;
const exactKeys=(a,b)=>unique(a)&&unique(b)&&a.length===b.length&&a.every(x=>b.includes(x));
async function readPrivate(root,relative){
 if(typeof relative!=='string'||relative.length>240||!relative.split('/').every(p=>/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,100}$/.test(p))||!relative.endsWith('.json'))throw Error('invalid source');
 const file=path.join(root,relative);
 if(await realpath(file)!==file)throw Error('noncanonical source');
 let p=root;
 for(const part of relative.split('/')){
  p=path.join(p,part);
  const s=await lstat(p);
  if(s.uid!==process.getuid()||(s.mode&0o077)||s.isSymbolicLink()||
     (p===file?(!s.isFile()||s.nlink!==1):!s.isDirectory()))throw Error('nonprivate source');
 }
 const fd=await open(file,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const s=await fd.stat();
  if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.nlink!==1||s.size<1||s.size>2_000_000)throw Error('unsafe source');
  const bytes=Buffer.alloc(s.size+1);
  let n=0;
  while(n<bytes.length){const x=await fd.read(bytes,n,bytes.length-n,n);if(!x.bytesRead)break;n+=x.bytesRead;}
  if(n!==s.size)throw Error('source changed');
  const raw=bytes.subarray(0,n);
  return {value:JSON.parse(raw.toString('utf8')),sha256:digest(raw)};
 }finally{await fd.close();}
}
function checkPlan(plan,state,mission,clock){
 const receipt=plan?.receipt,original=plan?.goal;
 if(plan?.schema!=='evercraft.systemia.control-plane-plan.v1'||
    receipt?.schema!=='evercraft.systemia.mission-admission-receipt.v1'||
    receipt.mission_key!==mission||receipt.authority!=='systemia-organism'||
    receipt.admitted!==true||receipt.execution_authority_granted!==false||
    receipt.direct_specialist_dispatch_granted!==false||!Array.isArray(receipt.hard_holds)||receipt.hard_holds.length||
    !Number.isFinite(Date.parse(receipt.admitted_at))||Date.parse(receipt.admitted_at)>clock||
    original?.schema!=='evercraft.goal.state.v1'||state?.schema!=='evercraft.goal.state.v1'||
    original.mission_key!==mission||state.mission_key!==mission||
    !id(original.goal_key)||state.goal_key!==original.goal_key||
    ['objective','success_condition','created_at'].some(k=>original[k]!==state[k])||
    !Number.isSafeInteger(original.revision)||!Number.isSafeInteger(state.revision)||original.revision<2||state.revision<original.revision||
    !Array.isArray(original.tasks)||!Array.isArray(state.tasks)||!Array.isArray(plan.dispatch)||
    original.tasks.length<1||original.tasks.length>2000||
    receipt.task_count!==original.tasks.length||receipt.dispatch_count!==plan.dispatch.length||
    !exactKeys(original.tasks.map(t=>t.work_key),state.tasks.map(t=>t.work_key))||
    !exactKeys(original.tasks.map(t=>t.work_key),plan.dispatch.map(t=>t.work_key))||
    !Number.isFinite(Date.parse(state.updated_at))||Date.parse(state.updated_at)>clock)
  throw Error('admission or identity mismatch');
 const {receipt_hash,...body}=receipt;
 if(receipt_hash!==digest(JSON.stringify(body)).slice(0,12))throw Error('admission receipt hash mismatch');
 for(const a of original.tasks){
  const b=state.tasks.find(t=>t.work_key===a.work_key);
  if(!id(a.work_key)||!id(a.dedupe_key)||a.mission_key!==mission||b.mission_key!==mission||
     a.goal_key!==state.goal_key||b.goal_key!==state.goal_key||
     !Array.isArray(a.dependency_keys)||!Array.isArray(b.dependency_keys)||
     !exactKeys(a.dependency_keys,b.dependency_keys)||
     !a.dependency_keys.every(d=>original.tasks.some(t=>t.work_key===d))||
     !['pending','complete','skipped','executing','blocked'].includes(b.status)||
     !Number.isSafeInteger(b.attempt)||b.attempt<0||
     !exactKeys(a.assigned_agents,b.assigned_agents)||
     ['title','work_type','impact','provider_key','dedupe_key','human_gate_required','capability_key'].some(k=>a[k]!==b[k]))
   throw Error('admitted plan drift');
 }
}
// A completed goal becomes a stable review candidate for the next admission,
// never an automatically authorized replacement goal. Bind the actual attempt
// and evidence identities, not just a terminal status or rising revision.
const completionRefs=v=>Array.isArray(v)?[...new Set(v.filter(id))].sort():[];
const receiptedTask=t=>t.status==='complete'&&t.last_result==='complete'&&
 Number.isSafeInteger(t.attempt)&&t.attempt>0&&id(t.dedupe_key)&&
 t.attempt_key===t.dedupe_key+':attempt:'+t.attempt&&!t.recovery_hold&&
 (completionRefs(t.receipt_refs).length>0||completionRefs(t.evidence_refs).length>0);
export function buildEstateSuccessorReview({state,admissionSha256}={}){
 if(state?.schema!=='evercraft.goal.state.v1'||!id(state.mission_key)||!id(state.goal_key)||
    !hash(admissionSha256)||!Number.isSafeInteger(state.revision)||state.revision<2||
    !Array.isArray(state.tasks)||!state.tasks.length||state.tasks.length>2000||
    !state.tasks.every(t=>t&&id(t.work_key))||!unique(state.tasks.map(t=>t.work_key)))
  throw Error('invalid successor review source');
 if(!state.tasks.every(receiptedTask))return null;
 const attempts=state.tasks.map(t=>({work_key:t.work_key,attempt_key:t.attempt_key,
  receipt_refs:completionRefs(t.receipt_refs),evidence_refs:completionRefs(t.evidence_refs)}))
  .sort((a,b)=>a.work_key<b.work_key?-1:a.work_key>b.work_key?1:0);
 const completion_evidence_sha256=digest(JSON.stringify(attempts));
 const review_key='successor:'+digest(JSON.stringify([state.mission_key,state.goal_key,admissionSha256,completion_evidence_sha256]));
 return {schema:'evercraft.systemia.goal-successor-review.v1',review_key,
  predecessor_goal_key:state.goal_key,predecessor_goal_revision:state.revision,
  admission_sha256:admissionSha256,completion_evidence_sha256,
  receipted_task_count:attempts.length,independent_qa_verified:false,
  successor_admitted:false,execution_authorized:false};
}

export async function reconcileContinuationInventory({authorityRoot,expectedMissionKeys,records,registry=null,now=new Date()}={}){
 const clock=+new Date(now);
 if(typeof process.getuid!=='function'||!Number.isFinite(clock)||typeof authorityRoot!=='string'||
    !path.isAbsolute(authorityRoot)||path.resolve(authorityRoot)!==authorityRoot||authorityRoot===path.parse(authorityRoot).root||
    !unique(expectedMissionKeys)||expectedMissionKeys.length>2000||!expectedMissionKeys.every(id)||
    !Array.isArray(records)||records.length>2000||!records.every(r=>r&&id(r.mission_key))||
    !unique(records.map(r=>r.mission_key)))throw Error('invalid owner census');
 const root=await lstat(authorityRoot);
 if(!root.isDirectory()||root.isSymbolicLink()||root.uid!==process.getuid()||(root.mode&0o077)||
    await realpath(authorityRoot)!==authorityRoot)throw Error('private authority root required');
 const seenPaths=new Set();
 for(const row of records){
  if(row.admission_relpath===undefined&&row.goal_relpath===undefined)continue;
  for(const p of [row.admission_relpath,row.goal_relpath]){
   if(!id(p)||seenPaths.has(p))throw Error('missing or duplicate source binding');
   seenPaths.add(p);
  }
 }
 const rows=[];
 const expected=new Set(expectedMissionKeys);
 const all=[...new Set([...expectedMissionKeys,...records.map(r=>r.mission_key)])].sort();
 for(const mission of all){
  const row=records.find(r=>r.mission_key===mission);
  const info={mission_key:mission,expected:expected.has(mission),candidate_work:[]};
  if(!row){rows.push({...info,status:'missing_inventory_binding'});continue;}
  if(row.admission_relpath===undefined&&row.goal_relpath===undefined){
   rows.push({...info,status:'discovered_admission_unverified'});continue;
  }
  try{
   const [a,g]=await Promise.all([readPrivate(authorityRoot,row.admission_relpath),readPrivate(authorityRoot,row.goal_relpath)]);
   if(!hash(row.admission_sha256)||a.sha256!==row.admission_sha256)throw Error('admission digest mismatch');
   checkPlan(a.value,g.value,mission,clock);
   // Optional exact consumer binding, checked against the same private byte
   // snapshots as the original admission and durable checkpoint. Historical
   // records without this binding keep their existing observation semantics.
   if(row.consumer_binding!==undefined){
    const b=row.consumer_binding;
    if(!b||typeof b!=='object'||Array.isArray(b)||
       !/^candidate_[a-f0-9-]{36}$/.test(b.candidate_id||'')||
       !/^impact-[a-f0-9]{32}$/.test(b.review_key||'')||
       !/^sha256:[a-f0-9]{64}$/.test(b.fingerprint||'')||
       !/^sha256:[a-f0-9]{64}$/.test(b.packet_receipt_hash||'')||
       !/^sha256:[a-f0-9]{64}$/.test(b.decision_receipt_hash||''))
     throw Error('invalid consumer binding');
    const refs=['systemia:intake:'+b.candidate_id,
     'systemia:intake-packet:'+b.packet_receipt_hash,
     'systemia:intake-decision:'+b.decision_receipt_hash,
     'systemia:one-body-review:'+b.fingerprint,
     'systemia:one-body-review-key:'+b.review_key];
    const original=a.value.goal,current=g.value;
    if(!Array.isArray(original.context_refs)||!Array.isArray(current.context_refs)||
       !refs.every(ref=>original.context_refs.includes(ref)&&current.context_refs.includes(ref))||
       !a.value.dispatch.every(d=>d.intake_candidate_ref===b.candidate_id))
     throw Error('consumer admission binding mismatch');
    info.consumer_binding_reconciled=true;
    // Only an exact current-checkpoint, first-attempt read-only completion
    // can pass this narrow observation. No provider or consumer adoption claim.
    if(row.consumer_outcome!==undefined){
     info.consumer_outcome_status='outcome_receipt_held';
     try{
      const o=row.consumer_outcome;
      if(!o||!id(o.work_key)||!hash(o.receipt_sha256)||
         !id(o.receipt_relpath)||seenPaths.has(o.receipt_relpath))
       throw Error('invalid outcome locator');
      const read=await readPrivate(authorityRoot,o.receipt_relpath);
      const receipt=read.value,task=current.tasks.find(t=>t.work_key===o.work_key);
      if(read.sha256!==o.receipt_sha256||
         receipt?.schema!=='evercraft.goal.durable-dispatch-receipt.v1'||
         receipt.mission_key!==mission||receipt.goal_key!==current.goal_key||
         receipt.work_key!==o.work_key||!task||task.status!=='complete'||
         task.last_result!=='complete'||task.recovery_hold||
         task.human_gate_required!==false||task.human_gate_unresolved!==false||
         task.attempt!==1||receipt.attempt!==task.attempt||
         typeof task.attempt_key!=='string'||!task.attempt_key||
         receipt.attempt_key!==task.attempt_key||
         receipt.executed!==true||receipt.ok!==true||
         receipt.execution_checkpoint_persisted!==true||
         receipt.result!=='local_readonly_completed'||receipt.source_adapter_authority!=='read-only'||
         !id(receipt.adapter_capability_key)||
         receipt.external_effect_verified!==false||receipt.provider_outcome_independently_refetched!==false||
         receipt.replay_authorized!==false||receipt.side_effect_authority_from_this_receipt!==false||
         !Number.isSafeInteger(receipt.start_storage_revision)||
         receipt.start_storage_revision<=original.revision||
         receipt.end_storage_revision!==current.revision||
         receipt.start_storage_revision>=receipt.end_storage_revision||
         receipt.outcome_recorded_at!==task.updated_at||
         !Number.isFinite(Date.parse(receipt.outcome_recorded_at))||
         Date.parse(receipt.outcome_recorded_at)>clock||
         ![task.receipt_refs,task.evidence_refs].some(v=>Array.isArray(v)&&v.some(id))||
         JSON.stringify(receipt.state)!==JSON.stringify(goalSnapshot(current)))
       throw Error('outcome receipt binding mismatch');
      info.consumer_outcome_status='readonly_outcome_checkpoint_reconciled';
      info.consumer_outcome_receipt_sha256=read.sha256;
      info.consumer_outcome_work_key=o.work_key;
      info.consumer_outcome_recorded_at=receipt.outcome_recorded_at;
     }catch{/* retain independently reconciled mission and explicit outcome hold */}
    }
   }
   const s=g.value;
   const ready=refreshGoal(s,new Date(clock)).next_work_keys;
   // Report only candidate next actions. Even a digest-matched plan grants
   // no execution authority, and this function cannot call adapter.execute.
   for(const key of registry===null?[]:ready){
    const t=s.tasks.find(x=>x.work_key===key),route=a.value.dispatch.find(x=>x.work_key===key);
    if(t.status!=='pending'||t.attempt!==0||t.recovery_hold||t.human_gate_required!==false||
       t.human_gate_unresolved!==false||s.tasks.some(x=>x.status==='executing'||x.recovery_hold)||
       FORCED_HUMAN_GATE_WORK_TYPES.includes(t.work_type)||FORCED_HUMAN_GATE_IMPACTS.includes(t.impact)||
       route.schema!=='evercraft.systemia.dispatch-decision.v2'||route.mission_authority!=='systemia-organism'||
       route.hold!==null||route.human_gate_required!==false||route.execution_gate_required!==false||
       route.relationship_preflight_required!==false||route.metered!==false||
       route.execution_authority_granted!==false||
       !t.dependency_keys.every(d=>s.tasks.some(x=>x.work_key===d&&x.status==='complete'&&
         x.last_result==='complete'&&x.attempt>0&&[x.receipt_refs,x.evidence_refs].some(v=>Array.isArray(v)&&v.some(id)))))continue;
    const adapter=selectCapabilityAdapter(registry,t);
    if(adapter?.authority!=='read-only'||adapter.human_gate_required||!adapter.work_types.includes(t.work_type)||
       (t.provider_key&&t.provider_key!==adapter.provider_key))continue;
    info.candidate_work.push({work_key:key,capability_key:adapter.capability_key});
   }
   const successorReview=buildEstateSuccessorReview({state:s,admissionSha256:a.sha256});
   rows.push({...info,status:info.candidate_work.length?'candidate_review_required':
    successorReview?'completed_goal_successor_review_required':
    s.tasks.every(t=>t.status==='complete')?'completion_evidence_held':
    registry===null?'admission_checkpoint_reconciled_registry_unbound':'no_eligible_readonly_candidate',
    goal_key:s.goal_key,goal_revision:s.revision,admission_sha256:a.sha256,goal_sha256:g.sha256,
    goal_state_sha256:digest(JSON.stringify(s)),
    receipted_complete_count:s.tasks.filter(receiptedTask).length,
    ...(successorReview?{successor_review:successorReview}:{})});
  }catch{rows.push({...info,status:'source_or_admission_held'});}
 }
 return {schema:'evercraft.systemia.continuation-inventory-observation.v1',observed_at:new Date(clock).toISOString(),
  expected_count:expected.size,observed_count:rows.length,rows,
  expected_set_fully_reconciled:expected.size>0&&rows.filter(r=>r.expected).every(r=>r.goal_revision!==undefined),
  registry_bound:registry!==null,coverage_verified:false,admission_authority:false,execution_authorized:false,dispatches:0};
}

// Derive actionable integration review from the existing private observation.
// This is deliberately not a queue, admission grant, worker or new clock.
// Stable mission/action pairs allow downstream intake to deduplicate.
export function planEstateIntegration(observation){
 const rows=observation?.rows;
 if(observation?.schema!=='evercraft.systemia.continuation-inventory-observation.v1'||
    !Array.isArray(rows)||rows.length>4000||
    !rows.every(r=>r&&typeof r.mission_key==='string'&&r.mission_key.length>0&&r.mission_key.length<=240&&typeof r.expected==='boolean')||
    new Set(rows.map(r=>r.mission_key)).size!==rows.length)throw Error('invalid integration observation');
 const next={
  missing_inventory_binding:'recover_owner_binding',
  discovered_admission_unverified:'reconcile_original_admission',
  source_or_admission_held:'repair_source_or_admission_binding',
  admission_checkpoint_reconciled_registry_unbound:'review_registry_and_capacity_binding',
  candidate_review_required:'review_scoped_continuation_candidate',
  completed_goal_successor_review_required:'review_successor_admission',
  completion_evidence_held:'reconcile_missing_completion_evidence',
  no_eligible_readonly_candidate:'review_blocker_or_authorized_next_action'
 };
 const items=rows.map(r=>{
  const action=!r.expected?'reconcile_roster_membership':
   Object.hasOwn(next,r.status)?next[r.status]:'review_unknown_observation';
  return {mission_key:r.mission_key,expected:r.expected,observed_status:typeof r.status==='string'&&Object.hasOwn(next,r.status)?r.status:'unknown',
   action,review_owner:'systemia',review_required:true,execution_authorized:false};
 }).sort((a,b)=>a.mission_key<b.mission_key?-1:a.mission_key>b.mission_key?1:0);
 const counts={expected:rows.filter(r=>r.expected).length,observed:rows.length,
  outside_roster:rows.filter(r=>!r.expected).length,
  missing_binding:rows.filter(r=>r.status==='missing_inventory_binding').length,
  admission_unverified:rows.filter(r=>r.status==='discovered_admission_unverified').length,
  source_held:rows.filter(r=>r.status==='source_or_admission_held').length,
  checkpoint_reconciled:rows.filter(r=>typeof r.goal_revision==='number'&&Number.isSafeInteger(r.goal_revision)&&
   ['admission_checkpoint_reconciled_registry_unbound','candidate_review_required','completed_goal_successor_review_required','completion_evidence_held','no_eligible_readonly_candidate'].includes(r.status)).length};
 return {schema:'evercraft.systemia.estate-integration-review.v1',counts,items,
  denominator_verified:false,execution_authorized:false,dispatches:0};
}

// Rotate a bounded window over stable mission keys, so a fixed leading batch
// cannot starve later missing connections. This is not durable repair state.
export function selectObservationRecoveryBatch(candidates,tick){
 if(!Array.isArray(candidates)||!Number.isSafeInteger(tick)||tick<0||
    candidates.length>2000||!candidates.every(r=>r&&id(r.mission_key))||
    !unique(candidates.map(r=>r.mission_key)))throw Error('invalid recovery batch');
 const ordered=[...candidates].sort((a,b)=>a.mission_key<b.mission_key?-1:a.mission_key>b.mission_key?1:0);
 const pages=Math.max(1,Math.ceil(ordered.length/8)),page=tick%pages;
 return {candidates:ordered.slice(page*8,page*8+8),eligible_count:ordered.length,page,pages};
}

// Legacy Collider's verify-to-next-scout feedback, scoped to actual local
// observation evidence. A checkpoint count is not independent artifact QA.
export function compareEstateMotion(previous,current,tick){
 const valid=o=>o?.schema==='evercraft.systemia.continuation-inventory-observation.v1'&&
  Array.isArray(o.rows)&&o.rows.length<=4000&&o.rows.every(r=>r&&id(r.mission_key))&&unique(o.rows.map(r=>r.mission_key));
 if(!valid(current)||!Number.isSafeInteger(tick)||tick<0)throw Error('invalid current observation');
 const result={schema:'evercraft.systemia.estate-motion-feedback.v1',status:'baseline_required',
  previous_tick:null,changes:[],checkpoint_motion_count:0,reported_completion_increases:0,
  independently_verified_work:0,execution_authorized:false};
 if(!valid(previous)||previous.company_tick!==tick-1)return result;
 result.status='consecutive_observations_compared';result.previous_tick=previous.company_tick;
 const before=new Map(previous.rows.map(r=>[r.mission_key,r]));
 const after=new Map(current.rows.map(r=>[r.mission_key,r]));
 const matched=r=>hash(r?.admission_sha256)&&hash(r?.goal_state_sha256)&&id(r?.goal_key)&&
  Number.isSafeInteger(r?.goal_revision)&&r.goal_revision>=2;
 for(const key of [...new Set([...before.keys(),...after.keys()])].sort()){
  const a=before.get(key),b=after.get(key);
  let change=null;
  if(!a)change='newly_observed';
  else if(!b)change='absent_from_current_observation';
  else if(matched(a)&&!matched(b))change='checkpoint_not_reconciled_current_tick';
  else if(!matched(a)&&matched(b))change='checkpoint_newly_reconciled';
  else if(matched(a)&&matched(b)){
   if(a.admission_sha256!==b.admission_sha256||a.goal_key!==b.goal_key)change='lineage_changed_review';
   else if(b.goal_revision<a.goal_revision)change='checkpoint_revision_regressed';
   else if(a.goal_revision===b.goal_revision&&a.goal_state_sha256!==b.goal_state_sha256)change='same_revision_digest_changed';
   else if(b.goal_revision>a.goal_revision){
    change='checkpoint_revision_advanced';result.checkpoint_motion_count++;
    if(Number.isSafeInteger(a.receipted_complete_count)&&Number.isSafeInteger(b.receipted_complete_count)&&
       a.receipted_complete_count>=0&&b.receipted_complete_count>a.receipted_complete_count)
     result.reported_completion_increases+=b.receipted_complete_count-a.receipted_complete_count;
   }
  }
  if(!change&&a&&b&&a.status!==b.status)change='disposition_changed';
  if(change)result.changes.push({mission_key:key,change,review_required:true});
 }
 return result;
}

// Verify exact private JSON evidence bytes against owner-pinned expectations.
// This is artifact integrity, not an attestation of scientific correctness,
// provider outcomes, or authority to admit or execute a successor.
async function verifySuccessorArtifacts({authorityRoot,observation,records,config,now,tick}){
 const result={status:'not_configured',rows:[],artifact_integrity_matched:0,
  independent_qa_verified:false,successor_admitted:false,execution_authorized:false};
 if(config===undefined)return result;
 result.status='held';
 if(config?.enabled!==true||!hash(config.manifest_sha256)||!id(config.manifest_relpath)||
    config.manifest_relpath.startsWith(DIRECTORY+'/'))return result;
 try{
  const manifest=await readPrivate(authorityRoot,config.manifest_relpath);
  const m=manifest.value;
  if(manifest.sha256!==config.manifest_sha256||
     m?.schema!=='evercraft.systemia.successor-artifact-expectations.v1'||
     !Array.isArray(m.records)||m.records.length>2000||
     !m.records.every(r=>r&&id(r.mission_key)&&id(r.review_key)&&Array.isArray(r.artifacts)&&
       r.artifacts.length>0&&r.artifacts.length<=16&&r.artifacts.every(a=>a&&id(a.work_key)&&
        id(a.attempt_key)&&id(a.evidence_ref)&&id(a.relative_path)&&hash(a.sha256))&&
       unique(r.artifacts.map(a=>a.work_key))&&unique(r.artifacts.map(a=>a.relative_path)))||
     !unique(m.records.map(r=>r.mission_key)))return result;
  const entries=new Map(m.records.map(r=>[r.mission_key,r]));
  const candidates=observation.rows.filter(r=>r.expected&&r.successor_review&&entries.has(r.mission_key));
  const batch=selectObservationRecoveryBatch(candidates,tick);
  const protectedPaths=new Set([config.manifest_relpath,...records.flatMap(r=>[r.admission_relpath,r.goal_relpath])]);
  for(const row of batch.candidates){
   const entry=entries.get(row.mission_key);
   const record=records.find(r=>r.mission_key===row.mission_key);
   const base={mission_key:row.mission_key,review_key:row.successor_review.review_key,
    status:'artifact_integrity_held',matched_count:0};
   try{
    if(!record||entry.review_key!==base.review_key)throw Error('review scope mismatch');
    const [a,g]=await Promise.all([readPrivate(authorityRoot,record.admission_relpath),
     readPrivate(authorityRoot,record.goal_relpath)]);
    if(a.sha256!==row.admission_sha256||a.sha256!==record.admission_sha256||
       g.sha256!==row.goal_sha256)throw Error('checkpoint changed');
    checkPlan(a.value,g.value,row.mission_key,+new Date(now));
    const review=buildEstateSuccessorReview({state:g.value,admissionSha256:a.sha256});
    if(review?.review_key!==base.review_key||entry.artifacts.length!==g.value.tasks.length)
     throw Error('incomplete evidence coverage');
    for(const artifact of entry.artifacts){
     const task=g.value.tasks.find(t=>t.work_key===artifact.work_key);
     if(!task||task.attempt_key!==artifact.attempt_key||
        ![...completionRefs(task.receipt_refs),...completionRefs(task.evidence_refs)].includes(artifact.evidence_ref)||
        artifact.relative_path.startsWith(DIRECTORY+'/')||protectedPaths.has(artifact.relative_path))
      throw Error('artifact scope mismatch');
     const observed=await readPrivate(authorityRoot,artifact.relative_path);
     if(observed.sha256!==artifact.sha256)throw Error('artifact digest mismatch');
    }
    const current=await readPrivate(authorityRoot,record.goal_relpath);
    if(current.sha256!==g.sha256)throw Error('checkpoint changed during verification');
    const body={schema:'evercraft.systemia.successor-artifact-integrity-receipt.v1',
     mission_key:row.mission_key,review_key:base.review_key,
     predecessor_goal_key:review.predecessor_goal_key,admission_sha256:a.sha256,
     completion_evidence_sha256:review.completion_evidence_sha256,
     goal_sha256:g.sha256,expectation_manifest_sha256:manifest.sha256,
     artifact_count:entry.artifacts.length,observed_at:new Date(now).toISOString(),
     status:'declared_artifact_integrity_matched',independent_qa_verified:false,
     successor_admitted:false,execution_authorized:false};
    result.rows.push({...base,status:'declared_artifact_integrity_matched',matched_count:entry.artifacts.length,
     memory_handoff_receipt:{...body,receipt_hash:'sha256:'+digest(JSON.stringify(body))}});
    result.artifact_integrity_matched++;
   }catch{result.rows.push(base);}
  }
  const latest=await readPrivate(authorityRoot,config.manifest_relpath);
  if(latest.sha256!==manifest.sha256)return {...result,rows:[],artifact_integrity_matched:0};
  return {...result,status:'bounded_artifact_review',eligible_count:batch.eligible_count,page:batch.page,pages:batch.pages,
   expectation_manifest_sha256:manifest.sha256};
 }catch{return {...result,rows:[],artifact_integrity_matched:0};}
}

// Existing Context/Passport stores only. The caller's private binding opts
// into this limited historical-memory write, not execution or successor admission.
async function openVerifiedMemoryBridge({authorityRoot,repo,shared,config}){
 if(config?.enabled!==true||!id(config.actor_ref))throw Error('memory binding not enabled');
  const dirs=[config.context_state_dir,config.passport_state_dir];
  for(const dir of dirs){
   if(typeof dir!=='string'||!path.isAbsolute(dir)||path.resolve(dir)!==dir||
      dir===path.parse(dir).root||[authorityRoot,repo,shared].some(root=>overlaps(root,dir)))
    throw Error('unsafe memory root');
   await ownedDir(dir);
  }
  if(overlaps(...dirs))throw Error('memory roots overlap');
  // Require existing store files rather than initializing unknown state roots.
  // All existing ledger files must be private, canonical, regular, single-link files.
  for(const [dir,required,optional] of [[dirs[0],['records.jsonl'],['retractions.jsonl']],
   [dirs[1],['grants.jsonl'],['revocations.jsonl','action-permits.jsonl','action-permit-consumptions.jsonl','action-permit-cancellations.jsonl']]]){
   for(const name of [...required,...optional]){
    const file=path.join(dir,name);
    try{
     const st=await lstat(file);
     if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.uid!==process.getuid()||
        (st.mode&0o077)||await realpath(file)!==file)throw Error('unsafe memory ledger');
    }catch(e){if(e.code!=='ENOENT'||required.includes(name))throw e;}
   }
  }
  return new EvercraftContextReceiptBridge({contextStateDir:dirs[0],passportStateDir:dirs[1],
   authorizationClock:()=>new Date()});
}

async function consumeArtifactMemory({authorityRoot,repo,shared,config,observation,now}){
 const result={status:'not_configured',rows:[],memory_records_verified:0,execution_authorized:false};
 if(config===undefined)return result;
 result.status='held';
 if(config?.enabled!==true||!id(config.actor_ref))return result;
 try{
  const bridge=await openVerifiedMemoryBridge({authorityRoot,repo,shared,config});
  const handoffs=observation.successor_artifact_review?.rows?.filter(r=>r.memory_handoff_receipt)||[];
  if(handoffs.length>8)throw Error('memory handoff bound exceeded');
  for(const h of handoffs){
   const r=h.memory_handoff_receipt;
   const base={mission_key:h.mission_key,review_key:h.review_key,source_receipt_hash:r.receipt_hash,status:'held'};
   try{
    if(r.observed_at!==new Date(now).toISOString()||r.mission_key!==h.mission_key||r.review_key!==h.review_key)
     throw Error('handoff identity mismatch');
    const out=bridge.project({actor_ref:config.actor_ref,receipt:r});
    if(!['recorded','duplicate','already_observed'].includes(out.state))throw Error('memory write held');
    const read=bridge.fabric.getRecord(out.record.record_id,{actor_ref:config.actor_ref});
    if(!read||read.record_id!==out.record.record_id||read.source_receipt_hash!==out.record.source_receipt_hash||
       read.entity_ref!==r.review_key||read.content_is_instruction!==false||read.source_authority_inherited!==false)
     throw Error('memory readback held');
    const {receipt_hash,retraction,...body}=read;
    if(retraction!==null||receipt_hash!=='sha256:'+digest(JSON.stringify(body)))throw Error('memory record hash invalid');
    result.rows.push({...base,status:'memory_record_readback_verified',record_id:read.record_id,
     historical_source_receipt_hash:read.source_receipt_hash,record_receipt_hash:receipt_hash,
     historical_observed_at:read.observed_at,
     disposition:out.state});
    result.memory_records_verified++;
   }catch{result.rows.push(base);}
  }
  result.status=result.rows.some(r=>r.status==='held')?'partial':'bounded_memory_consumption';
  return result;
 }catch{return result;}
}

// Translate the current verified memory handoff into an existing control-plane
// plan for a bounded, owner-pinned next objective. This is a preview, not a
// second mission store, admission publication, registry permit or worker.
async function prepareMemorySuccessor({authorityRoot,repo,config,observation,memory,previous,now,tick}){
 const result={status:'not_configured',candidates:[],successor_admitted:false,
  independent_qa_verified:false,execution_authorized:false};
 if(config===undefined)return result;
 result.status='held';
 if(config?.enabled!==true||!id(config.manifest_relpath)||!hash(config.manifest_sha256)||
    config.manifest_relpath.startsWith(DIRECTORY+'/'))return result;
 try{
  const manifest=await readPrivate(authorityRoot,config.manifest_relpath);
  const m=manifest.value,allowed=new Set(['research','verify','analyze','qa','memory']);
  if(manifest.sha256!==config.manifest_sha256||
     m?.schema!=='evercraft.systemia.memory-successor-templates.v1'||!Array.isArray(m.records)||
     m.records.length>2000||!unique(m.records.map(x=>x?.mission_key)))return result;
  const valid=x=>x&&id(x.mission_key)&&id(x.review_key)&&id(x.objective)&&id(x.success_condition)&&
   Object.keys(x).every(k=>['mission_key','review_key','objective','success_condition','tasks'].includes(k))&&
   Array.isArray(x.tasks)&&x.tasks.length>=1&&x.tasks.length<=8&&
   x.tasks.every(t=>t&&id(t.work_key)&&id(t.title)&&allowed.has(t.work_type)&&
    Array.isArray(t.dependency_keys)&&t.dependency_keys.every(id)&&
    Object.keys(t).every(k=>['work_key','title','work_type','dependency_keys'].includes(k)))&&
   unique(x.tasks.map(t=>t.work_key));
  if(!m.records.every(valid))return result;
  const templates=new Map(m.records.map(x=>[x.mission_key,x]));
  const eligible=memory.rows.filter(x=>x.status==='memory_record_readback_verified'&&templates.has(x.mission_key))
   .sort((a,b)=>a.mission_key<b.mission_key?-1:a.mission_key>b.mission_key?1:0);
  if(!eligible.length)return {...result,status:'no_current_memory_successor'};
  // One bounded preview per tick. The stable goal key prevents duplicate lineage.
  const ack=eligible[tick%eligible.length],template=templates.get(ack.mission_key);
  const prior=observation.rows.find(x=>x.expected&&x.mission_key===ack.mission_key);
  const artifact=observation.successor_artifact_review.rows.find(x=>x.mission_key===ack.mission_key)?.memory_handoff_receipt;
  if(!artifact||!prior?.successor_review||ack.review_key!==template.review_key||
     prior.successor_review.review_key!==ack.review_key||artifact.review_key!==ack.review_key||
     artifact.receipt_hash!==ack.source_receipt_hash||!/^ctx_collider_[a-f0-9]{64}$/.test(ack.record_id)||
     !/^sha256:[a-f0-9]{64}$/.test(ack.record_receipt_hash))return result;
  const templateHash=digest(JSON.stringify(template));
  const goalKey='successor-'+digest(JSON.stringify([ack.review_key,ack.record_id,templateHash]));
  const request={mission_key:ack.mission_key,goal_key:goalKey,objective:template.objective,
   success_condition:template.success_condition,context_refs:['context:'+ack.record_id,
    ack.review_key,'sha256:'+templateHash],tasks:template.tasks};
  // Reuse the actual previous planning timestamp only for the same consecutive
  // preview. Never backdate a new admission to a historical artifact record.
  const previousCandidate=previous?.company_tick===tick-1?
   previous.memory_bound_successor?.candidates?.find(x=>x.goal_key===goalKey&&
    x.template_sha256===templateHash&&x.memory_record_id===ack.record_id&&
    x.memory_record_receipt_hash===ack.record_receipt_hash&&
    x.plan_sha256===digest(JSON.stringify(x.plan))):null;
  const planClock=previousCandidate?Date.parse(previousCandidate.plan.receipt.admitted_at):+new Date(now);
  if(!Number.isFinite(planClock)||planClock>+new Date(now))return result;
  const plan=admitMission({request,rootDir:repo,now:new Date(planClock)});
  assertControlPlane(plan);
  if(!plan.receipt.admitted||plan.receipt.held_count!==0||
     plan.dispatch.some(d=>d.hold!==null||d.human_gate_required||d.execution_gate_required||
       d.relationship_preflight_required||d.metered||d.execution_authority_granted!==false)||
     plan.goal.goal_key!==goalKey||plan.goal.mission_key!==ack.mission_key)return result;
  if((await readPrivate(authorityRoot,config.manifest_relpath)).sha256!==manifest.sha256)return result;
  return {...result,status:'memory_bound_plan_preview',eligible_count:eligible.length,
   candidates:[{mission_key:ack.mission_key,review_key:ack.review_key,goal_key:goalKey,
    memory_record_id:ack.record_id,memory_record_receipt_hash:ack.record_receipt_hash,
    current_artifact_receipt_hash:ack.source_receipt_hash,template_sha256:templateHash,
    manifest_sha256:manifest.sha256,plan_sha256:digest(JSON.stringify(plan)),plan,
    publication_authorized:false,execution_authorized:false}]};
 }catch{return result;}
}

// Materialize an exact owner-approved successor through the existing original
// admission custody and goal store. Never replace the predecessor or switch
// the active binding, and never execute a capability here.
async function stageMemorySuccessor({authorityRoot,repo,config,successor,records,now}){
 const result={status:'not_configured',execution_authorized:false,active_binding_modified:false};
 if(config===undefined)return result;
 result.status='held';
 if(config?.enabled!==true||!hash(config.plan_sha256)||!id(config.goal_key)||
    successor.status!=='memory_bound_plan_preview'||successor.candidates.length!==1)return result;
 const c=successor.candidates[0];
 if(c.goal_key!==config.goal_key||c.plan_sha256!==config.plan_sha256||
    digest(JSON.stringify(c.plan))!==config.plan_sha256)return result;
 try{
  const relativeDirs=[config.original_directory,config.goal_directory];
  for(const rel of relativeDirs){
   if(typeof rel!=='string'||rel.length>120||rel.split('/')[0]===DIRECTORY||
      !rel.split('/').every(p=>/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,100}$/.test(p)))throw Error('unsafe successor directory');
   let dir=authorityRoot;
   for(const part of rel.split('/')){dir=path.join(dir,part);await ownedDir(dir);}
  }
  if(overlaps(...relativeDirs.map(d=>path.join(authorityRoot,d))))throw Error('overlapping successor directories');
  const goalRel=config.goal_directory+'/'+c.goal_key+'.json';
  const admissionRel=config.original_directory+'/'+c.plan_sha256+'.json';
  if(records.some(r=>[r.goal_relpath,r.admission_relpath].some(p=>p===goalRel||p===admissionRel)))
   throw Error('would reuse active binding');
  assertControlPlane(c.plan);
  checkPlan(c.plan,c.plan.goal,c.mission_key,+new Date(now));
  if(c.plan.goal.goal_key!==c.goal_key||!c.plan.goal.context_refs.includes('context:'+c.memory_record_id))
   throw Error('successor memory binding missing');
  let existing=null;
  try{existing=await readPrivate(authorityRoot,goalRel);}catch(e){if(e.code!=='ENOENT')throw e;}
  if(existing){
   checkPlan(c.plan,existing.value,c.mission_key,+new Date(now));
   if(!exactKeys(existing.value.context_refs,c.plan.goal.context_refs))throw Error('successor context changed');
  }
  const custody=await preserveOriginalAdmission({authorityRoot,relativeDirectory:config.original_directory,
   originalBytes:Buffer.from(JSON.stringify(c.plan)),repositoryRoot:repo});
  if(custody.admission_sha256!==c.plan_sha256||custody.admission_relpath!==admissionRel)
   throw Error('successor admission custody mismatch');
  if(!existing)await createGoalStateFile(path.join(authorityRoot,goalRel),c.plan.goal,{now});
  const saved=await readPrivate(authorityRoot,goalRel);
  checkPlan(c.plan,saved.value,c.mission_key,+new Date(now));
  if(!exactKeys(saved.value.context_refs,c.plan.goal.context_refs))throw Error('successor context readback mismatch');
  return {...result,status:existing?'existing_successor_checkpoint_verified':'successor_checkpoint_materialized',
   mission_key:c.mission_key,goal_key:c.goal_key,review_key:c.review_key,memory_record_id:c.memory_record_id,
   admission_relpath:admissionRel,admission_sha256:custody.admission_sha256,
   goal_relpath:goalRel,goal_sha256:saved.sha256,goal_revision:saved.value.revision,
   active_binding_modified:false,execution_authorized:false};
 }catch{return result;}
}

// One explicitly reserved local read-only canary, not general worker capacity.
// No shell, network, generated instructions, external side effects or QA claim.
async function runMemoryReadbackCanary({authorityRoot,repo,shared,config,memoryConfig,successor,stage,memory,now}){
 const result={status:'not_configured',attempted:0,completed:0,objective_qa_verified:false,
  general_worker_capacity_verified:false,external_effect_verified:false,active_binding_modified:false};
 if(config===undefined)return result;
 result.status='held';
 if(config?.enabled!==true||config.reserved_local_attempts!==1||
    !['successor_checkpoint_materialized','existing_successor_checkpoint_verified'].includes(stage.status)||
    successor.status!=='memory_bound_plan_preview'||successor.candidates.length!==1)return result;
 const c=successor.candidates[0],task=c.plan.goal.tasks[0];
 if(config.goal_key!==c.goal_key||config.plan_sha256!==c.plan_sha256||
    config.memory_record_id!==c.memory_record_id||stage.admission_sha256!==c.plan_sha256||
    c.plan.goal.objective!=='Verify retained Collider memory readback'||
    c.plan.goal.success_condition!=='Read back exact authorized Context record and verify its digest'||
    c.plan.goal.tasks.length!==1||task.work_key!=='memory-readback'||task.work_type!=='qa'||
    task.title!=='Read back exact retained memory record'||task.dependency_keys.length!==0)
  return result;
 try{
  const ack=memory.rows.find(r=>r.status==='memory_record_readback_verified'&&r.record_id===c.memory_record_id&&
   r.review_key===c.review_key&&r.record_receipt_hash===c.memory_record_receipt_hash);
  if(!ack)return result;
  const file=await readPrivate(authorityRoot,stage.goal_relpath);
  const original=await readPrivate(authorityRoot,stage.admission_relpath);
  if(original.sha256!==c.plan_sha256||file.sha256!==stage.goal_sha256)throw Error('stage changed');
  checkPlan(original.value,file.value,c.mission_key,+new Date(now));
  const actor=memoryConfig.actor_ref;
  const verifyRecord=async()=>{
   const bridge=await openVerifiedMemoryBridge({authorityRoot,repo,shared,config:memoryConfig});
   const read=bridge.fabric.getRecord(c.memory_record_id,{actor_ref:actor});
   if(!read||read.receipt_hash!==ack.record_receipt_hash||read.source_receipt_hash!==ack.historical_source_receipt_hash||
      read.visibility!=='restricted'||read.namespace!=='systemia'||read.entity_ref!==c.review_key||
      read.claim_value!=='declared_artifact_integrity_matched'||read.content_is_instruction!==false||
      read.source_authority_inherited!==false)throw Error('memory canary read held');
   const {receipt_hash,retraction,...body}=read;
   if(retraction!==null||receipt_hash!=='sha256:'+digest(JSON.stringify(body)))throw Error('memory canary digest mismatch');
   return receipt_hash;
  };
  const proofRef='collider:memory-readback:sha256:'+digest(JSON.stringify([c.goal_key,c.memory_record_id,await verifyRecord()]));
  if(receiptedTask(file.value.tasks[0])){
   if(file.value.tasks[0].receipt_refs.includes(proofRef))return {...result,status:'already_completed',completion_ref:proofRef};
   return result;
  }
  const registry=createCapabilityRegistry([{capability_key:'collider-memory-readback-v1',work_types:['qa'],authority:'read-only',
   execute:async({work,goal})=>{
    const live=await readPrivate(authorityRoot,stage.goal_relpath);
    if(live.value.goal_key!==c.goal_key||goal.goal_key!==c.goal_key||
       live.value.mission_key!==c.mission_key||!exactKeys(live.value.context_refs,c.plan.goal.context_refs)||
       !live.value.context_refs.includes('context:'+c.memory_record_id)||
       !live.value.tasks.some(t=>t.work_key===work.work_key&&t.status==='executing'&&t.attempt_key===work.attempt_key))
     throw Error('canary checkpoint not bound');
    await verifyRecord();
    return {result:'complete',receipt_ref:proofRef};
   }}]);
  const record={mission_key:c.mission_key,admission_relpath:stage.admission_relpath,
   admission_sha256:stage.admission_sha256,goal_relpath:stage.goal_relpath};
  const scoped=await prepareScopedContinuationWork({authorityRoot,expectedMissionKeys:[c.mission_key],
   records:[record],permits:[{mission_key:c.mission_key,goal_key:c.goal_key,admission_sha256:c.plan_sha256,
    work:[{work_key:'memory-readback',capability_key:'collider-memory-readback-v1'}]}],registry,now});
  if(scoped.bindings.length!==1)return result;
  const out=await runAdmittedGoalContinuation({authorityRoot,bindings:scoped.bindings,registry,maxDispatches:1,now});
  result.attempted=out.attempted;
  if(out.completed!==1)return result;
  const final=await readPrivate(authorityRoot,stage.goal_relpath);
  if(!receiptedTask(final.value.tasks[0])||!final.value.tasks[0].receipt_refs.includes(proofRef))return result;
  return {...result,status:'memory_readback_canary_completed',completed:1,completion_ref:proofRef,
   goal_revision:final.value.revision,goal_sha256:final.sha256};
 }catch{return result;}
}

const DIRECTORY='kaidance-rd-continuity';
const EXPECTED=DIRECTORY+'/company-expected-missions.json';
const BINDINGS=DIRECTORY+'/company-inventory-bindings.json';
const LATEST=DIRECTORY+'/company-inventory-latest.json';
const within=(a,b)=>a===b||a.startsWith(b+path.sep);
const overlaps=(a,b)=>within(a,b)||within(b,a);
async function ownedDir(dir){
 const st=await lstat(dir);
 if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==process.getuid()||
    (st.mode&0o077)||await realpath(dir)!==dir)throw Error('private directory required');
}
async function atomicPrivateObservation(root,value){
 const target=path.join(root,LATEST);
 try{const st=await lstat(target);
  if(!st.isFile()||st.isSymbolicLink()||st.uid!==process.getuid()||
     (st.mode&0o077)||st.nlink!==1)throw Error('unsafe output');
 }catch(e){if(e.code!=='ENOENT')throw e;}
 const bytes=Buffer.from(JSON.stringify(value,null,2)+'\n');
 if(bytes.length>2_000_000)throw Error('observation exceeds bound');
 const tmp=path.join(path.dirname(target),'.company-inventory-'+randomBytes(12).toString('hex'));
 const fd=await open(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{
  try{await fd.writeFile(bytes);await fd.sync();}finally{await fd.close();}
  await rename(tmp,target);
 }finally{await unlink(tmp).catch(e=>{if(e.code!=='ENOENT')throw e;});}
}
// Called only from the already-committed company cycle or a staged local test.
// Explicit private scope opt-in comes from an owner-controlled binding file;
// the R&D environment flag alone never authorizes an estate-wide scan.
// No registry is constructed here: actual worker binding is a separate gate.
export async function runPrivateCompanyInventory({
 enabled=false,githubActions=false,duplicate=false,tick,root,outDir,authorityRoot='',now=new Date(),requiredMissionKeys=[]
}={}){
 if(!enabled||githubActions||!authorityRoot)return {status:'not_configured'};
 if(duplicate)return {status:'duplicate_tick'};
 const clock=+new Date(now);
 if(!unique(requiredMissionKeys)||requiredMissionKeys.length>2000||!requiredMissionKeys.every(id)||
    typeof process.getuid!=='function'||!Number.isSafeInteger(tick)||
    !Number.isFinite(clock)||tick!==Math.floor(clock/300000)||
    typeof authorityRoot!=='string'||!path.isAbsolute(authorityRoot)||
    path.resolve(authorityRoot)!==authorityRoot||authorityRoot===path.parse(authorityRoot).root)
  return {status:'held'};
 try{
  const repo=await realpath(root),shared=await realpath(path.dirname(path.resolve(outDir)));
  if(overlaps(authorityRoot,repo)||overlaps(authorityRoot,shared))return {status:'held'};
  await ownedDir(authorityRoot);await ownedDir(path.join(authorityRoot,DIRECTORY));
  let bindings;
  try{bindings=await readPrivate(authorityRoot,BINDINGS);}
  catch(e){if(e.code==='ENOENT')return {status:'not_configured'};throw e;}
  const b=bindings.value;
  if(b?.schema!=='evercraft.systemia.company-inventory-bindings.v1'||
     b.scope!=='all_estate_observation'||b.enabled!==true||
     !hash(b.expected_sha256)||!Array.isArray(b.records)||b.records.length>2000||
     b.records.some(x=>!x||[x.admission_relpath,x.goal_relpath].some(p=>
       typeof p==='string'&&p.startsWith(DIRECTORY+'/'))))return {status:'held'};
  // Roster is a distinct owner-supplied source, never derived from bindings.
  const expected=await readPrivate(authorityRoot,EXPECTED);
  const e=expected.value,age=clock-Date.parse(e?.observed_at);
  if(expected.sha256!==b.expected_sha256||e?.schema!=='evercraft.systemia.expected-mission-set.v1'||
     !id(e.source_ref)||!Number.isFinite(age)||age<0||age>86400000||
     !Array.isArray(e.mission_keys)||!e.mission_keys.length)return {status:'held'};
  const observation=await reconcileContinuationInventory({authorityRoot,
   expectedMissionKeys:e.mission_keys,records:b.records,registry:null,now});
  // Optional owner-pinned locator input lets the same tick prepare exact
  // disabled repair candidates, without changing active bindings or admissions.
  let repairPreparation={status:'not_configured',candidates:[]};
  if(b.repair_preparation!==undefined){
   const p=b.repair_preparation;
   repairPreparation={status:'held',candidates:[]};
   if(p?.enabled===true&&hash(p.locator_sha256)&&
      typeof p.original_directory==='string'&&typeof p.locator_relative_path==='string'){
    try{
     const proposed=await prepareCompanyInventoryBindings({authorityRoot,
      repositoryRoot:repo,originalDirectory:p.original_directory,
      locatorRelativePath:p.locator_relative_path,now});
     if(proposed.enabled===false&&proposed.expected_sha256===expected.sha256&&
        proposed.preparation.locator_source_sha256===p.locator_sha256){
      const repairable=new Set(observation.rows.filter(r=>r.expected&&
       ['missing_inventory_binding','discovered_admission_unverified','source_or_admission_held'].includes(r.status))
       .map(r=>r.mission_key));
      const candidates=proposed.records.filter(r=>repairable.has(r.mission_key)&&
       typeof r.admission_relpath==='string'&&typeof r.goal_relpath==='string'&&hash(r.admission_sha256));
      repairPreparation={status:'disabled_review_candidates_prepared',candidates,
       locator_source_sha256:p.locator_sha256,expected_source_sha256:expected.sha256,
       execution_authorized:false,active_bindings_modified:false};
     }
    }catch{/* Existing observation remains valid; repair input fails closed. */}
   }
  }
  // Owner-authorized observation-only recovery. Reconcile missing locators
  // in memory; never replace an existing bound admission or change a file.
  // Each tick must independently read the original admission and checkpoint.
  let effectiveObservation=observation;
  let recovery={status:'not_enabled',recovered:[],active_bindings_modified:false,execution_authorized:false};
  if(b.repair_preparation?.apply_observation_repairs===true){
   recovery={...recovery,status:'held'};
   if(repairPreparation.status==='disabled_review_candidates_prepared'){
    const existing=new Map(b.records.map(r=>[r.mission_key,r]));
    const batch=selectObservationRecoveryBatch(repairPreparation.candidates.filter(r=>{
     const old=existing.get(r.mission_key);
     return !old||(old.admission_relpath===undefined&&old.goal_relpath===undefined&&old.admission_sha256===undefined);
    }),tick);
    const candidates=batch.candidates;
    if(candidates.length===0)recovery={...recovery,status:'no_eligible_missing_binding'};
    else try{
     const replace=new Map(candidates.map(r=>[r.mission_key,r]));
     const records=b.records.map(r=>replace.get(r.mission_key)??r);
     for(const r of candidates)if(!existing.has(r.mission_key))records.push(r);
     const verified=await reconcileContinuationInventory({authorityRoot,
      expectedMissionKeys:e.mission_keys,records,registry:null,now});
     const recovered=candidates.map(r=>{
      const v=verified.rows.find(x=>x.mission_key===r.mission_key);
      if(!v?.expected||v.admission_sha256!==r.admission_sha256||
         !hash(v.goal_sha256)||!Number.isSafeInteger(v.goal_revision))throw Error('recovery reread failed');
      return {mission_key:r.mission_key,admission_sha256:v.admission_sha256,goal_sha256:v.goal_sha256,goal_revision:v.goal_revision};
     });
     // Reject a changed owner snapshot rather than mixing authority versions.
     const [bindingNow,rosterNow,locatorNow]=await Promise.all([
      readPrivate(authorityRoot,BINDINGS),readPrivate(authorityRoot,EXPECTED),
      readPrivate(authorityRoot,b.repair_preparation.locator_relative_path)]);
     if(bindingNow.sha256!==bindings.sha256||rosterNow.sha256!==expected.sha256||
        locatorNow.sha256!==repairPreparation.locator_source_sha256)throw Error('owner inputs changed');
     effectiveObservation=verified;
     recovery={...recovery,status:'observation_bindings_recovered',recovered,
      eligible_count:batch.eligible_count,page:batch.page,pages:batch.pages};
    }catch{/* All-or-nothing observation recovery; keep baseline visible. */}
   }
  }
  // Consume only the prior consecutive private observation; historical gaps
  // are unknown rather than evidence that a mission stopped.
  let previous=null;
  try{previous=await readPrivate(authorityRoot,LATEST);}catch{/* first or unavailable baseline */}
  const motion=compareEstateMotion(previous?.value,effectiveObservation,tick);
  const artifactReview=await verifySuccessorArtifacts({authorityRoot,observation:effectiveObservation,
   records:b.records,config:b.successor_artifact_review,now,tick});
  // Compare source-declared standing obligations to the separate owner roster.
  // Never inject missing missions into the roster, bindings, or admission count.
  const required_missions=requiredMissionKeys.map(mission_key=>{
   const row=effectiveObservation.rows.find(r=>r.mission_key===mission_key);
   const inRoster=e.mission_keys.includes(mission_key);
   return {mission_key,owner_roster_contains:inRoster,
    status:!inRoster?'required_mission_missing_from_owner_roster':
     !row?'missing_inventory_binding':row.goal_revision===undefined?row.status:
     'admission_checkpoint_reconciled_worker_and_capacity_unverified',
    admission_checkpoint_reconciled:inRoster&&Number.isSafeInteger(row?.goal_revision),
    research_advanced_this_tick:false,execution_authorized:false};
  });
  const privateReport={
   ...effectiveObservation,required_missions,integration_review:planEstateIntegration(effectiveObservation),repair_preparation:repairPreparation,
   motion_feedback:{...motion,previous_receipt_sha256:motion.previous_tick===null?null:previous.sha256},
   successor_artifact_review:artifactReview,
   observation_recovery:recovery,company_tick:tick,expected_source_ref:e.source_ref,
   expected_source_sha256:expected.sha256,binding_source_sha256:bindings.sha256,
   denominator_authority:'owner_supplied_not_independently_verified',
   live_registry_verified:false,live_capacity_verified:false
  };
  await atomicPrivateObservation(authorityRoot,privateReport);
  if(b.successor_memory_consumption!==undefined){
   const committed=await readPrivate(authorityRoot,LATEST);
   const currentBinding=await readPrivate(authorityRoot,BINDINGS);
   if(committed.value.company_tick!==tick||currentBinding.sha256!==bindings.sha256||
      committed.sha256!==digest(Buffer.from(JSON.stringify(privateReport,null,2)+'\n')))throw Error('observation changed');
   const memory=await consumeArtifactMemory({authorityRoot,repo,shared,config:b.successor_memory_consumption,
    observation:committed.value,now});
   const after=await readPrivate(authorityRoot,LATEST);
   if(after.sha256!==committed.sha256)throw Error('observation changed during memory consumption');
   const successor=await prepareMemorySuccessor({authorityRoot,repo,config:b.successor_memory_templates,
    observation:committed.value,memory,previous:previous?.value,now,tick});
   const finalBinding=await readPrivate(authorityRoot,BINDINGS);
   if(finalBinding.sha256!==bindings.sha256)throw Error('owner binding changed');
   const rosterNow=await readPrivate(authorityRoot,EXPECTED);
   if(rosterNow.sha256!==expected.sha256)throw Error('owner roster changed');
   const staged=await stageMemorySuccessor({authorityRoot,repo,config:b.successor_stage,
    successor,records:b.records,now});
   const dispatchBinding=await readPrivate(authorityRoot,BINDINGS);
   if(dispatchBinding.sha256!==bindings.sha256)throw Error('owner binding changed before canary');
   const canary=await runMemoryReadbackCanary({authorityRoot,repo,shared,config:b.successor_readback_canary,
    memoryConfig:b.successor_memory_consumption,successor,stage:staged,memory,now});
   await atomicPrivateObservation(authorityRoot,{...privateReport,successor_memory_consumption:memory,
    memory_bound_successor:successor,successor_stage:staged,successor_readback_canary:canary});
  }
  // Only coarse status leaves the private root. A prior report is stale
  // unless its tick matches the current successful observation.
  return {status:'private_observation_written'};
 }catch{return {status:'held'};}
}

// Build a disabled review candidate from the existing distinct owner roster and
// explicit canonical goal locators. Never discover authority from goal names,
// choose the newest admission, rerun admission, or replace active bindings.
export async function prepareCompanyInventoryBindings({
 authorityRoot,repositoryRoot,originalDirectory,locatorRelativePath,now=new Date()
}={}){
 const clock=+new Date(now);
 const relDir=x=>typeof x==='string'&&x.length<=120&&
   x.split('/').every(p=>/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,100}$/.test(p))&&
   x.split('/')[0]!==DIRECTORY;
 if(typeof process.getuid!=='function'||!Number.isFinite(clock)||
    typeof authorityRoot!=='string'||!path.isAbsolute(authorityRoot)||
    path.resolve(authorityRoot)!==authorityRoot||authorityRoot===path.parse(authorityRoot).root||
    typeof repositoryRoot!=='string'||!path.isAbsolute(repositoryRoot)||
    !relDir(originalDirectory)||typeof locatorRelativePath!=='string'||
    locatorRelativePath.startsWith(DIRECTORY+'/')||locatorRelativePath.startsWith(originalDirectory+'/'))
  throw Error('invalid owner binding preparation inputs');
 const repo=await realpath(repositoryRoot);
 if(overlaps(authorityRoot,repo))throw Error('authority root overlaps checkout');
 await ownedDir(authorityRoot);await ownedDir(path.join(authorityRoot,DIRECTORY));
 let dir=authorityRoot;
 for(const part of originalDirectory.split('/')){dir=path.join(dir,part);await ownedDir(dir);}
 const [expected,locators]=await Promise.all([readPrivate(authorityRoot,EXPECTED),
  readPrivate(authorityRoot,locatorRelativePath)]);
 const e=expected.value,l=locators.value,age=clock-Date.parse(e?.observed_at);
 if(e?.schema!=='evercraft.systemia.expected-mission-set.v1'||!id(e.source_ref)||
    !Number.isFinite(age)||age<0||age>86400000||!unique(e.mission_keys)||
    !e.mission_keys.length||e.mission_keys.length>2000||!e.mission_keys.every(id)||
    l?.schema!=='evercraft.systemia.owner-goal-locators.v1'||!id(l.source_ref)||
    !Array.isArray(l.records)||l.records.length>2000||
    !l.records.every(x=>x&&id(x.mission_key)&&id(x.source_ref))||
    !unique(l.records.map(x=>x.mission_key)))throw Error('invalid or stale owner sources');
 const paths=l.records.flatMap(x=>x.goal_relpath===undefined?[]:[x.goal_relpath]);
 const digests=l.records.flatMap(x=>x.admission_sha256===undefined?[]:[x.admission_sha256]);
 if(!unique(paths)||!unique(digests)||paths.some(x=>!id(x)||x===locatorRelativePath||
    x.startsWith(DIRECTORY+'/')||x.startsWith(originalDirectory+'/'))||digests.some(x=>!hash(x)))
  throw Error('duplicate or invalid owner locator');
 const roster=new Set(e.mission_keys),records=[],review=[];
 for(const row of l.records){
  const mission=row.mission_key,info={mission_key:mission,expected:roster.has(mission),locator_source_ref:row.source_ref};
  let status='original_or_goal_locator_missing';
  if(row.goal_relpath&&row.admission_sha256){
   const record={mission_key:mission,goal_relpath:row.goal_relpath,
    admission_relpath:originalDirectory+'/'+row.admission_sha256+'.json',admission_sha256:row.admission_sha256};
   try{
    const [a,g]=await Promise.all([readPrivate(authorityRoot,record.admission_relpath),
      readPrivate(authorityRoot,record.goal_relpath)]);
    if(a.sha256!==row.admission_sha256)throw Error('original digest mismatch');
    checkPlan(a.value,g.value,mission,clock);
    records.push(record);
    review.push({...info,status:'original_and_checkpoint_matched',goal_revision:g.value.revision,
     original_sha256:a.sha256,checkpoint_sha256:g.sha256});continue;
   }catch(error){status=error?.code==='ENOENT'?'original_or_checkpoint_missing':'source_or_admission_held';}
  }
  records.push({mission_key:mission});
  review.push({...info,status});
 }
 for(const mission of e.mission_keys)if(!l.records.some(x=>x.mission_key===mission))
  review.push({mission_key:mission,expected:true,status:'owner_locator_missing'});
 // Both source digests must be independently reviewed; none of these rows
 // is an assertion of complete estate coverage or authentic historic custody.
 return {schema:'evercraft.systemia.company-inventory-bindings.v1',
  scope:'all_estate_observation',enabled:false,expected_sha256:expected.sha256,records,
  preparation:{schema:'evercraft.systemia.company-binding-review.v1',prepared_at:new Date(clock).toISOString(),
   expected_source_ref:e.source_ref,locator_source_ref:l.source_ref,locator_source_sha256:locators.sha256,
   expected_count:e.mission_keys.length,matched_count:review.filter(x=>x.status==='original_and_checkpoint_matched').length,
   rows:review,coverage_verified:false,execution_authorized:false,registry_bound:false}};
}
// Stage only in the existing private observer directory. Exclusive publication
// keeps an existing review candidate and the active binding file untouched.
export async function stageCompanyInventoryBindings(options){
 const candidate=await prepareCompanyInventoryBindings(options);
 const root=options.authorityRoot,dir=path.join(root,DIRECTORY);
 const target=path.join(dir,'company-inventory-bindings.candidate.json');
 const bytes=Buffer.from(JSON.stringify(candidate,null,2)+'\n');
 if(bytes.length>2_000_000)throw Error('candidate exceeds bound');
 const tmp=path.join(dir,'.binding-candidate-'+randomBytes(16).toString('hex'));
 const fd=await open(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{
  try{await fd.writeFile(bytes);await fd.sync();}finally{await fd.close();}
  await link(tmp,target);
 }finally{await unlink(tmp);}
 const parent=await open(dir,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
 try{await parent.sync();}finally{await parent.close();}
 const saved=await readPrivate(root,DIRECTORY+'/company-inventory-bindings.candidate.json');
 if(saved.sha256!==digest(bytes)||saved.value.enabled!==false)throw Error('candidate readback failed');
 return {status:'disabled_candidate_staged',expected_count:candidate.preparation.expected_count,
  matched_count:candidate.preparation.matched_count,coverage_verified:false,execution_authorized:false};
}

// Trusted local host only: intersect exact owner permits with independently
// re-read original admission, current checkpoint and actual registered adapter.
// This returns review-bound input for the existing continuation engine, not a
// lease or permission to call it. No capacity default is supplied.
export async function prepareScopedContinuationWork({
 authorityRoot,expectedMissionKeys,records,permits,registry,now=new Date()
}={}){
 if(registry?.schema!=='evercraft.capability-runtime.registry.v1'||!(registry.adapters instanceof Map)||
    !Array.isArray(permits)||permits.length>2000||
    !permits.every(p=>p&&id(p.mission_key)&&id(p.goal_key)&&hash(p.admission_sha256)&&
      Array.isArray(p.work)&&p.work.length>0&&p.work.length<=2000&&
      p.work.every(w=>w&&id(w.work_key)&&id(w.capability_key))&&unique(p.work.map(w=>w.work_key)))||
    !unique(permits.map(p=>p.mission_key)))throw Error('invalid scoped registry permits');
 const observation=await reconcileContinuationInventory({authorityRoot,expectedMissionKeys,records,registry,now});
 const bindings=[],review=[];
 for(const permit of permits){
  const row=observation.rows.find(r=>r.mission_key===permit.mission_key);
  const record=records.find(r=>r.mission_key===permit.mission_key);
  if(!row?.expected||row.goal_key!==permit.goal_key||row.admission_sha256!==permit.admission_sha256||
     row.status!=='candidate_review_required'||!record){
   review.push({mission_key:permit.mission_key,status:'scope_or_source_held'});continue;
  }
  const work=row.candidate_work.filter(w=>permit.work.some(p=>p.work_key===w.work_key&&p.capability_key===w.capability_key));
  if(!work.length){review.push({mission_key:permit.mission_key,status:'no_permitted_candidate'});continue;}
  bindings.push({mission_key:row.mission_key,goal_key:row.goal_key,filePath:path.join(authorityRoot,record.goal_relpath),
   expected_goal_revision:row.goal_revision,expected_state_sha256:row.goal_state_sha256,work});
  review.push({mission_key:permit.mission_key,status:'checkpoint_scoped_review_only'});
 }
 return {schema:'evercraft.systemia.scoped-continuation-review.v1',bindings,review,
  capacity_lease_verified:false,execution_authorized:false,coverage_verified:false};
}
