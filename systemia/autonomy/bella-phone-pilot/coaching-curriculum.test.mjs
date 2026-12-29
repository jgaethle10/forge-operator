import test from 'node:test';
import assert from 'node:assert/strict';
import {coachingCases,replayCoachingCase,reviewCoachingSequence,projectCoachingHandoff,verifyCoachingHandoff,reviewCoachingPreference,coachingReviewCard,reviewBoundCoachingPreference,buildCoachingReviewQueue} from './coaching-curriculum.mjs';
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

test('handoff contains corrected request, not superseded cancellation',()=>{
 const input=dialogue(event(1,{intent:'cancellation',language:'es'}),event(2,{intent:'payment',language:'unknown'}));
 const h=projectCoachingHandoff(input);
 assert.equal(h.current_intent,'payment');
 assert.equal(h.preferred_language,'es');
 assert.equal(h.correction_count,1);
 assert.equal(h.next_step,'human_review_required');
 assert.equal(h.current_review_key,reviewCoachingSequence(input).current_review_key);
 assert.ok(!JSON.stringify(h).includes('cancellation'));
 for(const k of ['dispatch_authorized','external_action_authorized','production_authorized','account_note_written','customer_contact_created','evidence_authenticated'])assert.equal(h[k],false);
});
test('handoff retains human preference and emergency stop',()=>{
 const h=projectCoachingHandoff(dialogue(event(1,{caller_accepts_ai:false}),event(2,{intent:'callback'})));
 assert.equal(h.human_preference_latched,true);
 assert.equal(h.next_step,'human_review_required');
 const e=projectCoachingHandoff(dialogue(event(1,{intent:'emergency'})));
 assert.equal(e.routine_followup_held,true);
 assert.equal(e.next_step,'end_practice_immediate_danger');
});
test('handoff does not turn callback or unknown facts into completed work',()=>{
 for(const [intent,step] of [['callback','callback_request_requires_review'],['hours','verify_agency_fact_before_answering']]){
 const h=projectCoachingHandoff(dialogue(event(1,{intent})));
 assert.equal(h.next_step,step);
 assert.equal(h.customer_contact_created,false);
 assert.equal(h.account_note_written,false);
 assert.equal(h.human_review_required,true);
 }
});
test('handoff rejects supplied decisions and arbitrary customer fields',()=>{
 const input=dialogue(event(1));
 assert.throws(()=>projectCoachingHandoff({...input,decision:{route:'callback_request_review'}}),/invalid_synthetic/);
 assert.throws(()=>projectCoachingHandoff(dialogue(event(1,{name:'not allowed'}))),/invalid_synthetic/);
});

test('receiving-agent verification binds handoff to full dialogue, not merely final intent',()=>{
 const a=dialogue(event(1,{intent:'billing'}),event(2,{intent:'payment'}));
 const b=dialogue(event(1,{intent:'cancellation'}),event(2,{intent:'payment'}));
 const h=projectCoachingHandoff(a);
 assert.equal(h.current_review_key,projectCoachingHandoff(b).current_review_key);
 assert.notEqual(h.dialogue_sha256,projectCoachingHandoff(b).dialogue_sha256);
 assert.equal(verifyCoachingHandoff(a,h).disposition,'matches_expected_synthetic_replay');
 assert.equal(verifyCoachingHandoff(b,h).disposition,'hold_for_review');
 assert.equal(verifyCoachingHandoff({...a,fixture_id:'synthetic-other'},h).disposition,'hold_for_review');
});
test('receiver rejects mutated intent, language, authority and extra fields',()=>{
 const input=dialogue(event(1,{language:'es',intent:'callback'}));
 const h=projectCoachingHandoff(input);
 for(const change of [{current_intent:'billing'},{preferred_language:'en'},{dispatch_authorized:true},{unknown:'field'}]){
   const r=verifyCoachingHandoff(input,{...h,...change});
   assert.equal(r.disposition,'hold_for_review');
   assert.equal(r.receiving_agent_execution_authorized,false);
 }
 const good=verifyCoachingHandoff(input,{...h});
 assert.equal(good.evidence_authenticated,false);
 assert.equal(good.receiving_agent_execution_authorized,false);
 assert.equal(good.production_authorized,false);
});
test('semantic event key order does not alter dialogue identity',()=>{
 const a=dialogue(event(1,{language:'es'}));
 const b=dialogue(Object.fromEntries(Object.entries(a.events[0]).reverse()));
 assert.equal(projectCoachingHandoff(a).dialogue_sha256,projectCoachingHandoff(b).dialogue_sha256);
});

