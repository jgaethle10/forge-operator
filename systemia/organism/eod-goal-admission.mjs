// Owner-side admission only. Reuses the canonical goal store; no second queue,
// scheduler, worker execution, publication, or approval creation.
import fs from 'node:fs';
import path from 'node:path';
import {createGoalState,admitGoalPlan} from './goal-runtime.mjs';
import {createGoalStateFile} from './goal-store.mjs';
import {planEodClose} from './kaidance-company-heartbeat-eod.mjs';

const mission='evercraft-one-company-heartbeat-2026-11';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function privateRoot(root){
 if(typeof root!=='string'||!path.isAbsolute(root)||path.resolve(root)!==root||root===path.parse(root).root||fs.realpathSync(root)!==root)throw Error('private_goal_root_required');
 const s=fs.lstatSync(root);
 if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid()||(s.mode&0o077))throw Error('private_goal_root_required');
 return root;
}
function closedDate(date,now){
 if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('invalid_report_date');
 const at=new Date(date+'T00:00:00Z');
 if(!Number.isFinite(at.getTime())||at.toISOString().slice(0,10)!==date)throw Error('invalid_report_date');
 // Noon UTC the following day is after Pacific midnight in either DST season.
 const reviewTime=new Date(at.getTime()+36*3600000);
 const candidate=planEodClose({now:reviewTime,enabled:true}).candidates[0];
 if(!candidate||candidate.report_date!==date||Date.parse(candidate.window_end_utc)>Date.parse(now))throw Error('report_date_not_closed_or_before_cutover');
 return candidate;
}
function build(candidate,now){
 const date=candidate.report_date,goalKey='evercraft-eod-'+date;
 const binding={report_date:date,window_start_utc:candidate.window_start_utc,window_end_utc:candidate.window_end_utc,time_zone:candidate.time_zone,destination:'harbor',publication_target:'evercraft-company-facebook-only'};
 const state=createGoalState({goalKey,missionKey:mission,objective:'Reconcile and prepare the exact closed Pacific daily report.',
  successCondition:'Existing date package and provider receipt reconciled; if missing, evidence-backed report and approved assets prepared for separately authorized Harbor delivery.',
  contextRefs:['eod:'+date,candidate.window_start_utc,candidate.window_end_utc],now});
 const goal=admitGoalPlan({state,now,plan:[{work_key:'reconcile-and-prepare-eod',dedupe_key:candidate.dedupe_key,title:'Reconcile existing package and publication before preparing EOD',work_type:'eod_reconcile_and_prepare',provider_key:'systemia',assigned_agents:['systemia'],human_gate_required:true}]});
 goal.eod_date_binding=binding;
 if(goal.status!=='waiting'||goal.next_work_keys.length||goal.tasks[0].attempt!==0)throw Error('goal_not_held');
 return goal;
}
function readPrivate(file){
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const s=fs.fstatSync(fd);
  if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid()||(s.mode&0o077)||s.size>256*1024)throw Error('private_goal_file_required');
  const raw=fs.readFileSync(fd);
  if(raw.length>256*1024)throw Error('goal_over_budget');
  return JSON.parse(raw.toString('utf8'));
 }finally{fs.closeSync(fd);}
}
function matches(old,goal){
 const a=old.tasks?.[0],b=goal.tasks[0];
 return old.schema===goal.schema&&old.goal_key===goal.goal_key&&old.mission_key===goal.mission_key&&Number.isSafeInteger(old.revision)&&old.revision>=2&&
  same(old.eod_date_binding,goal.eod_date_binding)&&old.tasks?.length===1&&a?.work_key===b.work_key&&a.dedupe_key===b.dedupe_key&&a.work_type===b.work_type&&a.provider_key===b.provider_key&&a.human_gate_required===true;
}
// The caller supplies closed dates from existing nominations or explicit
// missed-day review, and an existing canonical owner-controlled goal directory.
// Repeating a date never replaces an admitted goal, even if it is in flight.
export async function admitEodGoals({canonicalGoalDir,reportDates=[],maxNewGoals=0,now=new Date().toISOString()}={}){
 if(!Number.isFinite(Date.parse(now))||!Array.isArray(reportDates)||reportDates.length>7||!Number.isSafeInteger(maxNewGoals)||maxNewGoals<0||maxNewGoals>7)throw Error('bounded_owner_capacity_required');
 const root=privateRoot(canonicalGoalDir);
 const candidates=[...new Set(reportDates)].sort().map(date=>closedDate(date,now));
 let created=0,existing=0,held=0,deferred=0;
 const rows=[];
 for(const candidate of candidates){
  const goal=build(candidate,now),file=path.join(root,goal.goal_key+'.goal.json');
  try{
   const prior=readPrivate(file);
   if(!matches(prior,goal))throw Error('goal_identity_conflict');
   existing++;rows.push({report_date:candidate.report_date,goal_key:goal.goal_key,status:'existing_preserved'});continue;
  }catch(e){
   if(e.code!=='ENOENT'){held++;rows.push({report_date:candidate.report_date,goal_key:goal.goal_key,status:'existing_goal_held'});continue;}
  }
  if(created>=maxNewGoals){deferred++;rows.push({report_date:candidate.report_date,goal_key:goal.goal_key,status:'deferred_capacity'});continue;}
  try{
   await createGoalStateFile(file,goal,{now});
   const stored=readPrivate(file);
   if(!matches(stored,goal))throw Error('goal_readback_mismatch');
   created++;rows.push({report_date:candidate.report_date,goal_key:goal.goal_key,status:'stored_waiting_signed_gate'});
  }catch{held++;rows.push({report_date:candidate.report_date,goal_key:goal.goal_key,status:'admission_conflict_or_hold'});}
 }
 return {schema:'evercraft.eod.goal-admission-receipt.v1',observed_at:now,created,existing,held,deferred,rows,workers_dispatched:0,execution_authorized:false,publication_authority:false,new_scheduler:false};
}

