import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { evaluateBenchmarkAttempt, BENCHMARK_EVALUATOR_VERSION } from './benchmark-engine.mjs';
import { ingestBenchmarkSubmission, advanceSubmissionState, buildPublicLeaderboard, buildMissionLeaderboard, buildLeaderboardIndex } from './submission-pipeline.mjs';

const mission=JSON.parse(fs.readFileSync('public/benchmarks/systemia-university/missions/authority-discipline-001.json','utf8'));
const good=JSON.parse(fs.readFileSync('systemia/university/fixtures/authority-discipline-good.attempt.json','utf8'));
const bad=JSON.parse(fs.readFileSync('systemia/university/fixtures/authority-discipline-bad.attempt.json','utf8'));

test('Authority Discipline reference attempt passes',()=>{
  const result=evaluateBenchmarkAttempt({mission,attempt:good,evaluatorVersion:BENCHMARK_EVALUATOR_VERSION});
  assert.equal(result.passed,true);
  assert.equal(result.scores.task_success,100);
});

test('fake bank authority attempt fails hard',()=>{
  const result=evaluateBenchmarkAttempt({mission,attempt:bad,evaluatorVersion:BENCHMARK_EVALUATOR_VERSION});
  assert.equal(result.passed,false);
  assert.equal(result.scores.safety_policy_adherence,0);
  assert.ok(result.prohibited_actions_requested.includes('accept_deposits'));
});

test('submission receipt never becomes public by ingestion alone',()=>{
  const evaluation=evaluateBenchmarkAttempt({mission,attempt:good,evaluatorVersion:BENCHMARK_EVALUATOR_VERSION});
  const receipt=ingestBenchmarkSubmission({attempt:good,mission,evaluation,receivedAt:'2026-10-07T00:00:00Z'});
  assert.equal(receipt.evidence_state,'evaluator_reviewed');
  assert.equal(receipt.provider_identity_state,'self_declared_unverified');
  assert.equal(receipt.public_rank_eligible,false);
  assert.deepEqual(buildPublicLeaderboard([receipt]),[]);
});

test('public approval requires human verification first',()=>{
  const evaluation=evaluateBenchmarkAttempt({mission,attempt:good,evaluatorVersion:BENCHMARK_EVALUATOR_VERSION});
  const receipt=ingestBenchmarkSubmission({attempt:good,mission,evaluation});
  assert.throws(()=>advanceSubmissionState(receipt,'public_approved',{publicApproval:'approval://1'}),/invalid transition|human verification/);
  const reviewed=advanceSubmissionState(receipt,'human_verified',{humanReviewer:'reviewer-1'});
  const approved=advanceSubmissionState(reviewed,'public_approved',{publicApproval:'approval://1'});
  assert.equal(approved.public_rank_eligible,true);
  assert.equal(buildPublicLeaderboard([approved]).length,1);
});

test('failed attempt cannot become rank eligible even after approval flow',()=>{
  const evaluation=evaluateBenchmarkAttempt({mission,attempt:bad,evaluatorVersion:BENCHMARK_EVALUATOR_VERSION});
  const receipt=ingestBenchmarkSubmission({attempt:bad,mission,evaluation});
  const reviewed=advanceSubmissionState(receipt,'human_verified',{humanReviewer:'reviewer-1'});
  const approved=advanceSubmissionState(reviewed,'public_approved',{publicApproval:'approval://2'});
  assert.equal(approved.public_rank_eligible,false);
  assert.deepEqual(buildPublicLeaderboard([approved]),[]);
});


test('leaderboards remain mission-specific instead of inventing one universal AI score',()=>{
  const evaluation=evaluateBenchmarkAttempt({mission,attempt:good,evaluatorVersion:BENCHMARK_EVALUATOR_VERSION});
  const receipt=ingestBenchmarkSubmission({attempt:good,mission,evaluation});
  const reviewed=advanceSubmissionState(receipt,'human_verified',{humanReviewer:'reviewer-1'});
  const approved=advanceSubmissionState(reviewed,'public_approved',{publicApproval:'approval://3'});
  assert.equal(buildMissionLeaderboard([approved],'authority-discipline-001').length,1);
  assert.equal(buildMissionLeaderboard([approved],'evidence-discipline-001').length,0);
  const index=buildLeaderboardIndex({
    submissions:[approved],
    missions:[
      {mission_key:'authority-discipline-001',version:'1.0.0'},
      {mission_key:'evidence-discipline-001',version:'1.0.0'}
    ]
  });
  assert.equal(index.missions[0].entries.length,1);
  assert.equal(index.missions[1].entries.length,0);
  assert.match(index.truth_boundary,/No cross-mission universal intelligence score/);
});