test('explicit preference binds exact candidate and rejected wording without claiming persistence',()=>{
 const row=replayCoachingCase('spanish').turns[1];
 const input={schema:'evercraft.bella.synthetic-preference.v1',case_id:'spanish',turn:2,selection:'candidate'};
 const r=reviewCoachingPreference(input);
 assert.equal(r.original_review_key,row.decision.review_key);
 assert.match(r.candidate_sha256,/^[0-9a-f]{64}$/);
 assert.notEqual(r.candidate_sha256,r.rejected_sha256);
 assert.equal(r.disposition,'candidate_preferred_for_review');
 assert.equal(r.preference_persisted,false);
 assert.equal(r.reviewer_identity_verified,false);
 assert.equal(r.speech_authorized,false);
 assert.equal(r.model_training_performed,false);
});
test('negative feedback holds wording and arbitrary fields or turns are rejected',()=>{
 const input={schema:'evercraft.bella.synthetic-preference.v1',case_id:'frustrated',turn:1,selection:'neither'};
 assert.equal(reviewCoachingPreference(input).disposition,'hold_wording_for_review');
 assert.equal(reviewCoachingPreference({...input,selection:'rejected'}).disposition,'hold_wording_for_review');
 for(const change of [{turn:3},{turn:0},{selection:'approve_production'},{case_id:'unknown'},{reviewer:'owner'},{comment:'arbitrary text'}])assert.throws(()=>reviewCoachingPreference({...input,...change}));
});

const boundVote=(caseId,turn,selection,changes={})=>({schema:'evercraft.bella.synthetic-preference.v2',case_id:caseId,turn,selection,card_sha256:coachingReviewCard(caseId,turn).card_sha256,...changes});
test('version-bound feedback cannot attach an old vote to new wording',()=>{
 const vote=boundVote('frustrated',1,'candidate');
 const r=reviewBoundCoachingPreference(vote);
 assert.equal(r.wording_version_matched,true);
 assert.equal(r.disposition,'candidate_preferred_for_review');
 const stale=reviewBoundCoachingPreference({...vote,card_sha256:'0'.repeat(64)});
 assert.equal(stale.wording_version_matched,false);
 assert.equal(stale.disposition,'stale_wording_hold_for_review');
 assert.equal(stale.speech_authorized,false);
 assert.equal(stale.preference_persisted,false);
 assert.throws(()=>reviewBoundCoachingPreference({...vote,card_sha256:'invalid'}));
});
test('next round prioritizes stale and negative feedback, then unreviewed cards',()=>{
 const queue=buildCoachingReviewQueue([
 boundVote('spanish',1,'candidate'),
 boundVote('correction',2,'neither'),
 boundVote('frustrated',1,'candidate',{card_sha256:'0'.repeat(64)})
 ]);
 assert.equal(queue.items.length,12);
 assert.equal(queue.items[0].state,'stale_feedback_recheck');
 assert.equal(queue.items[1].state,'revise_wording');
 assert.equal(queue.items[2].state,'awaiting_feedback');
 assert.equal(queue.items.at(-1).state,'preferred_for_review');
 assert.equal(queue.model_training_performed,false);
 assert.equal(queue.production_authorized,false);
});
test('conflicting declarations are held rather than majority-approved',()=>{
 const q=buildCoachingReviewQueue([boundVote('refusal',2,'candidate'),boundVote('refusal',2,'rejected')]);
 assert.equal(q.items[0].state,'revise_wording');
 assert.equal(q.items[0].declared_vote_count,2);
 assert.equal(buildCoachingReviewQueue([]).items.every(i=>i.state==='awaiting_feedback'),true);
 assert.throws(()=>buildCoachingReviewQueue(Array(121).fill(boundVote('refusal',2,'candidate'))));
});
