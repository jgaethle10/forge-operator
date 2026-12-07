import test from 'node:test';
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
 assert.equal(reconcileResearchExport({...v,coverage_complete:false},now).missions,null);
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

test('partial recovery never claims complete coverage or promotes candidates',()=>{
 const candidate={mission_id:m.mission_id,admission_state:'discovered'};
 const partial={...v,scope:'recovered_rd',coverage_complete:false,missions:[candidate]};
 assert.equal(reconcileResearchExport(partial,now).missions,null);
 const report=reconcileResearchExport(partial,now,null,{allowPartial:true});
 assert.equal(report.status,'partial_coverage_review_required');
 assert.equal(report.coverage_verified,false);
 assert.equal(report.coverage_reported_complete,false);
 assert.equal(report.counts.reported_admitted,0);
 assert.equal(report.counts.reported_nonadmitted,1);
 assert.equal(report.counts.priority_missing,1);
 assert.equal(report.execution_authorized,false);
 assert.equal(report.verified_research_artifacts,0);
 assert.deepEqual(report.missions,[]);
 assert.equal(reconcileResearchExport({...partial,coverage_complete:true},now,null,{allowPartial:true}).missions,null);
 assert.equal(reconcileResearchExport({...partial,scope:'all_rd'},now,null,{allowPartial:true}).missions,null);
});
test('explicit owner binding observes separate private stores from an unchanged shared workspace',t=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'rd-binding-'));t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
 const root=path.join(temp,'repo'),stateRoot=path.join(temp,'state'),shared=path.join(stateRoot,'workspace');
 const outDir=path.join(shared,'company'),dir=path.join(stateRoot,'authority','continuity'),goals=path.join(stateRoot,'authority','goals');
 for(const p of [root,stateRoot,shared,outDir,path.dirname(dir),dir,goals])fs.mkdirSync(p,{mode:p===shared?0o750:0o700});
 fs.chmodSync(shared,0o750);
 const opts={root,stateRoot,outDir,now,enabled:false};
 const marker=path.join(outDir,'rd-continuity-binding.json'),exportPath=path.join(dir,'mission-export.json'),goalPath=path.join(goals,'goal-a.json');
 const binding={schema:'evercraft.owner.rd-continuity-binding.v1',observation_only:true,export_dir:'authority/continuity',goal_root:'authority/goals'};
 const write=(p,x)=>fs.writeFileSync(p,JSON.stringify(x),{mode:0o600});
 const partial={...v,scope:'recovered_rd',coverage_complete:false,missions:[{...bound,goal_binding:{...bound.goal_binding,state_relpath:'goal-a.json'}}]};
 write(exportPath,partial);write(goalPath,goal);
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'not_configured'});
 write(marker,binding);
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'private_partial_review'});
 const report=()=>JSON.parse(fs.readFileSync(path.join(dir,'latest.json'),'utf8'));
 assert.equal(report().counts.goal_checkpoints_matched,1);
 assert.equal(report().coverage_verified,false);
 assert.equal(report().status,'partial_coverage_review_required');
 assert.equal(fs.statSync(shared).mode&0o777,0o750);
 assert.equal(fs.statSync(path.join(dir,'latest.json')).mode&0o777,0o600);
 assert.doesNotMatch(JSON.stringify(runPrivateResearchContinuity(opts)),/SECRET_|PRIVATE_FIXTURE|authority|goal-a/);
 // Pending work must not be upgraded to a completed receipt.
 write(goalPath,{...goal,tasks:[{...completedTask,status:'pending',receipt_refs:[]}]});
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'private_partial_review'});
 assert.equal(report().counts.goal_checkpoints_matched,0);
 write(exportPath,{...partial,exported_at:'2026-11-24T12:00:00Z'});
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'held'});
 write(exportPath,partial);
 fs.chmodSync(marker,0o644);
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'held'});
 fs.chmodSync(marker,0o600);
 write(marker,{...binding,goal_root:'../outside'});
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'held'});
 write(marker,{...binding,goal_root:'workspace/company'});
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'held'});
 fs.symlinkSync(goals,path.join(stateRoot,'linked-goals'));
 write(marker,{...binding,goal_root:'linked-goals'});
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'held'});
 write(marker,binding);
 fs.chmodSync(path.dirname(dir),0o770);
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'held'});
});
