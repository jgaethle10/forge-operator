// Owner-private, read-only continuity reconciliation. No new mission authority.
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes,createHash} from 'node:crypto';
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
export function reconcileResearchExport(value,now=new Date(),readGoal=null){
  const clock=+new Date(now), age=clock-Date.parse(value?.exported_at);
  if(!Number.isFinite(clock)||!Number.isFinite(age)||age<0||age>900000)
    return hold('stale_or_missing_export');
  // An explicitly partial recovery inventory is never considered all-R&D coverage.
  const complete=value?.scope==='all_rd'&&value?.coverage_complete===true;
  const partial=value?.scope==='recovered_subset'&&value?.coverage_complete===false;
  if(value?.schema!=='evercraft.systemia.rd-continuity-export.v1'||
    !(complete||partial) ||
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
  if(!rows.length)return hold('no_admitted_rows_unverified');
  const priorityMissing=[...priority].filter(id=>!value.missions.some(m=>m.mission_id===id&&m.admission_state==='admitted')).length;
  rows.sort((a,b)=>Number(b.priority)-Number(a.priority)||a.mission_ref.localeCompare(b.mission_ref));
  const attention=rows.filter(r=>r.problems.length).length;
  return {...base,status:partial?'partial_review_required':attention||priorityMissing?'review_required':'reported_receipts_reconciled',
    reported_scope:value.scope,reported_coverage_complete:complete,
    coverage_verified:false,source_authority:'owner_export_reported_not_independently_verified',
    observed_at:new Date(now).toISOString(),exported_at:value.exported_at,
    counts:{reported_rows:value.missions.length,reported_admitted:rows.length,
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
function readPrivateBytes(p){
  privateStat(p,false);
  const fd=fs.openSync(p,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try{
    const s=fs.fstatSync(fd);
    if(!s.isFile()||s.uid!==process.getuid()||(s.mode&0o077)||s.nlink!==1||s.size>2_000_000)
      throw Error('private_export_invalid');
    const b=Buffer.alloc(s.size+1);const n=fs.readSync(fd,b,0,b.length,0);
    if(n!==s.size)throw Error('private_export_changed');
    return b.subarray(0,n);
  }finally{fs.closeSync(fd);}
}
const readBounded=p=>JSON.parse(readPrivateBytes(p).toString('utf8'));
const sha=b=>'sha256:'+createHash('sha256').update(b).digest('hex');
const sealed=o=>{
  if(!o||typeof o!=='object'||Array.isArray(o))return false;
  const {receipt_hash,...body}=o;
  return receipt_hash===sha(JSON.stringify(body));
};
function privateChild(parent,rel,prefix){
  if(typeof rel!=='string')throw Error('relative_path_required');
  const parts=rel.split('/');
  if(parts.length<2||parts.length>12||parts[0]!==prefix||
     parts.some(part=>!(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,100}$/).test(part)))
    throw Error('private_child_path_invalid');
  let current=parent;
  for(const component of parts.slice(0,-1)){
    current=path.join(current,component);privateStat(current,true);
  }
  const file=path.join(current,parts.at(-1));
  if(fs.realpathSync(file)!==file)throw Error('private_child_alias');
  return file;
}
const one=(rows,pred)=>{
  const found=rows.filter(pred);
  if(found.length!==1)throw Error('local_record_missing_or_duplicate');
  return found[0];
};
// No crawler or new authority ledger. Resolve only explicit, owner-supplied
// crosswalks against the existing Intake Fabric and durable goal checkpoints.
// Receipt hashes are local integrity checks, not cryptographic owner signatures.
export function buildRecoveredResearchExport(parent,manifest,now=new Date()){
  if(manifest?.schema!=='evercraft.systemia.rd-recovered-bindings.v1'||
     manifest.coverage_complete!==false||!Array.isArray(manifest.bindings)||
     !manifest.bindings.length||manifest.bindings.length>200)
    throw Error('invalid_recovery_bindings');
  const ledger=name=>readPrivateBytes(privateChild(parent,'intake/'+name,'intake'))
    .toString('utf8').split('\n').filter(Boolean).map(JSON.parse);
  const candidates=ledger('candidates.jsonl'),decisions=ledger('admission-decisions.jsonl');
  const ids=new Set(),missions=[],priority_mission_ids=[];
  for(const b of manifest.bindings){
    if(!str(b?.mission_id)||ids.has(b.mission_id)||!str(b.owner)||
       !str(b.goal_key)||!str(b.work_key)||!str(b.state_relpath)||
       !str(b.admission_packet_relpath)||typeof b.priority!=='boolean'||
       !str(b.next_action?.description)||!Number.isFinite(Date.parse(b.next_action?.due_at))||
       !Number.isFinite(b.receipt_sla_seconds)||b.receipt_sla_seconds<300||b.receipt_sla_seconds>90*86400)
      throw Error('invalid_recovery_binding');
    ids.add(b.mission_id);
    const pRaw=readPrivateBytes(privateChild(parent,b.admission_packet_relpath,'evidence'));
    const p=JSON.parse(pRaw.toString('utf8'));
    const c=one(candidates,x=>x.candidate_id===p.candidate_id);
    const d=one(decisions,x=>x.candidate_id===p.candidate_id);
    // A recovery packet cannot substitute for actual acceptance in the local ledger.
    if(![p,c,d].every(x=>sealed(x)&&x.execution_authority_granted===false&&x.external_side_effects_authorized===false)||
       p.schema!=='evercraft.intake.systemia-admission-packet.v1'||
       c.schema!=='evercraft.intake.mission-candidate.v1'||c.quarantine_required!==false||
       d.schema!=='evercraft.intake.admission-decision.v1'||d.decision!=='accept'||
       d.mission_ref!==b.mission_id||p.mission_ref!==b.mission_id||
       p.admission_decision_receipt!==d.receipt_hash||p.content_fingerprint!==c.content_fingerprint||
       p.admission_evidence_ref!==d.evidence_ref)
      throw Error('local_admission_link_invalid');
    const goal=readBounded(privateChild(parent,b.state_relpath,'goals'));
    if(goal.schema!=='evercraft.goal.state.v1'||goal.mission_key!==b.mission_id||
       goal.goal_key!==b.goal_key||!Number.isSafeInteger(goal.revision)||goal.revision<1||
       !Array.isArray(goal.tasks)||goal.tasks.length>2000||
       !Array.isArray(goal.context_refs)||!goal.context_refs.includes(sha(pRaw)))
      throw Error('local_goal_link_invalid');
    const task=one(goal.tasks,t=>t.work_key===b.work_key);
    if(task.mission_key!==b.mission_id||task.goal_key!==b.goal_key)
      throw Error('local_task_link_invalid');
    const receipt=task.status==='complete'&&task.last_result==='complete'&&
      Number.isSafeInteger(task.attempt)&&task.attempt>0&&!task.recovery_hold&&
      Array.isArray(task.receipt_refs)&&task.receipt_refs.length===1&&str(task.receipt_refs[0])&&
      Number.isFinite(Date.parse(task.updated_at))&&Date.parse(task.updated_at)<=+new Date(now)
      ?{ref:task.receipt_refs[0],observed_at:task.updated_at}:null;
    missions.push({mission_id:b.mission_id,admission_state:'admitted',
      disposition:task.human_gate_unresolved||task.recovery_hold?'blocked_needs_human':'active',
      owner:b.owner,next_action:b.next_action,receipt_sla_seconds:b.receipt_sla_seconds,
      last_work_receipt:receipt,
      goal_binding:{goal_key:b.goal_key,work_key:b.work_key,state_relpath:b.state_relpath}});
    if(b.priority)priority_mission_ids.push(b.mission_id);
  }
  if(!priority_mission_ids.length)throw Error('priority_binding_required');
  return {schema:'evercraft.systemia.rd-continuity-export.v1',scope:'recovered_subset',
    coverage_complete:false,exported_at:new Date(now).toISOString(),priority_mission_ids,missions};
}
export function runPrivateResearchContinuity({enabled=false,root,outDir,privateStateRoot=null,now=new Date()}={}){
  if(!enabled)return {status:'not_configured'};
  try{
    const repo=fs.realpathSync(root), company=path.resolve(outDir);
    const requested=privateStateRoot===null?path.dirname(company):privateStateRoot;
    // Explicit owner-local configuration only, never a path read from an export.
    if(typeof requested!=='string'||!path.isAbsolute(requested)||path.normalize(requested)!==requested)
      return {status:'held'};
    const parent=fs.realpathSync(requested);
    if(privateStateRoot!==null&&parent!==requested)return {status:'held'};
    const dir=path.join(parent,'kaidance-rd-continuity');
    if(parent===repo||parent.startsWith(repo+path.sep)||parent===company||
       parent.startsWith(company+path.sep)||dir===company||company.startsWith(dir+path.sep)||
       dir===repo||dir.startsWith(repo+path.sep)||repo.startsWith(dir+path.sep))
      return {status:'held'};
    privateStat(parent,true);
    privateStat(dir,true);
    if(fs.realpathSync(dir)!==dir)return {status:'held'};
    let result;
    try{
      const bindingFile=path.join(dir,'recovered-bindings.json');
      // With an explicit private root, a configured recovery manifest takes precedence;
      // malformed or unsafe recovery input fails closed, never falls back to another source.
      const value=privateStateRoot!==null&&fs.existsSync(bindingFile)?
        buildRecoveredResearchExport(parent,readBounded(bindingFile),now):
        readBounded(path.join(dir,'mission-export.json'));
      result=reconcileResearchExport(value,now,binding=>{
      // Explicit owner crosswalk only; never crawl a private filesystem.
      if(!str(binding?.goal_key)||!str(binding?.work_key)||!str(binding?.state_relpath))
        throw Error('goal_binding_invalid');
      const parts=binding.state_relpath.split('/');
      if(parts.length<2||parts.length>12||parts.some(part=>!(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,100}$/).test(part))||
         !parts.at(-1).endsWith('.json')||parts[0]==='kaidance-rd-continuity')
        throw Error('goal_path_invalid');
      let current=parent;
      for(const component of parts.slice(0,-1)){
        current=path.join(current,component);privateStat(current,true);
      }
      const file=path.join(current,parts.at(-1));
      if(fs.realpathSync(file)!==file)throw Error('goal_path_invalid');
      return readBounded(file);
    })}
    catch{result=hold('export_unavailable_or_invalid')}
    const file=path.join(dir,'latest.json');
    if(fs.existsSync(file))privateStat(file,false);
    const temp=path.join(dir,'.latest-'+randomBytes(12).toString('hex'));
    try{fs.writeFileSync(temp,JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
      fs.renameSync(temp,file);}
    finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}
    // No counts, identifiers, receipt refs, reasons or file paths escape private state.
    return {status:result.status==='partial_review_required'?'private_partial_reconciled':
      result.missions?'private_reconciled':'held'};
  }catch{return {status:'held'}}
}
