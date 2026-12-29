import test from 'node:test';
import assert from 'node:assert/strict';
import {coachingCases,replayCoachingCase} from './coaching-curriculum.mjs';
for(const c of coachingCases)test('synthetic coaching: '+c.id,()=>{
 const replay=replayCoachingCase(c.id);
 assert.equal(replay.turns.length,2);
 assert.equal(replay.speech_authorized,false);
 assert.equal(replay.actual_audio_measured,false);
 assert.equal(replay.production_authorized,false);
 assert.equal(replay.model_training_performed,false);
 for(const [i,t] of replay.turns.entries()){
  assert.equal(t.decision.route,c.turns[i].route);
  assert.equal(t.candidate_human_review_required,true);
  assert.equal(t.decision.dispatch_allowed,false);
  assert.notEqual(t.coaching_candidate,t.rejected_example);
 }
 assert.notEqual(replay.turns[0].decision.review_key,replay.turns[1].decision.review_key);
});
test('no arbitrary scenario or customer transcript accepted',()=>{
 assert.throws(()=>replayCoachingCase('arbitrary'),/unknown_synthetic/);
 assert.throws(()=>replayCoachingCase({id:'spanish',caller:'real transcript'}),/unknown_synthetic/);
 assert.throws(()=>{coachingCases[0].turns[0].intent='emergency'},TypeError);
});
test('caller correction, refusal, language and emergency use latest structured intent',()=>{
 assert.equal(replayCoachingCase('correction').turns[1].decision.reason,'licensed_or_sensitive_request');
 assert.equal(replayCoachingCase('refusal').turns[1].decision.reason,'human_preference');
 assert.equal(replayCoachingCase('language-switch').turns[1].decision.language,'es');
 assert.equal(replayCoachingCase('emergency').turns[1].decision.route,'emergency_instruction');
});
