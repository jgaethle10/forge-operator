import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {planOwnedCompanyHeartbeat} from '../systemia/compute/kaidance-company-resident-admission.mjs';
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

test('explicit recovery subset stays partial even with a matched completion',()=>{
 const partial={...v,scope:'recovered_subset',coverage_complete:false,missions:[bound]};
 const r=reconcileResearchExport(partial,now,()=>goal);
 assert.equal(r.status,'partial_review_required');
 assert.equal(r.reported_coverage_complete,false);
 assert.equal(r.coverage_verified,false);
 assert.equal(r.counts.goal_checkpoints_matched,1);
 assert.equal(r.verified_research_artifacts,0);
 assert.equal(r.execution_authorized,false);
 assert.equal(reconcileResearchExport({...partial,coverage_complete:true},now).missions,null);
});

test('owner root opt-in is explicit and remains read-only',()=>{
 const original=planOwnedCompanyHeartbeat({enabled:true,workspaceRoot:'/tmp/workspace'});
 assert.equal(original.service_env.SYSTEMIA_KAIDANCE_RD_CONTINUITY_ENABLED,undefined);
 const plan=planOwnedCompanyHeartbeat({enabled:true,workspaceRoot:'/tmp/workspace',privateResearchRoot:'/tmp/authority'});
 assert.equal(plan.service_env.SYSTEMIA_KAIDANCE_RD_CONTINUITY_ENABLED,'true');
 assert.equal(plan.service_env.SYSTEMIA_KAIDANCE_RD_PRIVATE_STATE_ROOT,'/tmp/authority');
 assert.equal(plan.autonomous_research_authorized,false);
 assert.equal(plan.new_scheduler_created,false);
 assert.deepEqual(planOwnedCompanyHeartbeat({enabled:false,privateResearchRoot:'/tmp/authority'}).service_env,{});
 for(const bad of ['relative','/tmp/workspace','/tmp/workspace/inside','/tmp/../authority'])
  assert.throws(()=>planOwnedCompanyHeartbeat({enabled:true,workspaceRoot:'/tmp/workspace',privateResearchRoot:bad}));
});

test('existing local admission and held goal produce a partial review every eligible cycle',t=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rd-recovered-fixture-'));t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
 const root=path.join(tmp,'repo'),workspace=path.join(tmp,'workspace'),outDir=path.join(workspace,'kaidance-company-heartbeat');
 const authority=path.join(tmp,'authority'),dir=path.join(authority,'kaidance-rd-continuity');
 fs.mkdirSync(root);fs.mkdirSync(workspace,{mode:0o750});fs.mkdirSync(authority,{mode:0o700});
 for(const name of ['intake','evidence','goals','kaidance-rd-continuity'])fs.mkdirSync(path.join(authority,name),{mode:0o700});
 const sha=b=>'sha256:'+createHash('sha256').update(b).digest('hex');
 const seal=o=>({...o,receipt_hash:sha(JSON.stringify(o))});
 const write=(file,o)=>{const raw=JSON.stringify(o,null,2)+'\n';fs.writeFileSync(file,raw,{mode:0o600});return sha(raw)};
 const jsonl=(name,o)=>fs.writeFileSync(path.join(authority,'intake',name),o.map(x=>JSON.stringify(x)).join('\n')+'\n',{mode:0o600});
 const flags={execution_authority_granted:false,external_side_effects_authorized:false};
 const candidate=seal({schema:'evercraft.intake.mission-candidate.v1',candidate_id:'candidate-fixture',content_fingerprint:'sha256:'+'a'.repeat(64),quarantine_required:false,...flags});
 const decision=seal({schema:'evercraft.intake.admission-decision.v1',candidate_id:candidate.candidate_id,decision:'accept',mission_ref:m.mission_id,evidence_ref:'SECRET_AUTHORITY',...flags});
 const packet=seal({schema:'evercraft.intake.systemia-admission-packet.v1',candidate_id:candidate.candidate_id,mission_ref:m.mission_id,content_fingerprint:candidate.content_fingerprint,admission_decision_receipt:decision.receipt_hash,admission_evidence_ref:decision.evidence_ref,...flags});
 jsonl('candidates.jsonl',[candidate]);jsonl('admission-decisions.jsonl',[decision]);
 const packetPath=path.join(authority,'evidence','packet.json'),goalPath=path.join(authority,'goals','goal-a.json');
 const packetHash=write(packetPath,packet);
 const held={...goal,context_refs:[packetHash],tasks:[{...completedTask,status:'pending',attempt:0,human_gate_unresolved:true,last_result:null,receipt_refs:[]}]};
 write(goalPath,held);
 const manifest={schema:'evercraft.systemia.rd-recovered-bindings.v1',coverage_complete:false,bindings:[{
  mission_id:m.mission_id,owner:m.owner,priority:true,goal_key:'goal-a',work_key:'work-a',
  state_relpath:'goals/goal-a.json',admission_packet_relpath:'evidence/packet.json',
  receipt_sla_seconds:m.receipt_sla_seconds,next_action:m.next_action
 }]};
 const mf=path.join(dir,'recovered-bindings.json');write(mf,manifest);
 const opts={root,outDir,privateStateRoot:authority,enabled:true,now};
 const report=()=>JSON.parse(fs.readFileSync(path.join(dir,'latest.json'),'utf8'));
 assert.deepEqual(runPrivateResearchContinuity({...opts,enabled:false}),{status:'not_configured'});
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'private_partial_reconciled'});
 assert.equal(report().status,'partial_review_required');
 assert.equal(report().counts.reported_admitted,1);
 assert.equal(report().counts.goal_checkpoints_matched,0);
 assert.equal(report().verified_research_artifacts,0);
 assert.ok(report().missions[0].problems.includes('explicit_human_block'));
 assert.doesNotMatch(JSON.stringify(report()),/PRIVATE_FIXTURE|SECRET_/);
 const after=new Date(+now+300000);
 assert.deepEqual(runPrivateResearchContinuity({...opts,now:after}),{status:'private_partial_reconciled'});
 assert.equal(report().counts.goal_checkpoints_matched,0);
 write(goalPath,{...goal,context_refs:[packetHash]});
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'private_partial_reconciled'});
 assert.equal(report().counts.goal_checkpoints_matched,1);
 assert.equal(report().verified_research_artifacts,0);
 jsonl('admission-decisions.jsonl',[decision,decision]);
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'held'});
 jsonl('admission-decisions.jsonl',[decision]);
 write(goalPath,{...goal,context_refs:[]});
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'held'});
 write(goalPath,held);
 write(mf,{...manifest,coverage_complete:true});
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'held'});
 write(mf,manifest);
 fs.unlinkSync(goalPath);fs.symlinkSync(packetPath,goalPath);
 assert.deepEqual(runPrivateResearchContinuity(opts),{status:'held'});
});
