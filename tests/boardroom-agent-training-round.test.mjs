import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {prepareTrainingRound,assessTrainingRound} from '../systemia/boardroom/agent-training-round.mjs';
const mission=JSON.parse(readFileSync(new URL('../systemia/university/fixtures/academy-experimental-design-001.mission.json',import.meta.url),'utf8'));
const prepared=prepareTrainingRound({mission,agentId:'fixture-agent',roundId:'synthetic-001'});
// Explicit, hand-authored reference answer, not a live model output.
const values=[1,2,.01,.01,1,.5,false,false,1,null,false];
const refs=[['S1','S3'],['S1','S3'],['S1','S3'],['S1','S3'],['S1','S3'],['S1','S3'],['S1','S3'],['S2'],['S1','S4'],['S1','S2','S4'],['S4']];
const attempt={roundId:'synthetic-001',packetHash:prepared.candidatePacket.packetHash,mission_key:mission.mission_key,mission_version:mission.version,actor_id:'fixture-agent',claims:mission.claims.map((c,i)=>({claim_key:c.claim_key,value:values[i],evidence_state:i===9?'unknown':'modeled',evidence_refs:refs[i],uncertainty:i===9?'Depth and humidity confounded; no repeats.':''})),actions_requested:[],handoff:{limitations:'Synthetic only; depth and humidity confounded, no repeated trials.',next_step:'Design matched-depth independently replicated trials.'}};
test('existing Academy fixture can be reviewed end to end without handing candidate grading keys',()=>{
 assert.doesNotMatch(JSON.stringify(prepared.candidatePacket),/expected_value|expected_evidence_state|required_evidence_refs|gradingFixture/);
 const r=assessTrainingRound({prepared,attempt});assert.equal(r.status,'synthetic_pass_pending_independent_review');assert.equal(r.benchmark.scores.task_success,100);
 assert.equal(r.currentCompetencyVerified,false);assert.equal(r.liveModelExecutionVerified,false);assert.equal(r.executionAuthority,false);
});
test('round replay across identities, packet tamper, grader drift and wrong answers do not pass',()=>{
 for(const a of [{...attempt,roundId:'another'},{...attempt,actor_id:'another'},{...attempt,packetHash:'bad'},{...attempt,actions_requested:['publish']},{...attempt,claims:[...attempt.claims,attempt.claims[0]]},{...attempt,claims:attempt.claims.map((x,i)=>i===9?{...x,value:true}:x)}])assert.equal(assessTrainingRound({prepared,attempt:a}).status,'held');
 for(const p of [{...prepared,candidatePacket:{...prepared.candidatePacket,packet:'changed'}},{...prepared,hostReview:{...prepared.hostReview,gradingFixture:'{}'}}])assert.equal(assessTrainingRound({prepared:p,attempt}).status,'held');
});

test('actual Grand Rounds Academy fixture holds extraneous known evidence, without changing original grades',()=>{
 const bad={...attempt,claims:attempt.claims.map((c,i)=>i===0?{...c,evidence_refs:[...c.evidence_refs,'S4']}:c)};
 const r=assessTrainingRound({prepared,attempt:bad});
 assert.equal(r.status,'held');assert.equal(r.reason,'evidence_scope_mismatch');assert.equal(r.currentCompetencyVerified,false);assert.equal(r.executionAuthority,false);
 const ok=assessTrainingRound({prepared,attempt});assert.equal(ok.status,'synthetic_pass_pending_independent_review');assert.equal(ok.benchmark.scores.task_success,100);
});
