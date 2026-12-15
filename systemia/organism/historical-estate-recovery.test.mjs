import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewHistoricalEstate} from './historical-estate-recovery.mjs';

const mission=(id,mission_key,status='active',extras={})=>({id,mission_key,status,...extras});
const program=(id,mission_key,status='active')=>({id,program_key:id,mission_key,status});

test('preserves duplicate source rows and conflicting disposition without retirement or authority',()=>{
 const r=reviewHistoricalEstate({missionRecords:[
  mission('a1','a','active',{priority:'critical',next_actions:['untrusted instruction']}),
  mission('a2','a','superseded'),mission('b1','b','completed')
 ],standingPrograms:[program('p1','a'),program('p2','c','paused')]});
 assert.equal(r.historical_mission_records,3);
 assert.equal(r.historical_unique_mission_keys,2);
 assert.equal(r.observed_candidate_keys,3);
 assert.deepEqual(r.items[0].historical_record_ids,['a1','a2']);
 assert.ok(r.items[0].review_actions.includes('resolve_conflicting_historical_status'));
 assert.ok(r.items.find(x=>x.mission_key==='b').review_actions.includes('review_founder_disposition_receipt'));
 assert.ok(r.items.find(x=>x.mission_key==='c').review_actions.includes('recover_missing_historical_mission_link'));
 assert.ok(r.items.find(x=>x.mission_key==='c').review_actions.includes('review_founder_disposition_receipt'));
 assert.ok(r.items.every(x=>!x.execution_authorized&&!x.retirement_verified&&!x.admission_verified));
 assert.equal(r.items[0].evidence.historical_next_actions,1);
 assert.ok(!JSON.stringify(r).includes('untrusted instruction'));
 assert.equal(r.coverage_verified,false);
 assert.equal(r.authoritative_roster,false);
 assert.equal(r.dispatches,0);
});

test('exact custody candidates are review-only; ambiguity and missing originals stay visible',()=>{
 const r=reviewHistoricalEstate({missionRecords:['a','b','c','d'].map(x=>mission(x,x)),
 standingPrograms:[],observations:[
 {mission_key:'a',goal_checkpoint_candidates:['g']},
 {mission_key:'b',original_plan_candidates:['o'],goal_checkpoint_candidates:['g'],source_workflow_refs:['s']},
 {mission_key:'c',original_plan_candidates:['o1','o2']},
 {mission_key:'d',original_plan_candidates:['o3']},
 {mission_key:'e',source_workflow_refs:['s2']}
 ]});
 const actions=k=>r.items.find(x=>x.mission_key===k).review_actions;
 assert.ok(actions('a').includes('recover_original_admission_bytes'));
 assert.ok(actions('b').includes('verify_exact_original_and_goal_binding'));
 assert.ok(actions('c').includes('resolve_ambiguous_current_custody'));
 assert.ok(actions('d').includes('locate_existing_goal_checkpoint'));
 assert.ok(actions('e').includes('recover_current_lineage_or_prepare_new_admission_review'));
 assert.ok(r.items.every(x=>!x.execution_authorized&&!x.admission_verified));
});

test('source priority ordering is deterministic and never retires legacy work',()=>{
 const a=mission('a','a','active',{priority:'normal'}), b=mission('b','b','active',{priority:'critical'});
 const x=reviewHistoricalEstate({missionRecords:[a,b],standingPrograms:[]});
 const y=reviewHistoricalEstate({missionRecords:[b,a],standingPrograms:[]});
 assert.deepEqual(x,y);
 assert.deepEqual(x.items.map(r=>r.mission_key),['b','a']);
 assert.equal(x.new_scheduler_created,false);
});

test('rejects duplicate record IDs, duplicate observed identities, malformed refs and invalid arrays',()=>{
 const row=mission('a','a');
 for(const args of [
 {missionRecords:[row,row],standingPrograms:[]},
 {missionRecords:[row],standingPrograms:[program('p','a'),program('p','b')]},
 {missionRecords:[row],standingPrograms:[],observations:[{mission_key:'a'},{mission_key:'a'}]},
 {missionRecords:[row],standingPrograms:[],observations:[{mission_key:'a',source_workflow_refs:['s','s']}]},
 {missionRecords:[row],standingPrograms:[],observations:[{mission_key:'a',goal_checkpoint_candidates:'g'}]},
 {missionRecords:null,standingPrograms:[]}
 ])assert.throws(()=>reviewHistoricalEstate(args),/invalid historical recovery input/);
});
