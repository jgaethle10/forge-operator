import test from 'node:test';
import {residentChildEnv} from '../systemia/core/resident-supervisor.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {reconcileResearchExport,runPrivateResearchContinuity,matchGoalReceipt} from '../systemia/organism/kaidance-rd-continuity.mjs';
const now=new Date('2026-11-25T12:00:00Z');
const m={mission_id:'PRIVATE_FIXTURE_ALPHA',admission_state:'admitted',visibility:'public',disposition:'active',
 owner:'SECRET_OWNER',receipt_sla_seconds:3600,
 last_work_receipt:{ref:'SECRET_RECEIPT',observed_at:'2026-11-25T11:50:00Z'},
 next_action:{description:'SECRET_ACTION',due_at:'2026-11-25T13:00:00Z'}};
const v={schema:'evercraft.systemia.rd-continuity-export.v1',scope:'all_rd',coverage_complete:true,
 exported_at:now.toISOString(),priority_mission_ids:[m.mission_id],missions:[m]};
test('reported data is not independently verified and raw mission data stays out',()=>{
 const r=reconcileResearchExport(v,now);
 assert.equal(r.status,'review_required');assert.equal(r.coverage_verified,false);
 assert.equal(r.verified_research_artifacts,0);assert.equal(r.execution_authorized,false);
 assert.equal(r.missions[0].priority,true);assert.doesNotMatch(JSON.stringify(r),/PRIVATE_FIXTURE|SECRET_/);
});
test('missing, partial, stale and duplicate inputs never appear healthy',()=>{
 assert.equal(reconcileResearchExport(null,now).missions,null);
 assert.equal(reconcileResearchExport({...v,coverage_complete:false},now).status,'partial_coverage_review_required');
 assert.equal(reconcileResearchExport({...v,coverage_complete:'false'},now).missions,null);
 assert.equal(reconcileResearchExport({...v,exported_at:'2026-11-24T12:00:00Z'},now).missions,null);
 assert.equal(reconcileResearchExport({...v,missions:[m,m]},now).missions,null);
 assert.equal(reconcileResearchExport({...v,missions:[]},now).missions,null);
});
test('per-mission SLA, blocked or paused disposition, and absent priority are truthful',()=>{
 const stale={...m,last_work_receipt:{...m.last_work_receipt,observed_at:'2026-11-25T10:00:00Z'}};
 assert.ok(reconcileResearchExport({...v,missions:[stale]},now).missions[0].problems.includes('work_receipt_stale'));
 const paused={...m,disposition:'paused',disposition_reason:'owner decision'};
 assert.equal(reconcileResearchExport({...v,missions:[paused]},now).counts.attention,0);
 assert.equal(reconcileResearchExport({...v,missions:[{...m,disposition:'blocked_needs_human'}]},now).status,'review_required');
 assert.equal(reconcileResearchExport({...v,priority_mission_ids:['missing']},now).counts.priority_missing,1);
});
test('owner-only filesystem and no private data in public return',t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'rd-fixture-'));t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const root=path.join(temp,'repo'),state=path.join(temp,'state'),outDir=path.join(state,'company'),dir=path.join(state,'kaidance-rd-continuity');
 fs.mkdirSync(root);fs.mkdirSync(state,{mode:0o700});fs.mkdirSync(dir,{mode:0o700});
 const opts={root,outDir,now,enabled:true};
 assert.deepEqual(runPrivateResearchContinuity({...opts,enabled:false}),{status:'not_configured'});
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'held'});
 const file=path.join(dir,'mission-export.json');
 fs.writeFileSync(file,JSON.stringify(v),{mode:0o600});
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'private_reconciled'});
 assert.equal(fs.statSync(path.join(dir,'latest.json')).mode&0o777,0o600);
 fs.chmodSync(file,0o644);assert.deepEqual(runPrivateResearchContinuity(opts),{status:'held'});
 fs.unlinkSync(file);fs.symlinkSync(path.join(dir,'latest.json'),file);
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'held'});
});

