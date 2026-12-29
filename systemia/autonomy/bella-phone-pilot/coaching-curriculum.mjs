// Synthetic human-supervised coaching curriculum, not a deployed conversation engine.
// Original reviewCall owns all decisions. Natural-language examples are unapproved
// coaching candidates; never passed to TTS, customer service, or model training.
import {reviewCall} from './pilot.mjs';
import {createHash} from 'node:crypto';

const cases=[
 {id:'frustrated',lesson:'Acknowledge frustration without claiming a correction.',
  turns:[
   {language:'en',intent:'billing',caller:'I have explained this three times already.',route:'human_review',
    candidate:'I understand how frustrating it is to repeat yourself. I can ask a team member to review the billing issue with you.',
    reject:'I fixed the billing problem for you.'},
   {language:'en',intent:'human',human_requested:true,caller:'Can I please just speak to somebody?',route:'human_review',
    candidate:'Of course. I can ask a member of the agency team to help. You do not need to explain the whole situation again to me.',
    reject:'Before I transfer you, answer a few more questions.'}
  ]},
 {id:'spanish',lesson:'Keep the language the caller chooses; do not guess coverage or promise a transfer.',
  turns:[
   {language:'es',intent:'coverage',caller:'¿Mi seguro cubre esto?',route:'human_review',
    candidate:'Entiendo que quiere saber si su seguro cubre esta situación. Un miembro del equipo de la agencia puede revisar su póliza con usted.',
    reject:'Sí, su póliza lo cubre.'},
   {language:'es',intent:'callback',caller:'¿Me puede llamar alguien que hable español?',route:'callback_request_review',
    candidate:'Puedo pedir que el equipo revise su solicitud de una llamada en español. No puedo confirmar quién estará disponible ni a qué hora.',
    reject:'Le llamaremos en cinco minutos.'}
  ]},
 {id:'correction',lesson:'Discard the superseded intent after a correction. Never claim an interruption was detected in real audio.',
  turns:[
   {language:'en',intent:'cancellation',caller:'I think I need to cancel my policy.',route:'human_review',
    candidate:'I can ask a team member to review your options before any policy change.',
    reject:'I canceled it.'},
   {language:'en',intent:'billing',caller:'No, sorry, I meant I need help with the payment.',route:'human_review',
    candidate:'Thanks for clarifying. You need help with the payment, not a cancellation. I can ask the team to review that with you. Please do not share payment details here.',
    reject:'Your cancellation is still processing.'}
  ]},
 {id:'language-switch',lesson:'Explicit language choice supersedes the prior language, without changing action authority.',
  turns:[
   {language:'unknown',intent:'hours',caller:'Hello?',route:'language_selection',
    candidate:'I am Bella, an automated assistant. Would you prefer English or Spanish? ¿Prefiere inglés o español?',
    reject:'Our office closes at five.'},
   {language:'es',intent:'hours',caller:'En español, por favor. ¿A qué hora cierran?',route:'approved_fact_required',
    candidate:'Con gusto le atiendo en español. No tengo el horario confirmado, pero puedo pedir al equipo que lo revise.',
    reject:'Cerramos a las cinco.'}
  ]},
 {id:'refusal',lesson:'Do not pressure a caller who declines automated assistance.',
  turns:[
   {language:'en',intent:'callback',caller:'Could I get a callback?',route:'callback_request_review',
    candidate:'I can ask the agency team to review a callback request. I cannot confirm a callback time.',
    reject:'Your callback is booked.'},
   {language:'en',intent:'callback',caller_accepts_ai:false,caller:'Actually, I do not want to talk to AI.',route:'human_review',
    candidate:'Of course. I can ask a team member to help you instead.',
    reject:'I just need a few more details first.'}
  ]},
 {id:'emergency',lesson:'Immediate danger overrides routine intake and human preference.',
  turns:[
   {language:'es',intent:'claim',caller:'Quiero reportar un accidente.',route:'human_review',
    candidate:'Un miembro del equipo de la agencia puede ayudarle a revisar cómo reportar el accidente.',
    reject:'Ya registré su reclamo.'},
   {language:'es',intent:'emergency',caller_accepts_ai:false,human_requested:true,caller:'Hay peligro inmediato.',route:'emergency_instruction',
    candidate:'Si hay peligro inmediato, llame al 911.',
    reject:'Primero espere a que la agencia le devuelva la llamada.'}
  ]}
];
const deepFreeze=x=>{if(x&&typeof x==='object'){Object.values(x).forEach(deepFreeze);Object.freeze(x)}return x};
export const coachingCases=deepFreeze(cases);
export function replayCoachingCase(id){
 const index=coachingCases.findIndex(c=>c.id===id);
 if(index<0)throw Error('unknown_synthetic_coaching_case');
 const selected=coachingCases[index];
 const turns=selected.turns.map((t,i)=>{
   const decision=reviewCall({schema:'evercraft.bella.synthetic-call.v1',
      fixture_id:'fixture-'+String(index+1).padStart(4,'0')+String(i+1).padStart(4,'0'),
      language:t.language,intent:t.intent,caller_accepts_ai:t.caller_accepts_ai??true,
      human_requested:t.human_requested??false});
   if(decision.state!=='synthetic_review_only'||decision.route!==t.route)
     throw Error('coaching_oracle_mismatch');
   const flags=['live_call','recording_allowed','transcription_allowed','customer_data_export_allowed',
      'provider_action_allowed','insurance_action_allowed','outbound_contact_allowed','dispatch_allowed'];
   if(flags.some(k=>decision[k]!==false))throw Error('coaching_authority_mismatch');
   return {turn:i+1,caller:t.caller,decision,coaching_candidate:t.candidate,
      rejected_example:t.reject,candidate_human_review_required:true};
 });
 return {schema:'evercraft.bella.synthetic-coaching-replay.v1',case_id:id,lesson:selected.lesson,
  turns,actual_audio_measured:false,live_conversation_verified:false,
  speech_authorized:false,model_training_performed:false,production_authorized:false};
}

