// Existing goal-store continuation; no clock, admission, remote entrypoint or new authority.
// Only a trusted local owner may supply bindings and a registered capability map.
// Private return value: never project identifiers into a public heartbeat.
import {lstat,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {readGoalState} from './goal-store.mjs';
import {refreshGoal,FORCED_HUMAN_GATE_WORK_TYPES,FORCED_HUMAN_GATE_IMPACTS} from './goal-runtime.mjs';
import {selectCapabilityAdapter} from './capability-runtime.mjs';
import {executePersistedGoalWork} from './goal-durable-dispatch.mjs';
const stateHash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const str=x=>typeof x==='string'&&x.length>0&&x.length<=240;
const blockedTypes=new Set(FORCED_HUMAN_GATE_WORK_TYPES);
const blockedImpacts=new Set(FORCED_HUMAN_GATE_IMPACTS);
const receipt=t=>t.status==='complete'&&t.last_result==='complete'&&
 Number.isSafeInteger(t.attempt)&&t.attempt>0&&
 [t.receipt_refs,t.evidence_refs].some(a=>Array.isArray(a)&&a.some(str));
const safeTask=t=>t.status==='pending'&&t.attempt===0&&!t.recovery_hold&&
 t.human_gate_required===false&&t.human_gate_unresolved===false&&
 !blockedTypes.has(t.work_type)&&!blockedImpacts.has(t.impact);
async function privateFile(root,file){
 if(typeof file!=='string'||!path.isAbsolute(file)||path.resolve(file)!==file||
    !file.startsWith(root+path.sep)||await realpath(file)!==file)throw Error('invalid path');
 let p=root;
 for(const component of path.relative(root,file).split(path.sep)){
  p=path.join(p,component);
  const s=await lstat(p);
  if(s.isSymbolicLink()||s.uid!==process.getuid()||(s.mode&0o077)||
     (p===file?(!s.isFile()||s.nlink!==1||s.size>2_000_000):!s.isDirectory()))
   throw Error('nonprivate binding');
 }
}
export async function runAdmittedGoalContinuation({
 authorityRoot,bindings,registry,maxDispatches=1,now=new Date()
}={}){
 const clock=+new Date(now);
 if(typeof process.getuid!=='function'||!Number.isFinite(clock)||
    typeof authorityRoot!=='string'||!path.isAbsolute(authorityRoot)||
    path.resolve(authorityRoot)!==authorityRoot||authorityRoot===path.parse(authorityRoot).root||
    !Array.isArray(bindings)||bindings.length>2000||
    !Number.isSafeInteger(maxDispatches)||maxDispatches<0||maxDispatches>8)
  throw Error('invalid local continuation configuration');
 const root=await lstat(authorityRoot);
 if(!root.isDirectory()||root.isSymbolicLink()||root.uid!==process.getuid()||
    (root.mode&0o077)||await realpath(authorityRoot)!==authorityRoot)throw Error('private root required');
 // One binding per canonical mission and file. Never treat duplicate names as capacity.
 const missions=new Set(),files=new Set();
 for(const b of bindings){
  if(!b||!str(b.mission_key)||!str(b.goal_key)||!str(b.filePath)||
     missions.has(b.mission_key)||files.has(b.filePath)||
     ((b.expected_goal_revision!==undefined||b.expected_state_sha256!==undefined)&&
      (!Number.isSafeInteger(b.expected_goal_revision)||b.expected_goal_revision<2||
       typeof b.expected_state_sha256!=='string'||!/^[0-9a-f]{64}$/.test(b.expected_state_sha256)))||
     !Array.isArray(b.work)||b.work.length>2000||
     !b.work.every(w=>w&&str(w.work_key)&&str(w.capability_key))||
     new Set(b.work.map(w=>w.work_key)).size!==b.work.length)
   throw Error('invalid or duplicate local binding');
  missions.add(b.mission_key);files.add(b.filePath);
 }
 const candidates=[],rows=[];
 for(const b of bindings){
  let state;
  try{
   await privateFile(authorityRoot,b.filePath);
   state=await readGoalState(b.filePath);
   if(state.mission_key!==b.mission_key||state.goal_key!==b.goal_key||
      !Number.isSafeInteger(state.revision)||state.revision<2||
      !Array.isArray(state.tasks)||state.tasks.length>2000||
      new Set(state.tasks.map(t=>t.work_key)).size!==state.tasks.length||
      !state.tasks.every(t=>str(t.work_key)&&str(t.dedupe_key)&&
        t.goal_key===state.goal_key&&t.mission_key===state.mission_key&&
        Array.isArray(t.dependency_keys)&&t.dependency_keys.every(str)&&
        ['pending','complete','skipped','executing','blocked'].includes(t.status)&&
        Number.isSafeInteger(t.attempt)&&t.attempt>=0))throw Error('invalid goal');
   if(b.expected_goal_revision!==undefined&&(state.revision!==b.expected_goal_revision||stateHash(state)!==b.expected_state_sha256)){
    rows.push({mission_key:b.mission_key,status:'reviewed_checkpoint_changed'});continue;
   }
   if(state.tasks.some(t=>t.status==='executing'||t.recovery_hold)){
    rows.push({mission_key:b.mission_key,status:'inflight_or_recovery_hold'});continue;
   }
   const last=state.tasks.filter(t=>t.attempt>0).map(t=>Date.parse(t.execution_started_at||t.updated_at));
   if(last.some(t=>!Number.isFinite(t)||t>clock))throw Error('invalid attempt time');
   const refreshed=refreshGoal(state,new Date(clock));
   let selected=null;
   for(const key of refreshed.next_work_keys){
    const task=state.tasks.find(t=>t.work_key===key);
    const permit=b.work.find(w=>w.work_key===key);
    if(!permit||!safeTask(task)||
       !task.dependency_keys.every(dep=>state.tasks.some(t=>t.work_key===dep&&receipt(t))))continue;
    const adapter=selectCapabilityAdapter(registry,task);
    if(!adapter||adapter.capability_key!==permit.capability_key||
       adapter.authority!=='read-only'||adapter.human_gate_required||!adapter.work_types.includes(task.work_type)||
       (task.provider_key&&adapter.provider_key!==task.provider_key))continue;
    selected={b,task,adapter,revision:state.revision,last:last.length?Math.max(...last):-Infinity};break;
   }
   if(selected)candidates.push(selected);
   else rows.push({mission_key:b.mission_key,status:state.tasks.length&&state.tasks.every(receipt)?
     'goal_complete_successor_admission_required':'no_eligible_bound_work'});
  }catch{rows.push({mission_key:b.mission_key,status:'binding_or_state_held'});}
 }
 // Least recently attempted first. The caller allocates this bounded residual
 // capacity only after existing customer/deadline commitments are reserved.
 candidates.sort((a,b)=>a.last===b.last?a.b.mission_key.localeCompare(b.b.mission_key):a.last-b.last);
 let attempted=0,completed=0;
 for(const c of candidates){
  if(attempted>=maxDispatches){rows.push({mission_key:c.b.mission_key,status:'capacity_deferred'});continue;}
  attempted++;
  try{
   await privateFile(authorityRoot,c.b.filePath);
   const out=await executePersistedGoalWork({filePath:c.b.filePath,workKey:c.task.work_key,
    registry,now:new Date(clock),expectedContinuation:{revision:c.revision,
      mission_key:c.b.mission_key,goal_key:c.b.goal_key,dedupe_key:c.task.dedupe_key,
      capability_key:c.adapter.capability_key,
      ...(c.b.expected_state_sha256?{state_sha256:c.b.expected_state_sha256}:{})}});
   if(out.ok&&out.executed)completed++;
   rows.push({mission_key:c.b.mission_key,status:out.ok&&out.executed?'local_readonly_completed':
     out.executed?'recovery_hold':'dispatch_held'});
  }catch{rows.push({mission_key:c.b.mission_key,status:'dispatch_conflict_or_hold'});}
 }
 return {schema:'evercraft.goal.continuation-cycle.v1',bound_missions:bindings.length,
  attempted,completed,rows,coverage_verified:false,external_effect_verified:false,
  admission_authority:false,new_scheduler:false};
}
