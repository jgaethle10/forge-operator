// Owner-private, read-only continuity reconciliation. No new mission authority.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {randomBytes} from 'node:crypto';
import {inspectMissionContinuity} from './mission-continuity-readonly.mjs';

const base={execution_authorized:false,publication_authorized:false,
  worker_launches:0,physical_experiments:0,verified_research_artifacts:0};
const hold=(status)=>({...base,status,coverage_verified:false,missions:null});
const str=(x)=>typeof x==='string'&&x.trim().length>0&&x.length<=240;
// Match the owner's reported completed-work receipt to the existing durable
// Systemia goal-state format. A matched checkpoint is not independent artifact proof.
export function matchGoalReceipt(m,state,now=new Date()){
  const binding=m?.goal_binding, receipt=m?.last_work_receipt;
  if(!binding)return 'goal_binding_missing';
  if(!state||state.schema!=='evercraft.goal.state.v1'||
     state.mission_key!==m.mission_id||state.goal_key!==binding.goal_key||
     !Number.isSafeInteger(state.revision)||state.revision<2||
     !Array.isArray(state.tasks)||state.tasks.length>2000)
    return 'goal_state_mismatch';
  const matches=state.tasks.filter(t=>t?.work_key===binding.work_key);
  if(matches.length!==1)return 'goal_task_missing_or_duplicate';
  const task=matches[0], observed=Date.parse(receipt?.observed_at);
  if(task.mission_key!==m.mission_id||task.goal_key!==binding.goal_key||
     task.status!=='complete'||task.last_result!=='complete'||
     !Number.isSafeInteger(task.attempt)||task.attempt<1||
     task.recovery_hold||!str(receipt?.ref)||
     !Array.isArray(task.receipt_refs)||!task.receipt_refs.includes(receipt.ref)||
     !Number.isFinite(observed)||observed>+new Date(now)||
     Date.parse(task.updated_at)!==observed)
    return 'completed_work_receipt_not_matched';
  return 'completed_work_checkpoint_matched';
}
export function reconcileResearchExport(value,now=new Date(),readGoal=null,{allowPartial=false}={}){
  const clock=+new Date(now), age=clock-Date.parse(value?.exported_at);
  if(!Number.isFinite(clock)||!Number.isFinite(age)||age<0||age>900000)
    return hold('stale_or_missing_export');
  const partial=allowPartial===true&&value?.scope==='recovered_rd'&&value.coverage_complete===false;
  const complete=value?.scope==='all_rd'&&value.coverage_complete===true;
  if(value?.schema!=='evercraft.systemia.rd-continuity-export.v1'||
    (!complete&&!partial) ||
    !Array.isArray(value.missions)||value.missions.length>2000||
    !Array.isArray(value.priority_mission_ids)||!value.priority_mission_ids.length||
    value.priority_mission_ids.length>200||!value.priority_mission_ids.every(str))
    return hold('invalid_or_partial_export');
  const ids=new Set(), priority=new Set(value.priority_mission_ids), rows=[];
  if(priority.size!==value.priority_mission_ids.length)return hold('duplicate_priority');
  for(const m of value.missions){
    if(!m||!str(m.mission_id)||ids.has(m.mission_id)||
       !['admitted','proposed','discovered','rejected'].includes(m.admission_state))
      return hold('invalid_or_duplicate_mission');
    ids.add(m.mission_id);
    if(m.admission_state!=='admitted')continue;
    if(!['active','paused','terminal','blocked_needs_human'].includes(m.disposition)||
       !Number.isFinite(m.receipt_sla_seconds)||m.receipt_sla_seconds<300||
       m.receipt_sla_seconds>90*86400)
      return hold('invalid_mission_contract');
    const result=inspectMissionContinuity({missions:[{...m,visibility:'internal_only'}],
      now,staleAfterDays:m.receipt_sla_seconds/86400});
    let goalReadback='goal_binding_missing';
    if(m.goal_binding){
      try{goalReadback=readGoal?matchGoalReceipt(m,readGoal(m.goal_binding),now):'goal_reader_unavailable'}
      catch{goalReadback='goal_read_failed'}
    }
    const row=result.missions[0], needsReadback=!['paused','terminal'].includes(row.disposition);
    if(needsReadback&&goalReadback!=='completed_work_checkpoint_matched'){
      row.problems=[...row.problems,'goal_receipt_readback_unverified'].sort();
      row.status='needs_attention';
    }
    rows.push({...row,goal_readback:goalReadback,priority:priority.has(m.mission_id)});
  }
  if(!rows.length&&!partial)return hold('no_admitted_rows_unverified');
  const priorityMissing=[...priority].filter(id=>!value.missions.some(m=>m.mission_id===id&&m.admission_state==='admitted')).length;
  rows.sort((a,b)=>Number(b.priority)-Number(a.priority)||a.mission_ref.localeCompare(b.mission_ref));
  const attention=rows.filter(r=>r.problems.length).length;
  return {...base,status:partial?'partial_coverage_review_required':attention||priorityMissing?'review_required':'reported_receipts_reconciled',
    coverage_reported_complete:complete,coverage_verified:false,source_authority:'owner_export_reported_not_independently_verified',
    observed_at:new Date(now).toISOString(),exported_at:value.exported_at,
    counts:{reported_rows:value.missions.length,reported_admitted:rows.length,reported_nonadmitted:value.missions.length-rows.length,
      attention,priority_missing:priorityMissing,
      goal_checkpoints_matched:rows.filter(r=>r.goal_readback==='completed_work_checkpoint_matched').length},
    missions:rows};
}
function privateStat(p,isDir){
  const s=fs.lstatSync(p);
  if(s.isSymbolicLink()||(isDir?!s.isDirectory():!s.isFile())||
     typeof process.getuid!=='function'||s.uid!==process.getuid()||
     (s.mode&0o077)!==0)throw Error('private_path_required');
  return s;
}
function readBounded(p){
  privateStat(p,false);
  const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{
    const s=fs.fstatSync(fd);
    if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.nlink!==1||s.size>2_000_000)
      throw Error('private_export_invalid');
    const b=Buffer.alloc(s.size+1);const n=fs.readSync(fd,b,0,b.length,0);
    if(n!==s.size)throw Error('private_export_changed');
    return JSON.parse(b.subarray(0,n).toString('utf8'));
  }finally{fs.closeSync(fd);}
}
// Explicit owner-local paths only. A shared supervisor workspace can be 0750;
 // neither its permissions nor the original goal custody need to change.
