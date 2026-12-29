import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {campaignPlan,validatePrivateParent,validateSuiteSummary,memoryVariantPlan,selectCampaignVariant} from './superteam-candidate-campaign.mjs';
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
 for(const [suite,fields,expected] of [['individual',{attempted:112},112],['ensemble',{observed_calls:96},96],['exchange',{recorded_rows:80,observed_attempts:60},60],['memory',{attempted:72,transport_mode:'local_loopback_unattested',plan_sha256:campaignPlan().suites.find(s=>s.suite==='memory').plan_sha256},72]]){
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

test('memory campaign completion requires explicit transport and canonical plan hash',()=>{
 const plan_sha256=campaignPlan().suites.find(s=>s.suite==='memory').plan_sha256;
 const row={...base,attempted:72,plan_sha256,transport_mode:'local_loopback_unattested'};
 assert.equal(validateSuiteSummary('memory',row).recorded_rows,72);
 for(const patch of [{transport_mode:undefined},{transport_mode:'unknown'},{plan_sha256:undefined},{plan_sha256:'wrong'}])
  assert.throws(()=>validateSuiteSummary('memory',{...row,...patch}),/memory_suite_provenance_required/);
});

test('memory variant campaign preserves legacy plan and explicitly binds five distinct treatments',()=>{
 const original=campaignPlan(),p=memoryVariantPlan();
 assert.equal(original.total_planned_calls,360);
 assert.equal(p.total_planned_calls,360);
 assert.deepEqual(p.variants.map(v=>v.surface_form),['canonical','paraphrased','linked','temporal','mixed-history']);
 assert.ok(p.variants.every(v=>v.planned_calls===72&&v.plan_sha256===original.suites.find(s=>s.suite==='memory').plan_sha256));
 assert.equal(new Set(p.variants.map(v=>v.variant_plan_sha256)).size,5);
 assert.deepEqual(memoryVariantPlan(),p);
 assert.equal(p.inference_performed,false);
 assert.equal(p.execution_authorized,false);
 assert.equal(p.commissioning_evidence_eligible,false);
 assert.deepEqual(selectCampaignVariant('memory'),p.variants[0]);
 for(const v of p.variants)assert.deepEqual(selectCampaignVariant('memory',v.surface_form),v);
 assert.equal(selectCampaignVariant('ensemble'),null);
 assert.throws(()=>selectCampaignVariant('ensemble','linked'),/memory_variant_requires_memory_suite/);
 assert.throws(()=>selectCampaignVariant('memory','unknown'),/invalid_memory_surface_form/);
 assert.throws(()=>selectCampaignVariant('unknown'),/invalid_suite/);
});