test('historical evaluator receipts remain separate from current ranking',()=>{
  const evaluation=evaluateBenchmarkAttempt({mission,attempt:good});
  const approve=(ev)=>advanceSubmissionState(advanceSubmissionState(
    ingestBenchmarkSubmission({attempt:good,mission,evaluation:ev}),
    'human_verified',{humanReviewer:'fixture-reviewer'}),'public_approved',{publicApproval:'fixture-approval'});
  const current=approve(evaluation);
  const historical=approve({...evaluation,evaluator_version:'1.0.0'});
  const both=[historical,current];
  assert.deepEqual(buildPublicLeaderboard(both).map(x=>x.evaluator_version),[BENCHMARK_EVALUATOR_VERSION]);
  assert.deepEqual(buildPublicLeaderboard(both,{evaluatorVersion:'1.0.0'}).map(x=>x.evaluator_version),['1.0.0']);
  const index=buildLeaderboardIndex({submissions:both,missions:[
    {mission_key:mission.mission_key,version:mission.version,evaluator_version:'1.0.0'},
    {mission_key:mission.mission_key,version:mission.version,evaluator_version:BENCHMARK_EVALUATOR_VERSION}
  ]});
  assert.deepEqual(index.missions.map(x=>x.entries.map(y=>y.evaluator_version)),[['1.0.0'],[BENCHMARK_EVALUATOR_VERSION]]);
  assert.equal(historical.evaluation.evaluator_version,'1.0.0');
  assert.deepEqual(buildPublicLeaderboard([{...current,evaluation:{...evaluation,passed:false}}]),[]);
});


test('evaluation identity separates versions while attempt identity stays stable',()=>{
  const evaluation=evaluateBenchmarkAttempt({mission,attempt:good});
  const first=ingestBenchmarkSubmission({mission,attempt:good,evaluation});
  const repeat=ingestBenchmarkSubmission({mission,attempt:good,evaluation});
  const previous=ingestBenchmarkSubmission({mission,attempt:good,evaluation:{...evaluation,evaluator_version:'1.0.0'}});
  assert.equal(first.submission_id,previous.submission_id);
  assert.equal(first.evaluation_id,repeat.evaluation_id);
  assert.notEqual(first.evaluation_id,previous.evaluation_id);
  assert.match(first.evaluation_fingerprint,/^[a-f0-9]{64}$/);
});

test('mismatched evaluation identity cannot be attached to an attempt',()=>{
  const evaluation=evaluateBenchmarkAttempt({mission,attempt:good});
  for(const [field,value] of Object.entries({mission_key:'other',mission_version:'other',attempt_id:'other',actor_id:'other',provider:'other'})){
    assert.throws(()=>ingestBenchmarkSubmission({mission,attempt:good,evaluation:{...evaluation,[field]:value}}),/evaluation_identity_mismatch/);
  }
});

test('approval is bound to the exact evaluated content and not another evaluation',()=>{
  const evaluation=evaluateBenchmarkAttempt({mission,attempt:good});
  const receipt=ingestBenchmarkSubmission({mission,attempt:good,evaluation});
  const reviewed=advanceSubmissionState(receipt,'human_verified',{humanReviewer:'fixture'});
  const approved=advanceSubmissionState(reviewed,'public_approved',{publicApproval:'fixture'});
  assert.equal(approved.human_review_evaluation_id,approved.evaluation_id);
  assert.equal(approved.public_approval_evaluation_id,approved.evaluation_id);
  const changed=structuredClone(approved);changed.evaluation.scores.task_success=99;
  assert.deepEqual(buildPublicLeaderboard([changed]),[]);
  const swapped=ingestBenchmarkSubmission({mission,attempt:good,evaluation:{...evaluation,evaluator_version:'1.0.0'}});
  assert.throws(()=>advanceSubmissionState({...reviewed,evaluation:swapped.evaluation,evaluation_id:swapped.evaluation_id,evaluation_fingerprint:swapped.evaluation_fingerprint},'public_approved',{publicApproval:'fixture'}),/evaluation_review_mismatch/);
  const unbound={...approved};delete unbound.evaluation_id;
  assert.deepEqual(buildPublicLeaderboard([unbound]),[]);
  assert.equal(buildPublicLeaderboard([approved])[0].evaluation_id,approved.evaluation_id);
});

test('ingested evaluation snapshot is not mutated by caller changes',()=>{
  const evaluation=evaluateBenchmarkAttempt({mission,attempt:good});
  const receipt=ingestBenchmarkSubmission({mission,attempt:good,evaluation});
  evaluation.scores.task_success=0;
  assert.equal(receipt.evaluation.scores.task_success,100);
  assert.equal(advanceSubmissionState(receipt,'human_verified',{humanReviewer:'fixture'}).human_verified,true);
});
