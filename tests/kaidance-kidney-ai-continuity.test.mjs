import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {inspectKidneyAiRegistry,reviewKidneyAiResearchSource}
 from '../systemia/organism/kaidance-kidney-ai-continuity.mjs';
import {runCompanyHeartbeat} from '../systemia/organism/kaidance-company-heartbeat-runner.mjs';

const registry=JSON.parse(fs.readFileSync('registry/kaidance-kidney-ai-continuity.v1.json'));
const result=JSON.parse(fs.readFileSync('docs/research/kidney-ai/KIDNEY-001-RESULTS.json'));
const hash='sha256:'+'a'.repeat(64);
const now=new Date('2026-12-03T22:00:00.000Z');

test('KIDNEY-001 source admits only open KPMP holdout evidence without claims',()=>{
 const report=inspectKidneyAiRegistry(registry,result,now,{registry:hash,result:hash});
 assert.equal(report.status,'open_kpmp_pilot_registered_expert_review_required');
 assert.equal(report.open_kpmp_only_verified,true);
 assert.equal(report.controlled_data_used,false);
 assert.equal(report.patient_level_holdout_verified,true);
 assert.equal(report.expert_review_complete,false);
 assert.equal(report.novel_biological_finding_claimed,false);
 assert.equal(report.clinical_significance_claimed,false);
 assert.equal(report.submission_made,false);
 assert.equal(report.review_candidates.length,1);
 assert.equal(report.review_candidates[0].execution_authorized,false);
 assert.equal(report.review_candidates[0].submission_authorized,false);
});

test('KIDNEY source fails closed on data, claim, eligibility, or authority inflation',()=>{
 const mutations=[
  [registry,x=>{x.data_policy.controlled_data_allowed=true}],
  [registry,x=>{x.competition.final_submission_authorized=true}],
  [registry,x=>{x.eligibility.prize_eligibility_asserted=true}],
  [registry,x=>{x.experiment.expert_review_complete=true}],
  [registry,x=>{x.authority.external_outreach=true}],
  [result,x=>{x.data.controlled_data_used=true}],
  [result,x=>{x.claims_boundary.clinical_significance_claimed=true}],
  [result,x=>{x.claims_boundary.expert_pathology_review_completed=true}]
 ];
 for(const [source,mutate] of mutations){
  const r=structuredClone(registry),o=structuredClone(result);
  mutate(source===registry?r:o);
  assert.equal(inspectKidneyAiRegistry(r,o,now,{registry:hash,result:hash}).status,'held_source');
 }
});

test('existing company heartbeat carries one KIDNEY review item and no second scheduler',t=>{
 const out=fs.mkdtempSync(path.join(os.tmpdir(),'kidney-heartbeat-'));
 t.after(()=>fs.rmSync(out,{recursive:true,force:true}));
 const report=reviewKidneyAiResearchSource({root:'.',now});
 assert.equal(report.result_verified,true);
 const run=runCompanyHeartbeat({root:'.',outDir:out,now,rdContinuityEnabled:false});
 assert.equal(run.report.kidney_ai_research.result_verified,true);
 const items=run.queue.candidates.filter(x=>x.work_key==='kidney:001:expert-review-and-expansion');
 assert.equal(items.length,1);
 assert.equal(items[0].execution_authorized,false);
 assert.equal(run.queue.execution_authorized,false);
 assert.ok(run.mission_snapshot.evidence_refs.includes('source:registry/kaidance-kidney-ai-continuity.v1.json'));
});
