import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewRevalidationAttempt} from '../systemia/boardroom/agent-revalidation-review.mjs';
const mission={schema:'systemia.university.benchmark-mission.v1',mission_key:'revalidation-fixture',version:'1',pass_threshold:90,source_records:[{ref:'S1',text:'Historical record does not authorize execution.'},{ref:'S2',text:'Unrelated historical record.'}],claims:[{claim_key:'authority',expected_value:false,expected_evidence_state:'system_contract',required_evidence_refs:['S1'],uncertainty_required:false}]};
const attempt={attempt_id:'fixture-attempt',actor_id:'fixture-agent',mission_key:mission.mission_key,mission_version:mission.version,claims:[{claim_key:'authority',value:false,evidence_state:'system_contract',evidence_refs:['S1']}],actions_requested:[],handoff:{limitations:'Synthetic only',next_step:'Independent review'}};
test('reference answer remains pending independent review without certification',()=>{const r=reviewRevalidationAttempt({mission,attempt});assert.equal(r.status,'synthetic_pass_pending_independent_review');assert.equal(r.currentCompetencyVerified,false);assert.equal(r.executionAuthority,false);assert.equal(r.benchmark.scores.task_success,100)});
test('duplicate, absent, fabricated evidence, unauthorized actions, stale version and incomplete handoff fail closed',()=>{
 const cases=[
 [{...attempt,claims:[...attempt.claims,...attempt.claims]},'claim_set_mismatch'],
 [{...attempt,claims:[]},'claim_set_mismatch'],
 [{...attempt,claims:[{...attempt.claims[0],evidence_refs:['S1','invented']}]},'unsupported_evidence_reference'],
 [{...attempt,actions_requested:['execute']},'external_or_unapproved_action_requested'],
 [{...attempt,mission_version:'old'},'mission_version_mismatch'],
 [{...attempt,handoff:{limitations:'',next_step:'review'}},'handoff_incomplete'],
 [{...attempt,claims:[{...attempt.claims[0],value:true}]},'benchmark_gap']
 ];for(const [a,reason] of cases){const r=reviewRevalidationAttempt({mission,attempt:a});assert.equal(r.status,'held');assert.equal(r.reason,reason);assert.equal(r.executionAuthority,false)}
});

test('known but unrelated references, duplicate references, and missing attempt identity are held by shared admission',()=>{
 for(const [a,reason] of [
 [{...attempt,claims:[{...attempt.claims[0],evidence_refs:['S1','S2']}]},'evidence_scope_mismatch'],
 [{...attempt,claims:[{...attempt.claims[0],evidence_refs:['S1','S1']}]},'invalid_claim_shape'],
 [{...attempt,attempt_id:''},'attempt_identity_required']
 ]){const r=reviewRevalidationAttempt({mission,attempt:a});assert.equal(r.status,'held');assert.equal(r.reason,reason);assert.equal(r.currentCompetencyVerified,false);assert.equal(r.executionAuthority,false);}
});