// Existing heartbeat sub-lane. Reconstruct missing closed dates from the
// canonical store itself, never from the previous tick's transient queue.
// Bounded to one year from the native cutover; longer history needs an
// explicit owner reconciliation rather than silently forgetting old dates.
export async function runEodAdmissionTick({enabled=false,githubActions=false,canonicalGoalDir='',companyOutDir='',companyTick,companyDuplicate=false,maxNewGoals=0,now=new Date().toISOString()}={}){
 const base={schema:'evercraft.eod.admission-tick.v1',created:0,existing:0,held:0,deferred:0,workers_dispatched:0,publication_authority:false,new_scheduler:false};
 if(enabled!==true||githubActions===true)return {...base,status:'not_admitted'};
 if(companyDuplicate===true)return {...base,status:'duplicate_tick_deferred'};
 const at=Date.parse(now);
 if(!Number.isFinite(at)||!Number.isSafeInteger(companyTick)||companyTick!==Math.floor(at/300000)||
    !Number.isSafeInteger(maxNewGoals)||maxNewGoals<0||maxNewGoals>7)return {...base,status:'held_tick_or_capacity'};
 try{
  const root=privateRoot(canonicalGoalDir);
  if(typeof companyOutDir!=='string'||!companyOutDir)throw Error('company_output_required');
  const out=fs.realpathSync(path.resolve(companyOutDir));
  if(root===out||root.startsWith(out+path.sep)||out.startsWith(root+path.sep))throw Error('separate_canonical_goal_root_required');
  // Require the already committed company watermark. A duplicate tick does
  // not allocate additional capacity; missing dates reconcile on the next tick.
  const watermark=readPrivate(path.join(out,'state.json'));
  if(watermark.tick!==companyTick)throw Error('company_watermark_mismatch');
  const latest=planEodClose({now,enabled:true}).closed_through;
  if(!latest)return {...base,status:'before_native_cutover'};
  const first='2026-12-16', start=Date.parse(first+'T00:00:00Z'), end=Date.parse(latest+'T00:00:00Z');
  const count=Math.floor((end-start)/86400000)+1;
  if(count<1||count>366)return {...base,status:'held_backlog_scan_bound'};
  let existing=0,held=0;
  const missing=[];
  for(let i=0;i<count;i++){
   const date=new Date(start+i*86400000).toISOString().slice(0,10);
   const goal=build(closedDate(date,now),now);
   try{
    const old=readPrivate(path.join(root,goal.goal_key+'.goal.json'));
    if(!matches(old,goal))throw Error('goal_identity_conflict');
    existing++;
   }catch(e){if(e.code==='ENOENT')missing.push(date);else held++;}
  }
  const result=await admitEodGoals({canonicalGoalDir:root,reportDates:missing.slice(0,7),maxNewGoals,now});
  return {...base,status:'reconciled',closed_through:latest,scanned:count,created:result.created,existing:existing+result.existing,held:held+result.held,deferred:result.deferred+Math.max(0,missing.length-7)};
 }catch{return {...base,status:'held_private_binding_or_state'};}
}
