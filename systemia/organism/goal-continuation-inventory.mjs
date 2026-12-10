// Owner-private census crosswalk for the existing Systemia continuation bridge.
// Explicit local records only. This is an observer, not a mission store or grant.
import {open,lstat,realpath} from 'node:fs/promises';
import {constants} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {selectCapabilityAdapter} from './capability-runtime.mjs';
import {refreshGoal} from './goal-runtime.mjs';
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
     ['work_type','impact','provider_key','dedupe_key','human_gate_required'].some(k=>a[k]!==b[k]))
   throw Error('admitted plan drift');
 }
}
export async function reconcileContinuationInventory({authorityRoot,expectedMissionKeys,records,registry,now=new Date()}={}){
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
   const s=g.value;
   const ready=refreshGoal(s,new Date(clock)).next_work_keys;
   // Report only candidate next actions. Even a digest-matched plan grants
   // no execution authority, and this function cannot call adapter.execute.
   for(const key of ready){
    const t=s.tasks.find(x=>x.work_key===key),route=a.value.dispatch.find(x=>x.work_key===key);
    if(t.status!=='pending'||t.attempt!==0||t.recovery_hold||t.human_gate_required!==false||
       t.human_gate_unresolved!==false||s.tasks.some(x=>x.status==='executing'||x.recovery_hold)||
       route.schema!=='evercraft.systemia.dispatch-decision.v2'||route.mission_authority!=='systemia-organism'||
       route.hold!==null||route.human_gate_required!==false||route.execution_gate_required!==false||
       route.relationship_preflight_required!==false||route.metered!==false||
       route.execution_authority_granted!==false||
       !t.dependency_keys.every(d=>s.tasks.some(x=>x.work_key===d&&x.status==='complete'&&
         x.last_result==='complete'&&x.attempt>0&&[x.receipt_refs,x.evidence_refs].some(v=>Array.isArray(v)&&v.some(id)))))continue;
    const adapter=selectCapabilityAdapter(registry,t);
    if(adapter?.authority!=='read-only'||adapter.human_gate_required||
       (t.provider_key&&t.provider_key!==adapter.provider_key))continue;
    info.candidate_work.push({work_key:key,capability_key:adapter.capability_key});
   }
   rows.push({...info,status:info.candidate_work.length?'candidate_review_required':
    s.tasks.every(t=>t.status==='complete')?'completed_goal_successor_review_required':'no_eligible_readonly_candidate',
    goal_key:s.goal_key,goal_revision:s.revision,admission_sha256:a.sha256,goal_sha256:g.sha256});
  }catch{rows.push({...info,status:'source_or_admission_held'});}
 }
 return {schema:'evercraft.systemia.continuation-inventory-observation.v1',observed_at:new Date(clock).toISOString(),
  expected_count:expected.size,observed_count:rows.length,rows,
  expected_set_fully_reconciled:expected.size>0&&rows.filter(r=>r.expected).every(r=>r.goal_revision!==undefined),
  coverage_verified:false,admission_authority:false,execution_authorized:false,dispatches:0};
}
