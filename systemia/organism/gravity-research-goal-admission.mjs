// Owner-side bounded admission into the existing Systemia Goal Runtime.
// No scheduler, capability registration, dispatch, model call or external write.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createGoalState,admitGoalPlan} from './goal-runtime.mjs';
import {createGoalStateFile,readGoalState} from './goal-store.mjs';
import {prepareEditorialResearch,nominateEditorialReview} from '../radar/editorial-discovery.mjs';
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const MAX_AGE=15*60000;
function privateRoot(root){
 if(typeof root!=='string'||!path.isAbsolute(root)||path.resolve(root)!==root||root===path.parse(root).root||fs.realpathSync(root)!==root)throw Error('private_root_required');
 const s=fs.lstatSync(root);
 if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid()||(s.mode&0o077))throw Error('private_root_required');
 return root;
}
function openPrivate(file){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 const s=fs.fstatSync(fd);
 if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid()||(s.mode&0o077)){fs.closeSync(fd);throw Error('private_file_required');}
 return {fd,s};
}
function readJson(file,max){
 const {fd,s}=openPrivate(file);
 try{
  if(s.size>max)throw Error('snapshot_over_budget');
  const bytes=fs.readFileSync(fd);
  if(bytes.length>max)throw Error('snapshot_over_budget');
  return JSON.parse(bytes.toString('utf8'));
 }finally{fs.closeSync(fd);}
}
function latestReceipt(root){
 const {fd,s}=openPrivate(path.join(root,'receipts.jsonl'));
 try{
  const n=Math.min(s.size,128*1024),b=Buffer.alloc(n);
  if(fs.readSync(fd,b,0,n,s.size-n)!==n||!n||b[n-1]!==10)throw Error('receipt_incomplete');
  const lines=b.toString('utf8').slice(0,-1).split('\n');
  if(s.size>n&&lines.length===1)throw Error('receipt_over_budget');
  return JSON.parse(lines.at(-1));
 }finally{fs.closeSync(fd);}
}
function checkedSnapshot(root,now){
 const receipt=latestReceipt(root),at=Date.parse(now),started=Date.parse(receipt.started_at),finished=Date.parse(receipt.finished_at);
 if(receipt.schema!=='evercraft.systemia-radar.run-receipt.v1'||receipt.status!=='pass'||receipt.publication_authority!==false||
    !Number.isFinite(started)||!Number.isFinite(finished)||finished<started||finished>at||at-started>MAX_AGE||
    !['pass','partial'].includes(receipt.editorial_discovery?.status)||
    receipt.editorial_source_capture?.status!=='evaluated'||receipt.editorial_research?.status!=='evaluated'||
    receipt.editorial_review_nominations?.status!=='evaluated')throw Error('no_current_completed_editorial_cycle');
 const discovery=readJson(path.join(root,'editorial-discovery.json'),2*1024*1024);
 const capture=readJson(path.join(root,'editorial-source-capture.json'),160*1024*1024);
 const research=readJson(path.join(root,'editorial-research-packets.json'),1024*1024);
 const nominations=readJson(path.join(root,'editorial-review-nominations.json'),128*1024);
 if([discovery,capture,research,nominations].some(x=>x.observed_at!==receipt.started_at||x.publication_authority!==false)||
    discovery.schema!=='evercraft.gravity.editorial-discovery.v1'||!Array.isArray(discovery.leads)||discovery.leads.length>1800||
    hash(prepareEditorialResearch({capture,leads:discovery.leads,now:receipt.started_at}))!==hash(research)||
    hash(nominateEditorialReview({research,now:receipt.started_at}))!==hash(nominations)||
    receipt.editorial_research.ready_for_review!==research.packets.length||
    receipt.editorial_review_nominations.nominated!==nominations.nominated||
    receipt.editorial_review_nominations.nomination_sha256!==hash(nominations)||
    hash(latestReceipt(root))!==hash(receipt))throw Error('editorial_snapshot_mismatch');
 return {receipt,nominations,research};
}
function candidate(n,now){
 const state=createGoalState({goalKey:n.goal_key,missionKey:n.mission_key,objective:'Independently review one exact Gravity research revision.',
  successCondition:'Independent claim review with evidence references, event date, contradictions and uncertainty; no publication.',
  contextRefs:['gravity:'+n.packet_id,'sha256:'+n.packet_sha256,'sha256:'+n.source_capture_sha256],now});
 const goal=admitGoalPlan({state,now,plan:[{work_key:n.work_key,dedupe_key:n.dedupe_key,
  title:'Review exact Gravity source evidence',work_type:'gravity_independent_claim_review',provider_key:'towi-systemia-research',
  assigned_agents:['systemia','towi'],human_gate_required:true}]});
 goal.gravity_source_binding={packet_id:n.packet_id,packet_sha256:n.packet_sha256,source_capture_sha256:n.source_capture_sha256,source_published_at:n.source_published_at};
 if(goal.status!=='waiting'||goal.next_work_keys.length||goal.tasks[0].attempt!==0)throw Error('goal_not_held');
 return goal;
}
function sameGoal(old,goal){
 const a=old.tasks?.[0],b=goal.tasks[0];
 return old.goal_key===goal.goal_key&&old.mission_key===goal.mission_key&&old.revision>=2&&
  hash(old.gravity_source_binding)===hash(goal.gravity_source_binding)&&old.tasks?.length===1&&
  a.work_key===b.work_key&&a.dedupe_key===b.dedupe_key&&a.work_type===b.work_type&&a.provider_key===b.provider_key&&a.human_gate_required===true;
}
export async function admitGravityResearchGoals({radarStateDir,canonicalGoalDir,maxNewGoals=0,now=new Date().toISOString()}={}){
 if(!Number.isFinite(Date.parse(now))||!Number.isSafeInteger(maxNewGoals)||maxNewGoals<0||maxNewGoals>3)throw Error('bounded_owner_capacity_required');
 const root=privateRoot(radarStateDir),goals=privateRoot(canonicalGoalDir);
 if(root===goals||root.startsWith(goals+path.sep)||goals.startsWith(root+path.sep))throw Error('separate_canonical_goal_root_required');
 const {receipt,nominations}=checkedSnapshot(root,now);
 let created=0,existing=0,held=0,deferred=0;
 const rows=[];
 for(const n of nominations.nominations){
  const goal=candidate(n,now),file=path.join(goals,goal.goal_key+'.goal.json');
  try{
   // Repeated nominations never rewrite admitted state or in-flight attempts.
   const prior=readJson(file,256*1024);
   if(!sameGoal(prior,goal))throw Error('goal_identity_conflict');
   existing++;rows.push({goal_key:goal.goal_key,status:'existing_preserved'});continue;
  }catch(e){if(e.code!=='ENOENT'){held++;rows.push({goal_key:goal.goal_key,status:'existing_goal_held'});continue;}}
  if(created>=maxNewGoals){deferred++;continue;}
  try{
   if(hash(latestReceipt(root))!==hash(receipt))throw Error('cycle_changed');
   await createGoalStateFile(file,goal,{now});
   const stored=await readGoalState(file);
   if(!sameGoal(stored,goal))throw Error('goal_readback_mismatch');
   created++;rows.push({goal_key:goal.goal_key,status:'stored_waiting_signed_gate'});
  }catch{held++;rows.push({goal_key:goal.goal_key,status:'admission_conflict_or_hold'});}
 }
 return {schema:'evercraft.gravity.goal-admission-receipt.v1',observed_at:now,created,existing,held,deferred,rows,
  workers_dispatched:0,execution_authorized:false,publication_authority:false,new_scheduler:false};
}


// Owner-runtime readback for the exact currently admitted research revision.
// This is a data integrity check, not claim verification.
export function readCurrentGravityResearch({radarStateDir,canonicalGoalDir,goalKey,now=new Date().toISOString()}={}){
 if(!/^gravity-research-[a-f0-9]{64}$/.test(goalKey||''))throw Error('gravity_goal_key_invalid');
 const root=privateRoot(radarStateDir),goals=privateRoot(canonicalGoalDir);
 if(root===goals||root.startsWith(goals+path.sep)||goals.startsWith(root+path.sep))throw Error('separate_canonical_goal_root_required');
 const {receipt,nominations,research}=checkedSnapshot(root,now);
 const n=nominations.nominations.find(x=>x.goal_key===goalKey);
 if(!n)throw Error('goal_source_not_current');
 const packet=research.packets.find(x=>x.packet_id===n.packet_id);
 const file=path.join(goals,goalKey+'.goal.json');
 const state=readJson(file,256*1024);
 if(!sameGoal(state,candidate(n,now))||!packet||hash(packet)!==n.packet_sha256)throw Error('goal_source_binding_mismatch');
 return {file,state,packet,nomination:n,cycle_started_at:receipt.started_at};
}