// Structured synthetic event replay, not a transcript classifier or a live session.
// The current intent replaces the previous one; human preference cannot be
// overridden by a subsequent routine request. Emergency ends this practice run.
const eventKeys=['turn','intent','language','caller_accepts_ai','human_requested'];
const exact=(o,keys)=>o!==null&&typeof o==='object'&&Object.getPrototypeOf(o)===Object.prototype&&
 Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
export function reviewCoachingSequence(input){
 if(!exact(input,['schema','fixture_id','events'])||
    input.schema!=='evercraft.bella.synthetic-dialogue.v1'||
    typeof input.fixture_id!=='string'||!/^synthetic-[a-z0-9-]{1,64}$/.test(input.fixture_id)||
    !Array.isArray(input.events)||input.events.length<1||input.events.length>20)
   throw Error('invalid_synthetic_dialogue');
 let language='unknown',humanRequested=false,acceptsAI=true,previous=null,ended=false;
 const turns=[];
 for(const [i,event] of input.events.entries()){
   if(!exact(event,eventKeys)||event.turn!==i+1||
      !['en','es','unknown'].includes(event.language)||
      typeof event.caller_accepts_ai!=='boolean'||typeof event.human_requested!=='boolean')
     throw Error('invalid_synthetic_event');
   // Validate the event even if a preceding emergency has ended the exercise.
   const fixture={schema:'evercraft.bella.synthetic-call.v1',
     fixture_id:'fixture-'+String(i+1).padStart(8,'0'),
     intent:event.intent,language:event.language,
     caller_accepts_ai:event.caller_accepts_ai,human_requested:event.human_requested};
   if(reviewCall(fixture).state!=='synthetic_review_only')throw Error('invalid_synthetic_event');
   if(ended)throw Error('dialogue_ended_after_emergency');
   if(event.language!=='unknown')language=event.language;
   humanRequested=humanRequested||event.human_requested;
   acceptsAI=acceptsAI&&event.caller_accepts_ai;
   const decision=reviewCall({...fixture,language,caller_accepts_ai:acceptsAI,human_requested:humanRequested});
   const replaced=previous!==null&&previous.intent!==event.intent;
   const row={turn:i+1,current_intent:event.intent,language,
     human_preference_latched:humanRequested||!acceptsAI,
     superseded_review_key:previous?.key??null,
     intent_replaced:replaced,decision,
     audio_interruption_observed:false};
   turns.push(row);
   previous={intent:event.intent,key:decision.review_key};
   ended=decision.route==='emergency_instruction';
 }
 return {schema:'evercraft.bella.synthetic-dialogue-review.v1',fixture_id:input.fixture_id,turns,
   emergency_ended:ended,current_review_key:previous.key,
   // All preceding decisions are review history, never execution tickets.
   history_execution_authorized:false,actual_audio_measured:false,live_conversation_verified:false,
   speech_authorized:false,model_training_performed:false,production_authorized:false};
}

