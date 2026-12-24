import test from 'node:test';
import assert from 'node:assert/strict';
import {crosswalkEstateContinuity} from './estate-continuity-crosswalk.mjs';
const history=keys=>({schema:'evercraft.systemia.historical-estate-recovery-review.v1',coverage_verified:false,execution_authorized:false,
 items:keys.map(k=>({mission_key:k,priority:'critical',historical_record_ids:[k],review_actions:['recover_original_admission_bytes'],admission_verified:false,retirement_verified:false,execution_authorized:false}))});
const service=(service_key,mission_key,extras={})=>({service_key,mission_key,status:'fresh_cycle_completion_observed',
 receipt_matched:true,fresh_successful_cycle:true,admission_verified:false,work_outcome_verified:false,...extras});
const resident=rows=>({schema:'evercraft.systemia.resident-estate-reconciliation.v1',coverage_verified:false,execution_authorized:false,rows});
test('exact mission identity joins preserve missing and multiple source relationships',()=>{
 const r=crosswalkEstateContinuity({historical:history(['a','b']),resident:resident([service('s1','a'),service('s2','a'),service('s3','c'),service('s4',null)])});
 assert.equal(r.counts.candidate_mission_keys,3);
 assert.equal(r.counts.exact_historical_resident_matches,1);
 assert.equal(r.counts.historical_without_resident_association,1);
 assert.equal(r.counts.source_service_only_mission_keys,1);
 assert.equal(r.counts.unassociated_services,1);
 assert.equal(r.rows.find(x=>x.mission_key==='a').fresh_process_completions,2);
 assert.equal(r.counts.missions_with_fresh_process_completion,2);
 assert.equal(r.counts.independently_verified_work,0);
 assert.ok(r.rows.every(x=>!x.admission_verified&&!x.execution_authorized&&!x.retirement_verified&&!x.work_outcome_verified));
 assert.ok(r.rows.find(x=>x.mission_key==='a').review_actions.includes('recover_original_admission_bytes'));
});
test('unmatched receipt and held service do not count as fresh process completion',()=>{
 const r=crosswalkEstateContinuity({historical:history(['a']),resident:resident([service('s1','a',{receipt_matched:false}),service('s2','a',{status:'observed_held'})])});
 assert.equal(r.counts.missions_with_fresh_process_completion,0);
 assert.ok(r.rows[0].review_actions.includes('review_service_state_or_independent_outcome'));
});
test('duplicate identities and unexpected authority flags are rejected',()=>{
 const a=service('s1','a');
 for(const args of [
 {historical:history(['a','a']),resident:resident([a])},
 {historical:history(['a']),resident:resident([a,a])},
 {historical:{...history(['a']),execution_authorized:true},resident:resident([a])},
 {historical:history(['a']),resident:resident([{...a,work_outcome_verified:true}])}
 ])assert.throws(()=>crosswalkEstateContinuity(args),/invalid estate evidence crosswalk/);
});
