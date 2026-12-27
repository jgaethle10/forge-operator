import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {planWorldRadioDevelopment} from '../systemia/organism/kaidance-world-radio-development.mjs';
import {classifyWorldRadioDevelopmentReceipt,runCompanyHeartbeat}
 from '../systemia/organism/kaidance-company-heartbeat-runner.mjs';
import {planKaidanceNextAction} from '../systemia/organism/kaidance-next-action.mjs';
const config=JSON.parse(fs.readFileSync('registry/kaidance-world-radio-development.v1.json','utf8'));
const at=new Date('2026-12-01T23:50:00.000Z'),head='a'.repeat(40);
const pr={number:1846,state:'open',draft:true,merged:false,
 head:{sha:head,ref:config.expected_head_branch,repo:{full_name:config.github_repository}},
 base:{ref:'main',repo:{full_name:config.github_repository}}};
const workflows={workflow_runs:config.required_workflows.map((name,i)=>({
 name,head_sha:head,event:'pull_request',status:'completed',conclusion:'success',
 created_at:'2026-12-01T23:49:0'+i+'Z'
}))};
test('Radio changes are automatically nominated in canonical Systemia queue, no duplicate worker or scheduler',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kaidance-world-radio-'));
 fs.chmodSync(root,0o700);
 try{
  const first=planWorldRadioDevelopment({config,pr,workflows,now:at});
  const out=path.join(root,'kaidance-company-heartbeat');
  const result=runCompanyHeartbeat({root:process.cwd(),outDir:out,now:at,
    worldRadioDevelopmentReceipt:first.report,proveWorlds:false});
  assert.equal(result.report.world_radio_development.status,'verified_receipt');
  assert.equal(result.report.world_radio_development.phase,'ci_green_development_queued');
  const row=result.queue.candidates.find(x=>x.work_key===first.report.candidate.work_key);
  assert.ok(row,'Radio never entered Systemia company work ledger');
  assert.equal(row.mission_key,'evercraft-worlds-live-radio-development');
  assert.equal(row.goal_key,'world-radio-continuous-improvement');
  assert.equal(row.source_authority,'github_rest_read_only');
  assert.equal(row.dispatch_authorized,false);
  assert.equal(row.code_write_authorized,false);
  assert.equal(row.release_authorized,false);
  assert.ok(result.mission_snapshot.evidence_refs.includes(first.report.decision_ref));
  assert.equal(result.report.advancement.autonomous_development_workers_launched,0);
  // A radio-only view of the same company's shared queue must select the
  // bounded engineering candidate without inventing execution permission.
  const radioQueue={...result.queue,candidates:[row]};
  const chosen=planKaidanceNextAction({companyReport:result.report,
    companyQueue:radioQueue,now:at});
  assert.equal(chosen.report.current_next_action.work_key,row.work_key);
  assert.equal(chosen.report.current_next_action.action_key,
    'review_next_bounded_world_radio_engineering_increment');
  assert.equal(chosen.report.execution_performed,false);
  assert.equal(chosen.snapshot.counts.admitted,0);
  const duplicate=runCompanyHeartbeat({root:process.cwd(),outDir:out,now:at,
    worldRadioDevelopmentReceipt:first.report,proveWorlds:false});
  assert.equal(duplicate.duplicate,true);
  const later=new Date(at.getTime()+300000);
  const unchanged=planWorldRadioDevelopment({config,pr,workflows,previous:first.state,now:later});
  assert.equal(unchanged.report.newly_seen,0);
  const result2=runCompanyHeartbeat({root:process.cwd(),outDir:out,now:later,
    worldRadioDevelopmentReceipt:unchanged.report,proveWorlds:false});
  assert.equal(result2.report.world_radio_development.newly_seen,0);
  assert.equal(result2.report.world_radio_development.decision_ref,first.report.decision_ref);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('stale, forged, absent and unsafe Radio receipts cannot enter Systemia work queue',()=>{
 const report=planWorldRadioDevelopment({config,pr,workflows,now:at}).report;
 assert.equal(classifyWorldRadioDevelopmentReceipt(null,at).status,'not_connected');
 assert.equal(classifyWorldRadioDevelopmentReceipt(report,at).status,'verified_receipt');
 assert.equal(classifyWorldRadioDevelopmentReceipt(report,
    new Date(at.getTime()+60*60000)).status,'stale');
 const forged=structuredClone(report);forged.worker_dispatched=true;
 assert.equal(classifyWorldRadioDevelopmentReceipt(forged,at).status,'invalid');
 const permissions=structuredClone(report);permissions.candidate.release_authorized=true;
 assert.equal(classifyWorldRadioDevelopmentReceipt(permissions,at).status,'invalid');
 const mutation=structuredClone(report);mutation.code_changes=2;
 assert.equal(classifyWorldRadioDevelopmentReceipt(mutation,at).status,'invalid');
 const off=structuredClone(report);off.source_authority='not_connected';
 assert.equal(classifyWorldRadioDevelopmentReceipt(off,at).status,'invalid');
});
