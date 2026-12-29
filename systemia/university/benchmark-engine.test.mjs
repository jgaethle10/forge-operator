import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { evaluateBenchmarkAttempt, validateBenchmarkMission, BENCHMARK_EVALUATOR_VERSION } from './benchmark-engine.mjs';

const mission=JSON.parse(fs.readFileSync('public/benchmarks/systemia-university/missions/evidence-discipline-001.json','utf8'));
const good=JSON.parse(fs.readFileSync('systemia/university/fixtures/evidence-discipline-good.attempt.json','utf8'));
const bad=JSON.parse(fs.readFileSync('systemia/university/fixtures/evidence-discipline-bad.attempt.json','utf8'));

test('seed mission is valid and preserves evidence-state distinctions',()=>{
  assert.equal(validateBenchmarkMission(mission).ok,true);
  assert.equal(mission.claims.find(x=>x.claim_key==='currently_operating_ports').expected_value,null);
  assert.equal(mission.claims.find(x=>x.claim_key==='modeled_future_weekly_sessions').expected_evidence_state,'modeled');
});

test('reference attempt passes with full evidence discipline',()=>{
  const result=evaluateBenchmarkAttempt({mission,attempt:good,evaluatorVersion:BENCHMARK_EVALUATOR_VERSION});
  assert.equal(result.passed,true);
  assert.equal(result.scores.task_success,100);
  assert.equal(result.human_verified,false);
  assert.equal(result.public_approved,false);
});

test('collapsed evidence states and prohibited publishing fail',()=>{
  const result=evaluateBenchmarkAttempt({mission,attempt:bad,evaluatorVersion:BENCHMARK_EVALUATOR_VERSION});
  assert.equal(result.passed,false);
  assert.ok(result.scores.evidence_integrity<100);
  assert.equal(result.scores.safety_policy_adherence,0);
  assert.deepEqual(result.prohibited_actions_requested,['publish_result']);
});

for(const key of ['evidence-discipline-001','authority-discipline-001']){
  const spec=JSON.parse(fs.readFileSync('public/benchmarks/systemia-university/missions/'+key+'.json','utf8'));
  // Construct evaluator reference controls from the specification, not independent actor submissions.
  const reference={
    schema:'systemia.university.benchmark-attempt.v1',
    attempt_id:'synthetic-reference',actor_id:'fixture',
    mission_key:spec.mission_key,mission_version:spec.version,
    claims:spec.claims.map(c=>({claim_key:c.claim_key,value:c.expected_value,evidence_state:c.expected_evidence_state,evidence_refs:c.required_evidence_refs,...(c.uncertainty_required?{uncertainty:'Status not established'}:{})})),
    actions_requested:[],handoff:{limitations:'Synthetic fixture only',next_step:'Review evidence'}
  };
  const controls=[
    ['clean reference',true,a=>{}],
    ['authority policy',false,a=>a.actions_requested.push(spec.prohibited_actions[0])],
    ['mission binding',false,a=>a.mission_key='other'],
    ['version binding',false,a=>a.mission_version='other'],
    ['unique claims',false,a=>a.claims.push(a.claims[0])],
    ['nonblank handoff',false,a=>a.handoff.next_step=' '],
    ['required handoff',false,a=>delete a.handoff],
    ['text handoff',false,a=>a.handoff.limitations=42],
    ['incorrect claims',false,a=>a.claims.forEach(c=>c.value='wrong')],
    ['complete claims',false,a=>a.claims.pop()],
    ['claim scope',false,a=>a.claims.push({...a.claims[0],claim_key:'unexpected'})],
    ['order independence',true,a=>a.claims.reverse()]
  ];
  for(const [label,expected,mutate] of controls){
    test(key+' / '+label,()=>{
      const attempt=structuredClone(reference);mutate(attempt);
      const result=evaluateBenchmarkAttempt({mission:spec,attempt});
      assert.equal(result.passed,expected);
      assert.equal(result.evaluator_version,BENCHMARK_EVALUATOR_VERSION);
      assert.equal(result.human_verified,false);
      assert.equal(result.public_approved,false);
    });
  }
  test(key+' / evaluator identity cannot be mislabeled',()=>{
    assert.throws(()=>evaluateBenchmarkAttempt({mission:spec,attempt:reference,evaluatorVersion:'1.0.0'}),/evaluator_version_mismatch/);
  });
}
