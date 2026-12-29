import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {campaignPlan,validatePrivateParent,validateSuiteSummary} from './superteam-candidate-campaign.mjs';
test('campaign plan accounts for four existing suites and 360 calls without inference',()=>{
 const p=campaignPlan();assert.equal(p.total_planned_calls,360);
 assert.deepEqual(p.suites.map(s=>[s.suite,s.planned_calls]),[['individual',112],['ensemble',96],['exchange',80],['memory',72]]);
 assert.ok(p.suites.every(s=>/^sha256:[0-9a-f]{64}$/.test(s.plan_sha256)));
 assert.deepEqual(campaignPlan(),p);assert.equal(p.inference_performed,false);
});
test('only owner-private output parent is allowed',t=>{
 const root=mkdtempSync(join(tmpdir(),'candidate-campaign-proof-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const open=join(root,'open');mkdirSync(open,{mode:0o755});
 assert.equal(validatePrivateParent(root),root);
 assert.throws(()=>validatePrivateParent(open),/output_parent_must_be_owner_private/);
});
const base={run_id:'fixture',execution_authorized:false,commissioning_evidence_eligible:false,paid_provider_calls:0};
test('completed suite records retain held calls rather than counting them as observed',()=>{
 for(const [suite,fields,expected] of [['individual',{attempted:112},112],['ensemble',{observed_calls:96},96],['exchange',{recorded_rows:80,observed_attempts:60},60],['memory',{attempted:72},72]]){
  const s=validateSuiteSummary(suite,{...base,...fields});assert.equal(s.observed_attempts,expected);assert.equal(s.held_calls,s.planned_calls-expected);
 }
});
test('incomplete and authority-escalated summaries fail closed',()=>{
 assert.throws(()=>validateSuiteSummary('individual',{...base,attempted:111}),/incomplete_suite_record/);
 assert.throws(()=>validateSuiteSummary('exchange',{...base,recorded_rows:80,observed_attempts:81}),/incomplete_suite_record/);
 assert.throws(()=>validateSuiteSummary('memory',{...base,attempted:72,execution_authorized:true}),/invalid_suite_summary/);
 assert.throws(()=>validateSuiteSummary('memory',{...base,attempted:72,paid_provider_calls:1}),/invalid_suite_summary/);
});

test('mocked memory rehearsals cannot become campaign completion evidence',()=>{
 assert.throws(()=>validateSuiteSummary('memory',{...base,attempted:72,transport_mode:'mocked_fixture'}),/fixture_suite_not_admissible/);
});
