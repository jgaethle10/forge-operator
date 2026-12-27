// Owner-private census crosswalk for the existing Systemia continuation bridge.
// Explicit local records only. This is an observer, not a mission store or grant.
import {open,lstat,realpath,rename,unlink,link} from 'node:fs/promises';
import {constants} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import path from 'node:path';
import {selectCapabilityAdapter} from './capability-runtime.mjs';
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
   rows.push({...info,status:info.candidate_work.length?'candidate_review_required':
    s.tasks.every(t=>t.status==='complete')?'completed_goal_successor_review_required':
    registry===null?'admission_checkpoint_reconciled_registry_unbound':'no_eligible_readonly_candidate',
    goal_key:s.goal_key,goal_revision:s.revision,admission_sha256:a.sha256,goal_sha256:g.sha256,
    goal_state_sha256:digest(JSON.stringify(s))});
  }catch{rows.push({...info,status:'source_or_admission_held'});}
 }
 return {schema:'evercraft.systemia.continuation-inventory-observation.v1',observed_at:new Date(clock).toISOString(),
  expected_count:expected.size,observed_count:rows.length,rows,
  expected_set_fully_reconciled:expected.size>0&&rows.filter(r=>r.expected).every(r=>r.goal_revision!==undefined),
  registry_bound:registry!==null,coverage_verified:false,admission_authority:false,execution_authorized:false,dispatches:0};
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
  // Compare source-declared standing obligations to the separate owner roster.
  // Never inject missing missions into the roster, bindings, or admission count.
  const required_missions=requiredMissionKeys.map(mission_key=>{
   const row=observation.rows.find(r=>r.mission_key===mission_key);
   const inRoster=e.mission_keys.includes(mission_key);
   return {mission_key,owner_roster_contains:inRoster,
    status:!inRoster?'required_mission_missing_from_owner_roster':
     !row?'missing_inventory_binding':row.goal_revision===undefined?row.status:
     'admission_checkpoint_reconciled_worker_and_capacity_unverified',
    admission_checkpoint_reconciled:inRoster&&Number.isSafeInteger(row?.goal_revision),
    research_advanced_this_tick:false,execution_authorized:false};
  });
  await atomicPrivateObservation(authorityRoot,{
   ...observation,required_missions,company_tick:tick,expected_source_ref:e.source_ref,
   expected_source_sha256:expected.sha256,binding_source_sha256:bindings.sha256,
   denominator_authority:'owner_supplied_not_independently_verified',
   live_registry_verified:false,live_capacity_verified:false
  });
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
