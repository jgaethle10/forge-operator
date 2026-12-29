import test from 'node:test';
import assert from 'node:assert/strict';
import {coachingCases,replayCoachingCase,reviewCoachingSequence} from './coaching-curriculum.mjs';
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

const event=(turn,updates={})=>({turn,intent:'billing',language:'en',caller_accepts_ai:true,human_requested:false,...updates});
const dialogue=(...events)=>({schema:'evercraft.bella.synthetic-dialogue.v1',fixture_id:'synthetic-coaching-01',events});
test('correction supersedes prior intent and invalidates prior review identity',()=>{
 const r=reviewCoachingSequence(dialogue(event(1,{intent:'cancellation'}),event(2,{intent:'payment'})));
 assert.equal(r.turns[1].current_intent,'payment');
 assert.equal(r.turns[1].intent_replaced,true);
 assert.equal(r.turns[1].superseded_review_key,r.turns[0].decision.review_key);
 assert.notEqual(r.current_review_key,r.turns[0].decision.review_key);
 assert.equal(r.history_execution_authorized,false);
 assert.equal(r.speech_authorized,false);
});
test('language choice persists through an unknown-language event and can explicitly change',()=>{
 const r=reviewCoachingSequence(dialogue(event(1,{language:'es'}),event(2,{language:'unknown'}),event(3,{language:'en'})));
 assert.deepEqual(r.turns.map(t=>t.language),['es','es','en']);
});
test('human request and refusal cannot be undone by later routine requests',()=>{
 for(const preference of [{human_requested:true},{caller_accepts_ai:false}]){
 const r=reviewCoachingSequence(dialogue(event(1,preference),event(2,{intent:'callback'})));
 assert.equal(r.turns[1].human_preference_latched,true);
 assert.equal(r.turns[1].decision.route,'human_review');
 assert.equal(r.turns[1].decision.dispatch_allowed,false);
 }
});
test('emergency ends practice even when human handoff was requested',()=>{
 const a=event(1,{human_requested:true}),b=event(2,{intent:'emergency'});
 assert.equal(reviewCoachingSequence(dialogue(a,b)).emergency_ended,true);
 assert.throws(()=>reviewCoachingSequence(dialogue(a,b,event(3))),/ended_after_emergency/);
});
test('rejects unstructured, out-of-order, unrecognized or excessive events',()=>{
 for(const input of [dialogue(event(1,{transcript:'synthetic text'})),dialogue(event(2)),dialogue(event(1,{intent:'bind'})),dialogue(...Array.from({length:21},(_,i)=>event(i+1)))])
 assert.throws(()=>reviewCoachingSequence(input),/invalid_synthetic/);
});