const within=(base,p)=>p===base||p.startsWith(base+path.sep);
const components=(rel)=>{
  if(!str(rel))throw Error('relative_path_required');
  const parts=rel.split('/');
  if(parts.length>20||parts.some(p=>!(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,100}$/).test(p)))
    throw Error('relative_path_invalid');
  return parts;
};
function ownerRoot(base,rel,repo){
  const parts=components(rel);
  let current=base;
  for(const part of parts){
    current=path.join(current,part);
    const s=fs.lstatSync(current);
    if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid()||(s.mode&0o022))
      throw Error('unsafe_authority_ancestor');
  }
  privateStat(current,true);
  if(fs.realpathSync(current)!==current||within(repo,current)||within(current,repo))
    throw Error('private_root_invalid');
  return current;
}
function goalReader(goalRoot,dir,binding,explicit){
  if(!str(binding?.goal_key)||!str(binding?.work_key)||!str(binding?.state_relpath))
    throw Error('goal_binding_invalid');
  const parts=components(binding.state_relpath);
  if((!explicit&&parts.length<2)||parts.length>12||!parts.at(-1).endsWith('.json'))
    throw Error('goal_path_invalid');
  let current=goalRoot;
  for(const part of parts.slice(0,-1)){
    current=path.join(current,part);privateStat(current,true);
  }
  const file=path.join(current,parts.at(-1));
  if(within(dir,file)||fs.realpathSync(file)!==file)throw Error('goal_path_invalid');
  return readBounded(file);
}
export function runPrivateResearchContinuity({enabled=false,root,outDir,now=new Date(),
  stateRoot=path.join(os.homedir(),'.local','state','evercraft')}={}){
  try{
    const marker=path.join(path.resolve(outDir),'rd-continuity-binding.json');
    let markerPresent=false;
    try{fs.lstatSync(marker);markerPresent=true}
    catch(e){if(e.code!=='ENOENT')throw e}
    if(!enabled&&!markerPresent)return {status:'not_configured'};
    const repo=fs.realpathSync(root);
    let dir,goalRoot,explicit=false;
    if(markerPresent){
      // Owner-only marker is an observation opt-in, not an execution grant.
      const out=path.resolve(outDir);
      privateStat(out,true);
      if(fs.realpathSync(out)!==out||within(repo,out))throw Error('company_path_invalid');
      const base=path.resolve(stateRoot);
      const s=fs.lstatSync(base);
      if(!s.isDirectory()||s.isSymbolicLink()||s.uid!==process.getuid()||
         (s.mode&0o022)||fs.realpathSync(base)!==base||!within(base,out))
        throw Error('owner_state_root_invalid');
      // Check every component up to the marker's private directory. Group read
      // and traverse on the shared workspace are OK; group writes are not.
      if(ownerRoot(base,path.relative(base,out),repo)!==out)throw Error('company_path_invalid');
      const binding=readBounded(marker);
      if(binding?.schema!=='evercraft.owner.rd-continuity-binding.v1'||binding.observation_only!==true||
         Object.keys(binding).sort().join(',')!=='export_dir,goal_root,observation_only,schema')
        throw Error('binding_invalid');
      dir=ownerRoot(base,binding.export_dir,repo);
      goalRoot=ownerRoot(base,binding.goal_root,repo);
      if(within(out,dir)||within(dir,out)||within(out,goalRoot)||within(goalRoot,out))
        throw Error('binding_overlaps_company');
      explicit=true;
    }else{
      const parent=fs.realpathSync(path.dirname(path.resolve(outDir)));
      dir=path.join(parent,'kaidance-rd-continuity');
      if(dir===path.resolve(outDir)||within(repo,dir))return {status:'held'};
      privateStat(parent,true);privateStat(dir,true);
      if(fs.realpathSync(dir)!==dir)return {status:'held'};
      goalRoot=parent;
    }
    let result;
    try{result=reconcileResearchExport(readBounded(path.join(dir,'mission-export.json')),now,
      binding=>goalReader(goalRoot,dir,binding,explicit),{allowPartial:explicit})}
    catch{result=hold('export_unavailable_or_invalid')}
    const file=path.join(dir,'latest.json');
    if(fs.existsSync(file))privateStat(file,false);
    const temp=path.join(dir,'.latest-'+randomBytes(12).toString('hex'));
    try{fs.writeFileSync(temp,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
      fs.renameSync(temp,file);}
    finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}
    // Only coarse disposition, never identifiers, receipt refs or paths.
    return {status:result.missions?(result.coverage_reported_complete?'private_reconciled':'private_partial_review'):'held'};
  }catch{return {status:'held'}}
}