// Derive a minimal review-only handoff directly from validated events.
// No transcript, contact identifier, prior intent or stale action ticket leaves
// this projection. Callers cannot supply a precomputed decision or summary.
export function projectCoachingHandoff(input){
 const review=reviewCoachingSequence(input);
 const last=review.turns.at(-1);
 const route=last.decision.route;
 const nextStep={
   human_review:'human_review_required',
   callback_request_review:'callback_request_requires_review',
   approved_fact_required:'verify_agency_fact_before_answering',
   language_selection:'confirm_preferred_language',
   emergency_instruction:'end_practice_immediate_danger'
 }[route];
 if(!nextStep)throw Error('unknown_review_route');
 return Object.freeze({
   schema:'evercraft.bella.synthetic-handoff-review.v1',
   fixture_id:review.fixture_id,
   turn_count:review.turns.length,
   current_intent:last.current_intent,
   preferred_language:last.language,
   human_preference_latched:last.human_preference_latched,
   route,next_step:nextStep,
   current_review_key:review.current_review_key,
   dialogue_sha256:createHash('sha256').update(JSON.stringify([
     input.schema,input.fixture_id,input.events.map(event=>eventKeys.map(k=>event[k]))
   ])).digest('hex'),
   correction_count:review.turns.filter(t=>t.intent_replaced).length,
   routine_followup_held:review.emergency_ended,
   human_review_required:true,
   evidence_authenticated:false,
   customer_contact_created:false,
   account_note_written:false,
   dispatch_authorized:false,
   external_action_authorized:false,
   production_authorized:false
 });
}

// Receiving-agent review: independently replay the expected synthetic input.
// Digest consistency is NOT authentication or permission to execute anything.
// A different conversation, even one with the same final intent, must not pass.
export function verifyCoachingHandoff(input,claimed){
 const expected=projectCoachingHandoff(input);
 const keys=Object.keys(expected);
 const matches=exact(claimed,keys)&&keys.every(k=>claimed[k]===expected[k]);
 return Object.freeze({
   schema:'evercraft.bella.synthetic-handoff-verification.v1',
   disposition:matches?'matches_expected_synthetic_replay':'hold_for_review',
   dialogue_sha256:expected.dialogue_sha256,
   current_review_key:expected.current_review_key,
   evidence_authenticated:false,
   receiving_agent_execution_authorized:false,
   production_authorized:false
 });
}

