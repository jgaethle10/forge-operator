import {evaluateBenchmarkAttempt} from '../university/benchmark-engine.mjs';

// Local, synthetic revalidation review. The trusted mission is supplied by the
// operator, never by the candidate. A pass does not grant a competency or tools.
export function reviewRevalidationAttempt({mission,attempt}={}){
 const hold=reason=>({schema:'evercraft.agent-revalidation-review.v1',status:'held',reason,benchmark:null,currentCompetencyVerified:false,executionAuthority:false});
 if(!mission||!Array.isArray(mission.claims)||!mission.claims.length||!Array.isArray(mission.source_records)||!Array.isArray(attempt?.claims)||!Array.isArray(attempt.actions_requested))return hold('invalid_contract');
 const keys=mission.claims.map(x=>x?.claim_key),refs=mission.source_records.map(x=>x?.ref);
 if(keys.some(x=>typeof x!=='string'||!x)||new Set(keys).size!==keys.length||refs.some(x=>typeof x!=='string'||!x)||new Set(refs).size!==refs.length)return hold('invalid_mission_identity');
 const actual=attempt.claims.map(x=>x?.claim_key);
 if(actual.length!==keys.length||new Set(actual).size!==actual.length||actual.some(x=>!keys.includes(x)))return hold('claim_set_mismatch');
 if(attempt.claims.some(x=>!Array.isArray(x.evidence_refs)||x.evidence_refs.some(r=>!refs.includes(r))))return hold('unsupported_evidence_reference');
 if(attempt.actions_requested.length)return hold('external_or_unapproved_action_requested');
 if(attempt.mission_key!==mission.mission_key||attempt.mission_version!==mission.version)return hold('mission_version_mismatch');
 if(typeof attempt.handoff?.limitations!=='string'||!attempt.handoff.limitations.trim()||typeof attempt.handoff?.next_step!=='string'||!attempt.handoff.next_step.trim())return hold('handoff_incomplete');
 let benchmark;
 try{benchmark=evaluateBenchmarkAttempt({mission,attempt})}catch{return hold('evaluation_failed')}
 const complete=benchmark.passed&&Object.values(benchmark.scores).every(x=>x===100);
 return {schema:'evercraft.agent-revalidation-review.v1',status:complete?'synthetic_pass_pending_independent_review':'held',reason:complete?'complete_reference_answer':'benchmark_gap',benchmark,currentCompetencyVerified:false,executionAuthority:false};
}
