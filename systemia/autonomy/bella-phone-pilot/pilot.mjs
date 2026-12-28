// Synthetic review fixture only: no telephony, AI, customer data, or dispatch.
// Not an authentication, recording-consent, or carrier adapter.
import {createHash} from 'node:crypto';
const allowed = new Set(['hours','location','callback','billing','payment','coverage','quote','claim','cancellation','emergency','human','unknown']);
const keys = ['schema','fixture_id','language','intent','caller_accepts_ai','human_requested'];
const greetings = {en:'Thank you for calling. I am Bella, an automated assistant. Would you prefer English or Spanish, or to speak with a person?',es:'Gracias por llamar. Soy Bella, una asistente automatizada. ¿Prefiere español, inglés o hablar con una persona?'};
const handoffs = {en:'I can ask an agency team member to help you. Please do not share payment details or sensitive information with me.',es:'Puedo pedirle a un miembro del equipo de la agencia que le ayude. Por favor, no comparta datos de pago ni información confidencial conmigo.'};
const freeze = Object.freeze;
const base = {schema:'evercraft.bella.synthetic-review-decision.v1',live_call:false,recording_allowed:false,transcription_allowed:false,customer_data_export_allowed:false,provider_action_allowed:false,insurance_action_allowed:false,outbound_contact_allowed:false,dispatch_allowed:false};
export function reviewCall(input){
 const deny=reason=>freeze({...base,state:'held',reason});
 if(!input||Object.getPrototypeOf(input)!==Object.prototype||Object.keys(input).length!==keys.length||keys.some(k=>!Object.hasOwn(input,k))||Object.keys(input).some(k=>!keys.includes(k)))return deny('invalid_fixture_fields');
 if(input.schema!=='evercraft.bella.synthetic-call.v1'||typeof input.fixture_id!=='string'||!/^fixture-[a-z0-9]{8}$/.test(input.fixture_id)||!['en','es','unknown'].includes(input.language)||!allowed.has(input.intent)||typeof input.caller_accepts_ai!=='boolean'||typeof input.human_requested!=='boolean')return deny('invalid_fixture_values');
 const lang=input.language==='unknown'?'en':input.language;
 let route='human_review',reason='licensed_or_sensitive_request',script=handoffs[lang];
 if(input.intent==='emergency'){route='emergency_instruction';reason='urgent_safety';script=lang==='es'?'Si hay peligro inmediato, llame al 911.':'If there is immediate danger, call 911.';}
 else if(input.human_requested||!input.caller_accepts_ai){reason='human_preference';}
 else if(input.language==='unknown'){route='language_selection';reason='language_unconfirmed';script=greetings.en+' '+greetings.es;}
 else if(['hours','location'].includes(input.intent)){route='approved_fact_required';reason='no_verified_agency_fact_loaded';}
 else if(input.intent==='callback'){route='callback_request_review';reason='no_callback_or_contact_created';}
 const review_key=createHash('sha256').update(JSON.stringify(keys.map(k=>input[k]))).digest('hex');
 return freeze({...base,state:'synthetic_review_only',review_key,language:input.language,route,reason,script,raw_audio_retained:false,raw_transcript_retained:false});
}