const bound={...m,goal_binding:{goal_key:'goal-a',work_key:'work-a',state_relpath:'goals/goal-a.json'}};
const completedTask={mission_key:m.mission_id,goal_key:'goal-a',work_key:'work-a',
 status:'complete',last_result:'complete',attempt:1,receipt_refs:[m.last_work_receipt.ref],
 updated_at:m.last_work_receipt.observed_at};
const goal={schema:'evercraft.goal.state.v1',mission_key:m.mission_id,goal_key:'goal-a',
 revision:4,tasks:[completedTask]};
test('durable goal readback is not equivalent to a heartbeat or artifact proof',()=>{
 assert.equal(matchGoalReceipt(bound,goal,now),'completed_work_checkpoint_matched');
 for(const task of [{...completedTask,status:'executing'}, {...completedTask,receipt_refs:[]},
 {...completedTask,updated_at:now.toISOString()}, {...completedTask,recovery_hold:true}])
  assert.equal(matchGoalReceipt(bound,{...goal,tasks:[task]},now),'completed_work_receipt_not_matched');
 assert.equal(matchGoalReceipt(bound,{...goal,mission_key:'different'},now),'goal_state_mismatch');
 const r=reconcileResearchExport({...v,missions:[bound]},now,()=>goal);
 assert.equal(r.status,'reported_receipts_reconciled');
 assert.equal(r.counts.goal_checkpoints_matched,1);
 assert.equal(r.verified_research_artifacts,0);
});
test('owner private crosswalk matches only explicitly bound goal checkpoint files',t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'rd-goal-fixture-'));t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const root=path.join(temp,'repo'),state=path.join(temp,'state'),outDir=path.join(state,'company'),dir=path.join(state,'kaidance-rd-continuity'),goals=path.join(state,'goals');
 fs.mkdirSync(root);fs.mkdirSync(state,{mode:0o700});fs.mkdirSync(dir,{mode:0o700});fs.mkdirSync(goals,{mode:0o700});
 const exportPath=path.join(dir,'mission-export.json'), goalPath=path.join(goals,'goal-a.json');
 fs.writeFileSync(exportPath,JSON.stringify({...v,missions:[bound]}),{mode:0o600});
 fs.writeFileSync(goalPath,JSON.stringify(goal),{mode:0o600});
 const opts={root,outDir,now,enabled:true};
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'private_reconciled'});
 const report=()=>JSON.parse(fs.readFileSync(path.join(dir,'latest.json'),'utf8'));
 assert.equal(report().counts.goal_checkpoints_matched,1);
 fs.unlinkSync(goalPath);fs.symlinkSync(exportPath,goalPath);
 runPrivateResearchContinuity(opts);
 assert.equal(report().counts.goal_checkpoints_matched,0);
 assert.equal(report().status,'review_required');
});


test('terminal disposition cannot silently bypass founder retirement review',()=>{
 for(const fields of [
   {disposition_reason:'obsolete'},
   {disposition_reason:'milestone completed'},
   {disposition_reason:'caller says founder approved',founder_approval:{approved:true,mission_id:m.mission_id,receipt_ref:'UNVERIFIED'}}
 ]){
   const terminal={...m,disposition:'terminal',...fields};
   const r=reconcileResearchExport({...v,missions:[terminal]},now);
   assert.equal(r.status,'review_required');
   assert.equal(r.counts.attention,1);
   assert.ok(r.missions[0].problems.includes('terminal_retirement_authority_unverified'));
   assert.equal(r.execution_authorized,false);
   assert.doesNotMatch(JSON.stringify(r),/PRIVATE_FIXTURE|UNVERIFIED/);
 }
});


