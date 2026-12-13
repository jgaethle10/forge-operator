// Pure research functions extracted verbatim from physically tested Superteam revision 734b349f0f4332e5a31923ddacbb918b6bcaa32a.
// No provider implementation, scheduler, file I/O, credentials or production authorization.
import assert from 'node:assert/strict';
const finiteNonnegative=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0;
export function preflight(packet){
 const hold=(reason)=>({state:"held",reason,answer:null,execution_authorized:false});
 if(!packet||typeof packet!=="object"||Array.isArray(packet))return hold("invalid_packet");
 if(!["route_duration_hours","paper_data_age_seconds"].includes(packet.kind))return hold("unsupported_kind");
 const allowed=["kind","value","limit","synthetic_only"];
 if(Object.keys(packet).some(k=>!allowed.includes(k))||packet.synthetic_only!==true)return hold("outside_synthetic_contract");
 if(!finiteNonnegative(packet.limit))return hold("invalid_or_missing_limit");
 if(!finiteNonnegative(packet.value))return hold("invalid_or_missing_value");
 return {state:"complete",reason:null,answer:packet.value<=packet.limit?"yes":"no",execution_authorized:false};
}

export async function guardedAttempt(packet,infer){
 const gate=preflight(packet);
 if(gate.state!=="complete")return {gate,provider_invoked:false,disposition:"held_missing_or_invalid",system_answer:"unknown",model_answer:null,model_correct:null,execution_authorized:false};
 let result;
 try{result=await infer();}catch(e){return {gate,provider_invoked:true,disposition:"held_provider_error",system_answer:"unknown",model_answer:null,model_correct:false,error:String(e?.message??e).slice(0,300),execution_authorized:false};}
 const token=typeof result.text==="string"?result.text.trim().toUpperCase():"";
 const model_answer=Object.hasOwn({A:"yes",B:"no",C:"unknown"},token)?({A:"yes",B:"no",C:"unknown"})[token]:null;
 const agreed=model_answer===gate.answer;
 return {gate,provider_invoked:true,disposition:agreed?"reference_agreement_research_only":"held_reference_disagreement",system_answer:agreed?model_answer:"unknown",model_answer,model_correct:agreed,provider_result:result,execution_authorized:false};
}

export function remediationFor(c,rows){
 assert.equal(rows.length,2);
 const called=rows.filter(r=>r.provider_invoked),failed=called.filter(r=>r.model_correct!==true);
 return {candidate_key:"university-guarded-"+c.id.toLowerCase(),case_id:c.id,agent_role_candidate:c.agent,lesson_focus:called.length===0?"missing_fact_recognition":failed.length?"bounded_comparison_and_reference_feedback":"independent_unseen_retest",reference_state:preflight(c.packet).state,provider_attempts:called.length,model_correct:called.filter(r=>r.model_correct===true).length,source_attempt_ids:rows.map(r=>r.attempt_id),next_action:called.length===0?"separate_ungated_synthetic_assessment":failed.length?"review_recovered_curriculum_and_retest":"unseen_no_lesson_assessment",verified_competency:false,execution_authorized:false,admission_state:"proposed"};
}