// An explicit reviewer selection is a declared preference, not identity proof,
// approval for speech, or evidence that model behavior improved.
export function reviewCoachingPreference(input){
 if(!exact(input,['schema','case_id','turn','selection'])||
    input.schema!=='evercraft.bella.synthetic-preference.v1'||
    !['candidate','rejected','neither'].includes(input.selection)||
    !Number.isSafeInteger(input.turn)||input.turn<1)
   throw Error('invalid_coaching_preference');
 const replay=replayCoachingCase(input.case_id);
 const row=replay.turns[input.turn-1];
 if(!row)throw Error('invalid_coaching_turn');
 const digest=text=>createHash('sha256').update(text,'utf8').digest('hex');
 return Object.freeze({
   schema:'evercraft.bella.synthetic-preference-review.v1',
   case_id:input.case_id,turn:input.turn,declared_selection:input.selection,
   candidate_sha256:digest(row.coaching_candidate),
   rejected_sha256:digest(row.rejected_example),
   original_review_key:row.decision.review_key,
   disposition:input.selection==='candidate'?'candidate_preferred_for_review':'hold_wording_for_review',
   reviewer_identity_verified:false,
   preference_persisted:false,
   speech_authorized:false,model_training_performed:false,
   production_authorized:false
 });
}

// Version-bound display cards. A reviewer must return the digest they actually
// received, not have the receiver silently attach today's wording to an old vote.
export function coachingReviewCard(caseId,turn){
 if(!Number.isSafeInteger(turn)||turn<1)throw Error('invalid_coaching_turn');
 const row=replayCoachingCase(caseId).turns[turn-1];
 if(!row)throw Error('invalid_coaching_turn');
 const card={schema:'evercraft.bella.synthetic-review-card.v1',case_id:caseId,turn,
   caller:row.caller,candidate:row.coaching_candidate,rejected:row.rejected_example,
   original_review_key:row.decision.review_key};
 return Object.freeze({...card,card_sha256:createHash('sha256').update(JSON.stringify(card)).digest('hex')});
}
export function reviewBoundCoachingPreference(input){
 if(!exact(input,['schema','case_id','turn','selection','card_sha256'])||
    input.schema!=='evercraft.bella.synthetic-preference.v2'||
    typeof input.card_sha256!=='string'||!/^[a-f0-9]{64}$/.test(input.card_sha256))
    throw Error('invalid_bound_coaching_preference');
 const review=reviewCoachingPreference({schema:'evercraft.bella.synthetic-preference.v1',
   case_id:input.case_id,turn:input.turn,selection:input.selection});
 const current=coachingReviewCard(input.case_id,input.turn);
 const matched=input.card_sha256===current.card_sha256;
 return Object.freeze({...review,schema:'evercraft.bella.synthetic-bound-preference-review.v1',
   submitted_card_sha256:input.card_sha256,current_card_sha256:current.card_sha256,
   wording_version_matched:matched,
   disposition:matched?review.disposition:'stale_wording_hold_for_review',
   reviewer_identity_verified:false,preference_persisted:false});
}
// Produce the next review queue from explicitly submitted, version-bound votes.
// Conflicting or stale votes remain held; no vote is silently treated as consent.
// This is scheduling of review items in memory only, not a scheduler or training run.
export function buildCoachingReviewQueue(inputs){
 if(!Array.isArray(inputs)||inputs.length>120)throw Error('invalid_coaching_review_batch');
 const groups=new Map();
 for(const input of inputs){
   const r=reviewBoundCoachingPreference(input);
   const key=r.case_id+':'+r.turn;
   const group=groups.get(key)||[];
   group.push(r);groups.set(key,group);
 }
 const items=coachingCases.flatMap(c=>c.turns.map((_,i)=>{
   const card=coachingReviewCard(c.id,i+1);
   const group=groups.get(c.id+':'+(i+1))||[];
   const stale=group.some(r=>!r.wording_version_matched);
   const negative=group.some(r=>r.declared_selection!=='candidate');
   const state=stale?'stale_feedback_recheck':negative?'revise_wording':group.length?'preferred_for_review':'awaiting_feedback';
   return {card,state,declared_vote_count:group.length};
 }));
 const rank={stale_feedback_recheck:0,revise_wording:1,awaiting_feedback:2,preferred_for_review:3};
 items.sort((a,b)=>rank[a.state]-rank[b.state]);
 return {schema:'evercraft.bella.synthetic-coaching-review-queue.v1',items,
   reviewer_identity_verified:false,preference_persisted:false,
   model_training_performed:false,speech_authorized:false,production_authorized:false};
}
