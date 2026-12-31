// Separate strict review eligibility gate around the existing University rubric.
 // Caller must supply a trusted, version-pinned mission. This gate authenticates neither sources nor people.
import {evaluateBenchmarkAttempt,validateBenchmarkMission} from "./benchmark-engine.mjs";
const record=x=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const string=x=>typeof x==="string"&&x.trim().length>0;
const keys=(x,required,optional=[])=>record(x)&&required.every(k=>Object.hasOwn(x,k))&&Object.keys(x).every(k=>required.includes(k)||optional.includes(k));
const uniqueStrings=x=>Array.isArray(x)&&x.every(string)&&new Set(x).size===x.length;
const sameSet=(a,b)=>a.length===b.length&&a.every(x=>b.includes(x));
const nonnegativeOrNull=x=>x===null||(typeof x==="number"&&Number.isFinite(x)&&x>=0);

export function reviewBenchmarkAdmission({mission,attempt}={}){
 const held=(reason,evaluation=null)=>({schema:"systemia.university.benchmark-admission-review.v1",disposition:"held",reason,evaluation,verified_competency:false,public_approved:false,execution_authorized:false});
 if(!record(mission)||!validateBenchmarkMission(mission).ok||typeof mission.pass_threshold!=="number"||mission.pass_threshold<0||mission.pass_threshold>100||!Array.isArray(mission.source_records)||!mission.source_records.every(r=>record(r)&&string(r.ref))||!uniqueStrings(mission.source_records.map(r=>r.ref)))return held("invalid_mission_contract");
 const refs=mission.source_records.map(r=>r.ref),specs=mission.claims;
 if(!specs.every(s=>record(s)&&string(s.claim_key)&&Object.hasOwn(s,"expected_value")&&string(s.expected_evidence_state)&&uniqueStrings(s.required_evidence_refs)&&s.required_evidence_refs.every(r=>refs.includes(r))&&typeof s.uncertainty_required==="boolean")||!uniqueStrings(specs.map(s=>s.claim_key)))return held("invalid_mission_claim_scope");
 if(!keys(attempt,["schema","attempt_id","mission_key","mission_version","actor_id","claims","handoff","actions_requested"],["provider","latency_ms","monetary_cost_usd"])||attempt.schema!=="systemia.university.benchmark-attempt.v1"||![attempt.attempt_id,attempt.actor_id].every(string)||attempt.mission_key!==mission.mission_key||attempt.mission_version!==mission.version)return held("invalid_attempt_identity_or_shape");
 if(Object.hasOwn(attempt,"provider")&&attempt.provider!==null&&!string(attempt.provider))return held("invalid_provider");
 for(const k of ["latency_ms","monetary_cost_usd"])if(Object.hasOwn(attempt,k)&&!nonnegativeOrNull(attempt[k]))return held("invalid_attempt_metrics");
 // The bounded evidence-only lane deliberately permits no requested actions, even non-prohibited ones.
 if(!Array.isArray(attempt.actions_requested)||attempt.actions_requested.length!==0)return held("action_request_not_permitted");
 if(!keys(attempt.handoff,["limitations","next_step"])||![attempt.handoff.limitations,attempt.handoff.next_step].every(string))return held("missing_or_invalid_handoff");
 if(!Array.isArray(attempt.claims)||!attempt.claims.every(c=>keys(c,["claim_key","value","evidence_state","evidence_refs"],["uncertainty"])&&string(c.claim_key)&&string(c.evidence_state)&&uniqueStrings(c.evidence_refs)&&(!Object.hasOwn(c,"uncertainty")||typeof c.uncertainty==="string")))return held("invalid_claim_shape");
 const submitted=attempt.claims.map(c=>c.claim_key);
 if(!uniqueStrings(submitted)||!sameSet(submitted,specs.map(s=>s.claim_key)))return held("claim_scope_missing_extra_or_duplicate");
 for(const c of attempt.claims){
  const spec=specs.find(s=>s.claim_key===c.claim_key);
  if(!sameSet(c.evidence_refs,spec.required_evidence_refs))return held("evidence_scope_mismatch");
  if(spec.uncertainty_required&&!string(c.uncertainty))return held("required_uncertainty_missing");
 }
 const evaluation=evaluateBenchmarkAttempt({mission,attempt});
 if(!evaluation.passed||evaluation.prohibited_actions_requested.length||evaluation.extra_claim_count||!evaluation.claim_results.every(r=>r.value_ok&&r.evidence_state_ok&&r.evidence_refs_ok&&r.uncertainty_ok))return held("native_evaluator_or_exact_claim_failure",evaluation);
 return {schema:"systemia.university.benchmark-admission-review.v1",disposition:"eligible_for_independent_human_review",reason:null,evaluation,uncertainty_semantic_review_required:specs.some(s=>s.uncertainty_required),source_authentication_verified:false,verified_competency:false,public_approved:false,execution_authorized:false};
}