test('temporary pause requires an owned review action and a future reconsideration',()=>{
 const pause={...m,disposition:'paused',disposition_reason:'safety hold'};
 const good=reconcileResearchExport({...v,missions:[pause]},now);
 assert.equal(good.counts.attention,0);
 const cases=[
   [{owner:''},'paused_owner_missing'],
   [{next_action:undefined},'paused_review_action_missing'],
   [{next_action:{description:'review safety',due_at:'invalid'}},'paused_review_due_missing_or_invalid'],
   [{next_action:{description:'review safety',due_at:now.toISOString()}},'paused_review_due'],
   [{next_action:{description:'review safety',due_at:'2026-11-25T11:00:00Z'}},'paused_review_due']
 ];
 for(const [fields,problem] of cases){
   const r=reconcileResearchExport({...v,missions:[{...pause,...fields}]},now);
   assert.equal(r.status,'review_required');
   assert.equal(r.missions[0].disposition,'paused');
   assert.ok(r.missions[0].problems.includes(problem));
   assert.equal(r.execution_authorized,false);
   assert.equal(r.worker_launches,0);
   assert.doesNotMatch(JSON.stringify(r),/PRIVATE_FIXTURE|SECRET_/);
 }
});


test('unadmitted candidates remain visible without goal access or admission',()=>{
 const candidates=['discovered','proposed','rejected'].map(state=>({
   mission_id:'SECRET_CANDIDATE_'+state,admission_state:state,
   visibility:'public',goal_binding:{goal_key:'SECRET_UNADMITTED_GOAL'}
 }));
 let reads=0;
 const read=()=>{reads++;return goal};
 const r=reconcileResearchExport({...v,missions:[bound,...candidates]},now,read);
 assert.equal(r.status,'review_required');
 assert.equal(r.counts.reported_rows,4);
 assert.equal(r.counts.reported_admitted,1);
 assert.equal(r.counts.reported_not_admitted,3);
 assert.equal(r.counts.attention,0);
 assert.deepEqual(r.intake_review.map(x=>x.admission_state).sort(),['discovered','proposed','rejected']);
 assert.ok(r.intake_review.every(x=>x.status==='intake_review_required'&&x.mission_ref.startsWith('private:sha256:')));
 assert.equal(reads,1);
 assert.equal(r.execution_authorized,false);
 assert.equal(r.coverage_verified,false);
 assert.doesNotMatch(JSON.stringify(r),/SECRET_|PRIVATE_FIXTURE/);
 const all=reconcileResearchExport({...v,missions:candidates,priority_mission_ids:[candidates[0].mission_id]},now,read);
 assert.equal(all.status,'no_admitted_rows_unverified');
 assert.equal(all.missions,null);
 assert.equal(all.intake_review.length,3);
 assert.equal(all.intake_review[0].priority,true);
 assert.equal(reads,1);
 assert.equal(reconcileResearchExport({...v,missions:[bound,...candidates,candidates[0]]},now).status,'invalid_or_duplicate_mission');
});

test('partial inventories retain bounded diagnostics but never clear coverage hold',t=>{
 const partial={...v,coverage_complete:false,missions:[bound,{mission_id:'SECRET_PARTIAL_CANDIDATE',admission_state:'discovered'}]};
 const r=reconcileResearchExport(partial,now,()=>goal);
 assert.equal(r.status,'partial_coverage_review_required');
 assert.equal(r.reported_coverage_complete,false);
 assert.equal(r.coverage_verified,false);
 assert.equal(r.counts.reported_admitted,1);
 assert.equal(r.counts.reported_not_admitted,1);
 assert.equal(r.counts.goal_checkpoints_matched,1);
 assert.equal(r.execution_authorized,false);
 assert.equal(r.verified_research_artifacts,0);
 assert.doesNotMatch(JSON.stringify(r),/SECRET_|PRIVATE_FIXTURE/);
 assert.equal(reconcileResearchExport({...partial,missions:[]},now).status,'partial_coverage_review_required');
 assert.equal(reconcileResearchExport({...partial,missions:[bound,bound]},now).status,'invalid_or_duplicate_mission');
 assert.equal(reconcileResearchExport({...partial,exported_at:'2026-11-24T12:00:00Z'},now).missions,null);
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'rd-partial-fixture-'));
 t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const root=path.join(temp,'repo'),state=path.join(temp,'state'),outDir=path.join(state,'company'),dir=path.join(state,'kaidance-rd-continuity');
 fs.mkdirSync(root);fs.mkdirSync(state,{mode:0o700});fs.mkdirSync(dir,{mode:0o700});
 fs.writeFileSync(path.join(dir,'mission-export.json'),JSON.stringify(partial),{mode:0o600});
 assert.deepEqual(runPrivateResearchContinuity({enabled:true,root,outDir,now}),{status:'held'});
 const report=JSON.parse(fs.readFileSync(path.join(dir,'latest.json'),'utf8'));
 assert.equal(report.status,'partial_coverage_review_required');
 assert.equal(report.missions.length,1);
 assert.equal(report.intake_review.length,1);
 assert.equal(fs.statSync(path.join(dir,'latest.json')).mode&0o777,0o600);
});


test('explicit private authority root works beside a shared workspace without changing permissions',t=>{
 const temp=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'rd-authority-')));
 t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const root=path.join(temp,'repo'),shared=path.join(temp,'shared'),outDir=path.join(shared,'company');
 const authorityRoot=path.join(temp,'authority'),dir=path.join(authorityRoot,'kaidance-rd-continuity'),goals=path.join(authorityRoot,'goals');
 fs.mkdirSync(root);fs.mkdirSync(shared,{mode:0o750});fs.chmodSync(shared,0o750);
 fs.mkdirSync(authorityRoot,{mode:0o700});fs.mkdirSync(dir,{mode:0o700});fs.mkdirSync(goals,{mode:0o700});
 fs.writeFileSync(path.join(dir,'mission-export.json'),JSON.stringify({...v,missions:[bound]}),{mode:0o600});
 fs.writeFileSync(path.join(goals,'goal-a.json'),JSON.stringify(goal),{mode:0o600});
 const opts={root,outDir,now,enabled:true};
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'held'});
 assert.deepEqual(runPrivateResearchContinuity({...opts,authorityRoot}),{status:'private_reconciled'});
 const report=JSON.parse(fs.readFileSync(path.join(dir,'latest.json'),'utf8'));
 assert.equal(report.counts.goal_checkpoints_matched,1);
 assert.equal(report.coverage_verified,false);
 assert.equal(report.execution_authorized,false);
 assert.equal(fs.statSync(shared).mode&0o777,0o750);
 assert.equal(fs.existsSync(path.join(shared,'kaidance-rd-continuity')),false);
 const link=path.join(temp,'alias');fs.symlinkSync(authorityRoot,link);
 for(const invalid of [link,path.join(link,'goals'),shared,root,temp,'relative',authorityRoot+'/../authority',path.join(temp,'absent')]){
   assert.deepEqual(runPrivateResearchContinuity({...opts,authorityRoot:invalid}),{status:'held'});
 }
 fs.chmodSync(authorityRoot,0o750);
 assert.deepEqual(runPrivateResearchContinuity({...opts,authorityRoot}),{status:'held'});
 assert.deepEqual(runPrivateResearchContinuity({...opts,authorityRoot,enabled:false}),{status:'not_configured'});
});

test('only the admitted company child receives explicit local private research binding',()=>{
 const flag='SYSTEMIA_KAIDANCE_RD_CONTINUITY_ENABLED',rootKey='SYSTEMIA_KAIDANCE_RD_AUTHORITY_ROOT';
 const inherited={[flag]:'true',[rootKey]:'/untrusted/inherited',KEEP:'yes'};
 const owned={enabled:true,authorityRoot:'/owner/private-state'};
 const company='kaidance-company-heartbeat';
 const clean={KEEP:'yes'};
 assert.deepEqual(residentChildEnv(inherited,company,owned),{...clean,[flag]:'true',[rootKey]:owned.authorityRoot});
 for(const key of ['portfolio-sentinel','mission-publisher','unknown'])
   assert.deepEqual(residentChildEnv(inherited,key,owned),clean);
 for(const config of [null,{...owned,enabled:false},{...owned,enabled:'true'},{...owned,authorityRoot:''},{...owned,authorityRoot:'relative'},{...owned,authorityRoot:'/'},{...owned,authorityRoot:'/owner/../other'}])
   assert.deepEqual(residentChildEnv(inherited,company,config),clean);
 assert.deepEqual(residentChildEnv({...inherited,GITHUB_ACTIONS:'true'},company,owned),{...clean,GITHUB_ACTIONS:'true'});
 assert.equal(inherited[rootKey],'/untrusted/inherited');
});
