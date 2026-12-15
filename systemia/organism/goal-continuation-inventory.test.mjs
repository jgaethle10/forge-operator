import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,chmod,symlink,readFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {admitMission} from '../control-plane/control-plane.mjs';
import {createCapabilityRegistry} from './capability-runtime.mjs';
import {startGoalWork,recordGoalOutcome} from './goal-runtime.mjs';
import {reconcileContinuationInventory,runPrivateCompanyInventory,prepareCompanyInventoryBindings,stageCompanyInventoryBindings,prepareScopedContinuationWork} from './goal-continuation-inventory.mjs';
const now=new Date('2026-12-10T20:00:00Z');
const sha=b=>createHash('sha256').update(b).digest('hex');
async function fixture(fn){
 const dir=await mkdtemp(join(tmpdir(),'continuation-census-'));await chmod(dir,0o700);
 let calls=0;
 const registry=createCapabilityRegistry([{capability_key:'probe',work_types:['research','payment'],authority:'read-only',execute:async()=>{calls++;throw Error('must not execute');}}]);
 const plan=admitMission({request:{mission_key:'alpha',objective:'Census test',tasks:[
  {work_key:'one',title:'Read source',work_type:'research'},
  {work_key:'two',title:'Review result',work_type:'research',dependency_keys:['one']},
  {work_key:'pay',title:'Payment',work_type:'payment'}]},now});
 const raw=JSON.stringify(plan);
 await writeFile(join(dir,'admission.json'),raw,{mode:0o600});
 await writeFile(join(dir,'goal.json'),JSON.stringify(plan.goal),{mode:0o600});
 const row={mission_key:'alpha',admission_relpath:'admission.json',goal_relpath:'goal.json',admission_sha256:sha(raw)};
 const opts={authorityRoot:dir,expectedMissionKeys:['alpha','missing'],records:[row,{mission_key:'discovered'}],registry,now};
 try{await fn({dir,opts,row,plan,calls:()=>calls});}finally{await rm(dir,{recursive:true,force:true});}
}
test('reconciles actual Systemia plan and checkpoint without counting discovered or missing as admitted',async()=>{
 await fixture(async({dir,opts,calls})=>{
  const original=await readFile(join(dir,'goal.json'),'utf8');
  const out=await reconcileContinuationInventory(opts);
  const a=out.rows.find(r=>r.mission_key==='alpha');
  assert.equal(a.status,'candidate_review_required');
  assert.deepEqual(a.candidate_work,[{work_key:'one',capability_key:'probe'}]);
  assert.equal(out.rows.find(r=>r.mission_key==='missing').status,'missing_inventory_binding');
  assert.equal(out.rows.find(r=>r.mission_key==='discovered').status,'discovered_admission_unverified');
  assert.equal(out.expected_set_fully_reconciled,false);
  assert.equal(out.coverage_verified,false);assert.equal(out.execution_authorized,false);assert.equal(calls(),0);
  assert.equal(await readFile(join(dir,'goal.json'),'utf8'),original);
 });
});
test('completed dependency evidence selects successor, never payment or execution',async()=>{
 await fixture(async({dir,opts,plan,calls})=>{
  const active=startGoalWork({state:plan.goal,workKey:'one',now});
  const done=recordGoalOutcome({state:active,workKey:'one',expectedAttempt:1,result:'complete',receiptRef:'fixture:one',now});
  await writeFile(join(dir,'goal.json'),JSON.stringify(done));
  const out=await reconcileContinuationInventory(opts);
  assert.deepEqual(out.rows.find(r=>r.mission_key==='alpha').candidate_work,[{work_key:'two',capability_key:'probe'}]);
  assert.equal(calls(),0);
 });
});
test('holds changed admission bytes, plan drift, nonprivate paths and duplicate bindings',async()=>{
 await fixture(async({dir,opts,row,plan,calls})=>{
  const check=async o=>assert.equal((await reconcileContinuationInventory(o)).rows.find(r=>r.mission_key==='alpha').status,'source_or_admission_held');
  await check({...opts,records:[{...row,admission_sha256:'0'.repeat(64)}]});
  const altered=structuredClone(plan.goal);altered.tasks[0].work_type='payment';
  await writeFile(join(dir,'goal.json'),JSON.stringify(altered));await check(opts);
  await writeFile(join(dir,'goal.json'),JSON.stringify(plan.goal));
  await chmod(join(dir,'goal.json'),0o644);await check(opts);
  await chmod(join(dir,'goal.json'),0o600);
  await symlink(join(dir,'goal.json'),join(dir,'alias.json'));
  await check({...opts,records:[{...row,goal_relpath:'alias.json'}]});
  await assert.rejects(()=>reconcileContinuationInventory({...opts,records:[row,{...row,mission_key:'other'}]}),/duplicate/);
  assert.equal(calls(),0);
 });
});

async function exportFixture(fn){
 await fixture(async({dir,opts,row,calls})=>{
  const shared=await mkdtemp(join(tmpdir(),'company-shared-'));
  const privateDir=join(dir,'kaidance-rd-continuity');
  const latest=join(privateDir,'company-inventory-latest.json');
  await mkdir(privateDir,{mode:0o700});
  const expected=JSON.stringify({schema:'evercraft.systemia.expected-mission-set.v1',
   source_ref:'fixture:separate-roster',observed_at:now.toISOString(),mission_keys:opts.expectedMissionKeys});
  await writeFile(join(privateDir,'company-expected-missions.json'),expected,{mode:0o600});
  const binding={schema:'evercraft.systemia.company-inventory-bindings.v1',
   scope:'all_estate_observation',enabled:true,expected_sha256:sha(expected),records:opts.records};
  const bindingPath=join(privateDir,'company-inventory-bindings.json');
  await writeFile(bindingPath,JSON.stringify(binding),{mode:0o600});
  const config={enabled:true,tick:Math.floor(+now/300000),now,root:process.cwd(),
   outDir:join(shared,'company'),authorityRoot:dir};
  try{await fn({config,latest,binding,bindingPath,calls,dir});}
  finally{await rm(shared,{recursive:true,force:true});}
 });
}
test('private company observer exports actual admission readback with separate roster, no registry or execution',async()=>{
 await exportFixture(async({config,latest,calls})=>{
  assert.deepEqual(await runPrivateCompanyInventory(config),{status:'private_observation_written'});
  const out=JSON.parse(await readFile(latest,'utf8'));
  assert.equal(out.company_tick,config.tick);
  assert.equal(out.rows.find(x=>x.mission_key==='alpha').status,'admission_checkpoint_reconciled_registry_unbound');
  assert.equal(out.rows.find(x=>x.mission_key==='missing').status,'missing_inventory_binding');
  assert.equal(out.registry_bound,false);assert.equal(out.coverage_verified,false);
  assert.equal(out.live_capacity_verified,false);assert.equal(out.dispatches,0);assert.equal(calls(),0);
 });
});
test('CI, duplicate ticks, missing opt-in and mismatched roster cannot export a fresh observation',async()=>{
 await exportFixture(async({config,latest,binding,bindingPath})=>{
  assert.deepEqual(await runPrivateCompanyInventory({...config,githubActions:true}),{status:'not_configured'});
  assert.deepEqual(await runPrivateCompanyInventory({...config,duplicate:true}),{status:'duplicate_tick'});
  await writeFile(bindingPath,JSON.stringify({...binding,enabled:false}));
  assert.deepEqual(await runPrivateCompanyInventory(config),{status:'held'});
  await writeFile(bindingPath,JSON.stringify({...binding,expected_sha256:'0'.repeat(64)}));
  assert.deepEqual(await runPrivateCompanyInventory(config),{status:'held'});
  await assert.rejects(()=>readFile(latest),{code:'ENOENT'});
 });
});
test('private output does not follow symlinks or accept repository/shared overlap',async()=>{
 await exportFixture(async({config,latest,dir})=>{
  const target=join(dir,'goal.json'),original=await readFile(target,'utf8');
  await symlink(target,latest);
  assert.deepEqual(await runPrivateCompanyInventory(config),{status:'held'});
  assert.equal(await readFile(target,'utf8'),original);
  assert.deepEqual(await runPrivateCompanyInventory({...config,root:dir}),{status:'held'});
 });
});

import {preserveOriginalAdmission} from '../control-plane/admission-custody.mjs';
async function prepareFixture(fn){
 await exportFixture(async({dir,config,bindingPath,calls})=>{
  await mkdir(join(dir,'originals'),{mode:0o700});
  const raw=await readFile(join(dir,'admission.json'));
  const a=await preserveOriginalAdmission({authorityRoot:dir,relativeDirectory:'originals',
   repositoryRoot:process.cwd(),originalBytes:raw});
  const locators={schema:'evercraft.systemia.owner-goal-locators.v1',source_ref:'fixture:owner-locators',
   records:[{mission_key:'alpha',source_ref:'fixture:goal',goal_relpath:'goal.json',admission_sha256:a.admission_sha256},
    {mission_key:'discovered',source_ref:'fixture:history'}]};
  const loc=join(dir,'locators.json');
  await writeFile(loc,JSON.stringify(locators),{mode:0o600});
  const options={authorityRoot:dir,repositoryRoot:process.cwd(),originalDirectory:'originals',
   locatorRelativePath:'locators.json',now};
  try{await fn({dir,config,bindingPath,loc,locators,options,calls,a});}finally{}
 });
}
test('custody-to-canonical-goal preparation preserves gaps and stages disabled candidate only',async()=>{
 await prepareFixture(async({dir,bindingPath,options,calls,a})=>{
  const live=await readFile(bindingPath,'utf8');
  const out=await prepareCompanyInventoryBindings(options);
  assert.equal(out.enabled,false);
  assert.deepEqual(out.records[0],{mission_key:'alpha',goal_relpath:'goal.json',
   admission_relpath:a.admission_relpath,admission_sha256:a.admission_sha256});
  assert.equal(out.preparation.rows.find(x=>x.mission_key==='missing').status,'owner_locator_missing');
  assert.equal(out.preparation.rows.find(x=>x.mission_key==='discovered').status,'original_or_goal_locator_missing');
  assert.equal(out.preparation.coverage_verified,false);
  assert.deepEqual(await stageCompanyInventoryBindings(options),{status:'disabled_candidate_staged',
   expected_count:2,matched_count:1,coverage_verified:false,execution_authorized:false});
  const file=join(dir,'kaidance-rd-continuity','company-inventory-bindings.candidate.json');
  const bytes=await readFile(file,'utf8');
  assert.equal(JSON.parse(bytes).enabled,false);
  await assert.rejects(()=>stageCompanyInventoryBindings(options),{code:'EEXIST'});
  assert.equal(await readFile(file,'utf8'),bytes);assert.equal(await readFile(bindingPath,'utf8'),live);
  assert.equal(calls(),0);
 });
});
test('never invents missing original, selects alternate admission, or promotes incompatible goal',async()=>{
 await prepareFixture(async({dir,loc,locators,options})=>{
  const altered=structuredClone(locators);
  altered.records[0].admission_sha256='0'.repeat(64);
  await writeFile(loc,JSON.stringify(altered));
  let out=await prepareCompanyInventoryBindings(options);
  assert.deepEqual(out.records[0],{mission_key:'alpha'});
  assert.equal(out.preparation.rows[0].status,'original_or_checkpoint_missing');
  await writeFile(loc,JSON.stringify(locators));
  const state=JSON.parse(await readFile(join(dir,'goal.json'),'utf8'));state.tasks[0].work_type='payment';
  await writeFile(join(dir,'goal.json'),JSON.stringify(state));
  out=await prepareCompanyInventoryBindings(options);
  assert.equal(out.preparation.rows[0].status,'source_or_admission_held');
  assert.deepEqual(out.records[0],{mission_key:'alpha'});
 });
});
test('stale roster, duplicate goal locators and invalid custody scope fail closed',async()=>{
 await prepareFixture(async({loc,locators,options})=>{
  await assert.rejects(()=>prepareCompanyInventoryBindings({...options,now:new Date(+now+86400001)}),/stale/);
  await writeFile(loc,JSON.stringify({...locators,records:[locators.records[0],
   {...locators.records[0],mission_key:'duplicate'}]}));
  await assert.rejects(()=>prepareCompanyInventoryBindings(options),/duplicate/);
  await assert.rejects(()=>prepareCompanyInventoryBindings({...options,originalDirectory:'../escape'}),/invalid/);
 });
});

import {runAdmittedGoalContinuation} from './goal-continuation-cycle.mjs';
import {executePersistedGoalWork} from './goal-durable-dispatch.mjs';
test('review binds only explicit owner permit and matching real registry entry, never grants a lease',async()=>{
 await fixture(async({opts,row,plan,calls})=>{
  const permit={mission_key:'alpha',goal_key:plan.goal.goal_key,admission_sha256:row.admission_sha256,
   work:[{work_key:'one',capability_key:'probe'},{work_key:'pay',capability_key:'probe'}]};
  const out=await prepareScopedContinuationWork({...opts,permits:[permit]});
  assert.equal(out.bindings.length,1);
  assert.deepEqual(out.bindings[0].work,[{work_key:'one',capability_key:'probe'}]);
  assert.equal(out.bindings[0].expected_goal_revision,plan.goal.revision);
  assert.equal(out.capacity_lease_verified,false);assert.equal(out.execution_authorized,false);
  assert.equal((await prepareScopedContinuationWork({...opts,permits:[{...permit,admission_sha256:'0'.repeat(64)}]})).bindings.length,0);
  assert.equal((await prepareScopedContinuationWork({...opts,permits:[{...permit,work:[{work_key:'one',capability_key:'wrong'}]}]})).bindings.length,0);
  assert.equal((await prepareScopedContinuationWork({...opts,expectedMissionKeys:['missing'],permits:[permit]})).bindings.length,0);
  assert.equal(calls(),0);
 });
});
test('same-revision checkpoint drift is refused by continuation and durable CAS before callback',async()=>{
 await fixture(async({dir,opts,row,plan,calls})=>{
  const permit={mission_key:'alpha',goal_key:plan.goal.goal_key,admission_sha256:row.admission_sha256,
   work:[{work_key:'one',capability_key:'probe'}]};
  const review=await prepareScopedContinuationWork({...opts,permits:[permit]});
  const b=review.bindings[0],altered=structuredClone(plan.goal);
  altered.tasks[0].title='changed objective';
  await writeFile(join(dir,'goal.json'),JSON.stringify(altered));
  const result=await runAdmittedGoalContinuation({authorityRoot:dir,bindings:[b],registry:opts.registry,maxDispatches:1,now});
  assert.equal(result.attempted,0);assert.equal(result.rows[0].status,'reviewed_checkpoint_changed');
  await assert.rejects(()=>executePersistedGoalWork({filePath:b.filePath,workKey:'one',registry:opts.registry,now,
   expectedContinuation:{revision:b.expected_goal_revision,state_sha256:b.expected_state_sha256,
    mission_key:b.mission_key,goal_key:b.goal_key,dedupe_key:plan.goal.tasks[0].dedupe_key,capability_key:'probe'}}),/checkpoint changed/);
  assert.equal((await prepareScopedContinuationWork({...opts,permits:[permit]})).bindings.length,0);
  assert.equal(calls(),0);
 });
});

import {planEstateIntegration} from './goal-continuation-inventory.mjs';
test('resident observation yields stable integration actions without admission or dispatch',async()=>{
 await exportFixture(async({config,latest,calls})=>{
  await runPrivateCompanyInventory(config);
  const first=JSON.parse(await readFile(latest,'utf8')).integration_review;
  assert.deepEqual(first.counts,{expected:2,observed:3,outside_roster:1,missing_binding:1,
   admission_unverified:1,source_held:0,checkpoint_reconciled:1});
  assert.deepEqual(first.items.map(x=>[x.mission_key,x.action]),[
   ['alpha','review_registry_and_capacity_binding'],['discovered','reconcile_roster_membership'],
   ['missing','recover_owner_binding']]);
  assert.equal(first.denominator_verified,false);assert.equal(first.execution_authorized,false);
  assert.equal(first.dispatches,0);assert.equal(calls(),0);
  await runPrivateCompanyInventory({...config,tick:config.tick+1,now:new Date(+config.now+300000)});
  assert.deepEqual(JSON.parse(await readFile(latest,'utf8')).integration_review,first);
 });
});
test('integration planner keeps unknown status held and rejects duplicate mission keys',()=>{
 const row={mission_key:'new',expected:true,status:'unexpected'};
 const observation={schema:'evercraft.systemia.continuation-inventory-observation.v1',rows:[row]};
 assert.equal(planEstateIntegration(observation).items[0].action,'review_unknown_observation');
 assert.throws(()=>planEstateIntegration({...observation,rows:[row,row]}),/invalid/);
 assert.equal(planEstateIntegration({...observation,rows:[{...row,expected:false,status:'candidate_review_required'}]}).items[0].action,'reconcile_roster_membership');
});

test('owner-pinned repair preparation recovers exact missing binding in existing tick without activation',async()=>{
 await prepareFixture(async({dir,config,bindingPath,loc,calls,a})=>{
  const binding=JSON.parse(await readFile(bindingPath,'utf8'));
  binding.records=binding.records.filter(r=>r.mission_key!=='alpha');
  binding.repair_preparation={enabled:true,original_directory:'originals',
   locator_relative_path:'locators.json',locator_sha256:sha(await readFile(loc))};
  const original=JSON.stringify(binding);
  await writeFile(bindingPath,original);
  assert.deepEqual(await runPrivateCompanyInventory(config),{status:'private_observation_written'});
  const latest=join(dir,'kaidance-rd-continuity','company-inventory-latest.json');
  const review=JSON.parse(await readFile(latest,'utf8')).repair_preparation;
  assert.equal(review.status,'disabled_review_candidates_prepared');
  assert.deepEqual(review.candidates,[{mission_key:'alpha',goal_relpath:'goal.json',
   admission_relpath:a.admission_relpath,admission_sha256:a.admission_sha256}]);
  assert.equal(review.active_bindings_modified,false);assert.equal(review.execution_authorized,false);
  assert.equal(await readFile(bindingPath,'utf8'),original);assert.equal(calls(),0);
  binding.repair_preparation.locator_sha256='0'.repeat(64);
  await writeFile(bindingPath,JSON.stringify(binding));
  assert.deepEqual(await runPrivateCompanyInventory({...config,tick:config.tick+1,now:new Date(+config.now+300000)}),{status:'private_observation_written'});
  assert.deepEqual(JSON.parse(await readFile(latest,'utf8')).repair_preparation,{status:'held',candidates:[]});
 });
});

test('explicit observation recovery reconnects exact original and checkpoint without active mutation or dispatch',async()=>{
 await prepareFixture(async({dir,config,bindingPath,loc,calls,a})=>{
  const binding=JSON.parse(await readFile(bindingPath,'utf8'));
  binding.records=binding.records.filter(r=>r.mission_key!=='alpha');
  binding.repair_preparation={enabled:true,apply_observation_repairs:true,original_directory:'originals',
   locator_relative_path:'locators.json',locator_sha256:sha(await readFile(loc))};
  const original=JSON.stringify(binding);await writeFile(bindingPath,original);
  const latest=join(dir,'kaidance-rd-continuity','company-inventory-latest.json');
  const read=async()=>JSON.parse(await readFile(latest,'utf8'));
  assert.deepEqual(await runPrivateCompanyInventory(config),{status:'private_observation_written'});
  let out=await read();
  assert.equal(out.observation_recovery.status,'observation_bindings_recovered');
  assert.equal(out.observation_recovery.recovered[0].mission_key,'alpha');
  assert.equal(out.observation_recovery.recovered[0].admission_sha256,a.admission_sha256);
  assert.equal(out.integration_review.counts.checkpoint_reconciled,1);
  assert.equal(out.rows.find(r=>r.mission_key==='alpha').status,'admission_checkpoint_reconciled_registry_unbound');
  assert.equal(out.execution_authorized,false);assert.equal(out.coverage_verified,false);
  assert.equal(out.observation_recovery.active_bindings_modified,false);
  assert.equal(await readFile(bindingPath,'utf8'),original);assert.equal(calls(),0);
  // Next tick must independently validate the same source, not trust its last receipt.
  await writeFile(join(dir,'goal.json'),'{}');
  await runPrivateCompanyInventory({...config,tick:config.tick+1,now:new Date(+config.now+300000)});
  out=await read();
  assert.equal(out.observation_recovery.status,'no_eligible_missing_binding');
  assert.equal(out.rows.find(r=>r.mission_key==='alpha').status,'missing_inventory_binding');
  assert.equal(out.integration_review.counts.checkpoint_reconciled,0);assert.equal(calls(),0);
 });
});
test('observation recovery never substitutes a candidate for an already bound held mission',async()=>{
 await prepareFixture(async({dir,config,bindingPath,loc,calls})=>{
  const binding=JSON.parse(await readFile(bindingPath,'utf8'));
  binding.records.find(r=>r.mission_key==='alpha').admission_sha256='0'.repeat(64);
  binding.repair_preparation={enabled:true,apply_observation_repairs:true,original_directory:'originals',
   locator_relative_path:'locators.json',locator_sha256:sha(await readFile(loc))};
  const original=JSON.stringify(binding);await writeFile(bindingPath,original);
  await runPrivateCompanyInventory(config);
  const out=JSON.parse(await readFile(join(dir,'kaidance-rd-continuity','company-inventory-latest.json'),'utf8'));
  assert.equal(out.repair_preparation.candidates.length,1);
  assert.equal(out.observation_recovery.status,'no_eligible_missing_binding');
  assert.equal(out.rows.find(r=>r.mission_key==='alpha').status,'source_or_admission_held');
  assert.equal(await readFile(bindingPath,'utf8'),original);assert.equal(calls(),0);
 });
});

import {selectObservationRecoveryBatch} from './goal-continuation-inventory.mjs';
test('bounded observation recovery rotates through all eligible mission keys without starvation',()=>{
 const candidates=Array.from({length:19},(_,i)=>({mission_key:'m'+String(i).padStart(2,'0')})).reverse();
 const seen=[];
 for(let tick=30;tick<33;tick++){
  const b=selectObservationRecoveryBatch(candidates,tick);
  assert.equal(b.eligible_count,19);assert.equal(b.pages,3);assert.ok(b.candidates.length<=8);
  seen.push(...b.candidates.map(x=>x.mission_key));
 }
 assert.equal(new Set(seen).size,19);
 assert.throws(()=>selectObservationRecoveryBatch([candidates[0],candidates[0]],30),/invalid/);
});

import {compareEstateMotion} from './goal-continuation-inventory.mjs';
test('successive real checkpoint observations feed motion evidence back without counting repeated results',async()=>{
 await exportFixture(async({config,latest,dir,calls})=>{
  const first=await runPrivateCompanyInventory(config);
  assert.equal(first.status,'private_observation_written');
  assert.equal(JSON.parse(await readFile(latest,'utf8')).motion_feedback.status,'baseline_required');
  const original=JSON.parse(await readFile(join(dir,'goal.json'),'utf8'));
  const active=startGoalWork({state:original,workKey:'one',now:config.now});
  const done=recordGoalOutcome({state:active,workKey:'one',expectedAttempt:1,result:'complete',receiptRef:'fixture:motion',now:config.now});
  await writeFile(join(dir,'goal.json'),JSON.stringify(done));
  await runPrivateCompanyInventory({...config,tick:config.tick+1,now:new Date(+config.now+300000)});
  let out=JSON.parse(await readFile(latest,'utf8'));
  assert.equal(out.motion_feedback.checkpoint_motion_count,1);
  assert.equal(out.motion_feedback.reported_completion_increases,1);
  assert.equal(out.motion_feedback.independently_verified_work,0);
  assert.match(out.motion_feedback.previous_receipt_sha256,/^[0-9a-f]{64}$/);
  await runPrivateCompanyInventory({...config,tick:config.tick+2,now:new Date(+config.now+600000)});
  out=JSON.parse(await readFile(latest,'utf8'));
  assert.equal(out.motion_feedback.checkpoint_motion_count,0);
  assert.equal(out.motion_feedback.reported_completion_increases,0);
  assert.equal(calls(),0);
 });
});
test('motion feedback flags changed same-revision digest and never infers progress across a gap',()=>{
 const base={mission_key:'alpha',goal_key:'goal',goal_revision:3,goal_state_sha256:'a'.repeat(64),
  admission_sha256:'b'.repeat(64),receipted_complete_count:1};
 const before={schema:'evercraft.systemia.continuation-inventory-observation.v1',company_tick:7,rows:[base]};
 const after={...before,rows:[{...base,goal_state_sha256:'c'.repeat(64),receipted_complete_count:2}]};
 let out=compareEstateMotion(before,after,8);
 assert.equal(out.changes[0].change,'same_revision_digest_changed');
 assert.equal(out.reported_completion_increases,0);
 assert.equal(compareEstateMotion(before,after,9).status,'baseline_required');
});

import {buildEstateSuccessorReview} from './goal-continuation-inventory.mjs';
test('owned closed-loop fixture executes two dependent admitted reads then produces stable successor review',async()=>{
 await fixture(async({dir,opts})=>{
  const now=new Date();
  const plan=admitMission({request:{mission_key:'alpha',objective:'Closed-loop fixture',tasks:[
   {work_key:'one',title:'Read evidence',work_type:'research'},
   {work_key:'two',title:'Consume predecessor evidence',work_type:'research',dependency_keys:['one']}
  ]},now});
  const raw=JSON.stringify(plan);
  await writeFile(join(dir,'admission.json'),raw);
  await writeFile(join(dir,'goal.json'),JSON.stringify(plan.goal));
  const row={mission_key:'alpha',admission_relpath:'admission.json',goal_relpath:'goal.json',admission_sha256:sha(raw)};
  const seen=[];
  const registry=createCapabilityRegistry([{capability_key:'probe',work_types:['research'],authority:'read-only',
   execute:async({work,goal})=>{
    if(work.work_key==='two')assert.ok(goal.evidence_refs.includes('fixture:one'));
    seen.push(work.work_key);
    return {result:'complete',receipt_ref:'fixture:'+work.work_key};
   }}]);
  const inputs={...opts,records:[row],registry,now};
  const permit={mission_key:'alpha',goal_key:plan.goal.goal_key,admission_sha256:row.admission_sha256,
   work:[{work_key:'one',capability_key:'probe'},{work_key:'two',capability_key:'probe'}]};
  for(const expected of ['one','two']){
   const current=new Date();
   const review=await prepareScopedContinuationWork({...inputs,permits:[permit],now:current});
   assert.deepEqual(review.bindings[0].work,[{work_key:expected,capability_key:'probe'}]);
   const result=await runAdmittedGoalContinuation({authorityRoot:dir,bindings:review.bindings,registry,maxDispatches:1,now:current});
   assert.equal(result.completed,1);
  }
  assert.deepEqual(seen,['one','two']);
  const observed=await reconcileContinuationInventory({...inputs,now:new Date()});
  const a=observed.rows.find(r=>r.mission_key==='alpha');
  assert.equal(a.status,'completed_goal_successor_review_required');
  assert.equal(a.successor_review.receipted_task_count,2);
  assert.equal(a.successor_review.successor_admitted,false);
  assert.equal(a.successor_review.independent_qa_verified,false);
  const again=await reconcileContinuationInventory({...inputs,now:new Date()});
  assert.equal(again.rows.find(r=>r.mission_key==='alpha').successor_review.review_key,a.successor_review.review_key);
  const review=await prepareScopedContinuationWork({...inputs,permits:[permit],now:new Date()});
  assert.equal(review.bindings.length,0);
  assert.deepEqual(seen,['one','two']);
 });
});
test('terminal labels without matching persisted attempts or evidence never create a successor review',async()=>{
 await fixture(async({plan,row})=>{
  const state=structuredClone(plan.goal);
  for(const task of state.tasks){task.status='complete';task.last_result='complete';task.attempt=1;task.receipt_refs=['fixture:claim'];}
  assert.equal(buildEstateSuccessorReview({state,admissionSha256:row.admission_sha256}),null);
  for(const task of state.tasks)task.attempt_key=task.dedupe_key+':attempt:1';
  const a=buildEstateSuccessorReview({state,admissionSha256:row.admission_sha256});
  assert.equal(a.receipted_task_count,3);
  assert.equal(a.execution_authorized,false);
  state.revision++;
  assert.equal(buildEstateSuccessorReview({state,admissionSha256:row.admission_sha256}).review_key,a.review_key);
  state.tasks[0].receipt_refs=[];
  assert.equal(buildEstateSuccessorReview({state,admissionSha256:row.admission_sha256}),null);
 });
});

test('successor evidence review checks exact pinned artifacts and detects later corruption without claiming QA',async()=>{
 await exportFixture(async({config,latest,dir,bindingPath,calls})=>{
  const plan=admitMission({request:{mission_key:'alpha',objective:'Artifact review fixture',
   tasks:[{work_key:'one',title:'Read result',work_type:'research'}]},now:config.now});
  const raw=JSON.stringify(plan);
  await writeFile(join(dir,'admission.json'),raw);
  const active=startGoalWork({state:plan.goal,workKey:'one',now:config.now});
  const done=recordGoalOutcome({state:active,workKey:'one',expectedAttempt:1,result:'complete',
   receiptRef:'fixture:artifact',now:config.now});
  await writeFile(join(dir,'goal.json'),JSON.stringify(done));
  const review=buildEstateSuccessorReview({state:done,admissionSha256:sha(raw)});
  const artifact=JSON.stringify({result:42});
  await writeFile(join(dir,'artifact.json'),artifact,{mode:0o600});
  const manifest=JSON.stringify({schema:'evercraft.systemia.successor-artifact-expectations.v1',records:[
   {mission_key:'alpha',review_key:review.review_key,artifacts:[{work_key:'one',attempt_key:done.tasks[0].attempt_key,
    evidence_ref:'fixture:artifact',relative_path:'artifact.json',sha256:sha(artifact)}]}]});
  await writeFile(join(dir,'expectations.json'),manifest,{mode:0o600});
  const binding=JSON.parse(await readFile(bindingPath,'utf8'));
  binding.records.find(r=>r.mission_key==='alpha').admission_sha256=sha(raw);
  binding.successor_artifact_review={enabled:true,manifest_relpath:'expectations.json',manifest_sha256:sha(manifest)};
  await writeFile(bindingPath,JSON.stringify(binding));
  assert.equal((await runPrivateCompanyInventory(config)).status,'private_observation_written');
  let out=JSON.parse(await readFile(latest,'utf8')).successor_artifact_review;
  assert.equal(out.artifact_integrity_matched,1);
  assert.equal(out.rows[0].status,'declared_artifact_integrity_matched');
  const {receipt_hash,...body}=out.rows[0].memory_handoff_receipt;
  assert.equal(receipt_hash,'sha256:'+sha(JSON.stringify(body)));
  assert.equal(body.completion_evidence_sha256,review.completion_evidence_sha256);
  assert.equal(body.expectation_manifest_sha256,sha(manifest));
  assert.equal(body.independent_qa_verified,false);
  assert.equal(out.independent_qa_verified,false);
  assert.equal(out.successor_admitted,false);
  await writeFile(join(dir,'artifact.json'),'{}');
  await runPrivateCompanyInventory({...config,tick:config.tick+1,now:new Date(+config.now+300000)});
  out=JSON.parse(await readFile(latest,'utf8')).successor_artifact_review;
  assert.equal(out.artifact_integrity_matched,0);
  assert.equal(out.rows[0].status,'artifact_integrity_held');
  assert.equal(out.rows[0].memory_handoff_receipt,undefined);assert.equal(calls(),0);
 });
});

import {EvercraftPassport} from '../passport/passport.mjs';
import {EvercraftContextFabric} from '../context-fabric/fabric.mjs';
test('same heartbeat consumes committed handoff into existing memory once, reads it back and holds corrupt evidence',async()=>{
 await exportFixture(async({config,latest,dir,bindingPath,calls})=>{
  const memoryRoot=await mkdtemp(join(tmpdir(),'collider-memory-fixture-'));
  try{
   const context=join(memoryRoot,'context'),passport=join(memoryRoot,'passport');
   await mkdir(context,{mode:0o700});await mkdir(passport,{mode:0o700});
   const actor='systemia:fixture-memory',p=new EvercraftPassport({stateDir:passport});
   p.issueGrant({grant_id:'fixture-memory-grant',idempotency_key:'grant:fixture-memory',subject_ref:actor,
    issuer_ref:'evercraft:identity-authority',product:'evercraft-context',scopes:['context.read.systemia','context.write.systemia'],
    starts_at:'2020-01-01T00:00:00Z',ends_at:'2099-01-01T00:00:00Z',authority_state:'verified_identity_authority',authority_receipt_ref:'fixture:identity'});
   await writeFile(join(context,'records.jsonl'),'',{mode:0o600});
   const plan=admitMission({request:{mission_key:'alpha',objective:'Memory fixture',tasks:[{work_key:'one',title:'Read result',work_type:'research'}]},now:config.now});
   const raw=JSON.stringify(plan);
   await writeFile(join(dir,'admission.json'),raw);
   const active=startGoalWork({state:plan.goal,workKey:'one',now:config.now});
   const done=recordGoalOutcome({state:active,workKey:'one',expectedAttempt:1,result:'complete',receiptRef:'fixture:artifact',now:config.now});
   await writeFile(join(dir,'goal.json'),JSON.stringify(done));
   const review=buildEstateSuccessorReview({state:done,admissionSha256:sha(raw)});
   const artifact=JSON.stringify({result:42});
   await writeFile(join(dir,'artifact.json'),artifact,{mode:0o600});
   const manifest=JSON.stringify({schema:'evercraft.systemia.successor-artifact-expectations.v1',records:[
    {mission_key:'alpha',review_key:review.review_key,artifacts:[{work_key:'one',attempt_key:done.tasks[0].attempt_key,evidence_ref:'fixture:artifact',relative_path:'artifact.json',sha256:sha(artifact)}]}]});
   await writeFile(join(dir,'expectations.json'),manifest,{mode:0o600});
   const binding=JSON.parse(await readFile(bindingPath,'utf8'));
   binding.records.find(r=>r.mission_key==='alpha').admission_sha256=sha(raw);
   binding.successor_artifact_review={enabled:true,manifest_relpath:'expectations.json',manifest_sha256:sha(manifest)};
   binding.successor_memory_consumption={enabled:true,actor_ref:actor,context_state_dir:context,passport_state_dir:passport};
   const template={mission_key:'alpha',review_key:review.review_key,objective:'Evaluate predecessor findings independently',
    success_condition:'Record independent objective verification',tasks:[
     {work_key:'review',title:'Review retained evidence',work_type:'qa',dependency_keys:[]}]};
   const templates=JSON.stringify({schema:'evercraft.systemia.memory-successor-templates.v1',records:[template]});
   await writeFile(join(dir,'templates.json'),templates,{mode:0o600});
   binding.successor_memory_templates={enabled:true,manifest_relpath:'templates.json',manifest_sha256:sha(templates)};
   await writeFile(bindingPath,JSON.stringify(binding));
   assert.equal((await runPrivateCompanyInventory(config)).status,'private_observation_written');
   let memory=JSON.parse(await readFile(latest,'utf8')).successor_memory_consumption;
   assert.equal(memory.memory_records_verified,1);assert.equal(memory.rows[0].disposition,'recorded');
   const record=memory.rows[0].record_id;
   const firstSuccessor=JSON.parse(await readFile(latest,'utf8')).memory_bound_successor;
   assert.equal(firstSuccessor.status,'memory_bound_plan_preview');
   assert.equal(firstSuccessor.successor_admitted,false);
   const candidate=firstSuccessor.candidates[0];
   assert.ok(candidate.plan.goal.context_refs.includes('context:'+record));
   assert.equal(candidate.plan.goal.mission_key,'alpha');
   assert.equal(candidate.plan.goal.tasks[0].work_type,'qa');
   assert.equal(candidate.plan.receipt.execution_authority_granted,false);
   assert.equal(candidate.plan_sha256,sha(JSON.stringify(candidate.plan)));
   const fabric=new EvercraftContextFabric({stateDir:context,passportStateDir:passport,authorizationClock:()=>new Date()});
   assert.equal(fabric.getRecord(record,{actor_ref:actor}).visibility,'restricted');
   const first=await readFile(join(context,'records.jsonl'),'utf8');
   await mkdir(join(dir,'successor-originals'),{mode:0o700});
   await mkdir(join(dir,'successor-goals'),{mode:0o700});
   binding.successor_stage={enabled:true,goal_key:candidate.goal_key,plan_sha256:candidate.plan_sha256,
    original_directory:'successor-originals',goal_directory:'successor-goals'};
   await writeFile(bindingPath,JSON.stringify(binding));
   const predecessor=await readFile(join(dir,'goal.json'),'utf8');
   await runPrivateCompanyInventory({...config,tick:config.tick+1,now:new Date(+config.now+300000)});
   memory=JSON.parse(await readFile(latest,'utf8')).successor_memory_consumption;
   assert.equal(memory.memory_records_verified,1);assert.equal(memory.rows[0].disposition,'already_observed');
   assert.equal(memory.rows[0].record_id,record);
   const stagedReport=JSON.parse(await readFile(latest,'utf8'));
   assert.equal(stagedReport.memory_bound_successor.candidates[0].goal_key,candidate.goal_key);
   assert.equal(stagedReport.memory_bound_successor.candidates[0].plan_sha256,candidate.plan_sha256);
   const stage=stagedReport.successor_stage;
   assert.equal(stage.status,'successor_checkpoint_materialized');
   assert.equal(stage.active_binding_modified,false);assert.equal(stage.execution_authorized,false);
   assert.equal(await readFile(join(dir,'goal.json'),'utf8'),predecessor);
   assert.equal(await readFile(join(context,'records.jsonl'),'utf8'),first);
   const successorRecord={mission_key:'alpha',admission_relpath:stage.admission_relpath,admission_sha256:stage.admission_sha256,goal_relpath:stage.goal_relpath};
   let consumed=0;
   const registry=createCapabilityRegistry([{capability_key:'fixture-qa',work_types:['qa'],authority:'read-only',
    execute:async({goal})=>{
     const checkpoint=JSON.parse(await readFile(join(dir,stage.goal_relpath),'utf8'));
     assert.equal(checkpoint.goal_key,goal.goal_key);
     assert.equal(checkpoint.mission_key,goal.mission_key);
     assert.equal(checkpoint.tasks[0].status,'executing');
     const ref=checkpoint.context_refs.find(x=>x.startsWith('context:'));
     assert.equal(ref,'context:'+record);
     const recalled=fabric.getRecord(ref.slice(8),{actor_ref:actor});
     assert.equal(recalled.source_receipt_hash,memory.rows[0].historical_source_receipt_hash);
     assert.equal(recalled.claim_value,'declared_artifact_integrity_matched');
     consumed++;
     return {result:'complete',receipt_ref:'fixture:successor-memory-consumed'};
    }}]);
   const permit={mission_key:'alpha',goal_key:stage.goal_key,admission_sha256:stage.admission_sha256,
    work:[{work_key:'review',capability_key:'fixture-qa'}]};
   const next=await prepareScopedContinuationWork({authorityRoot:dir,expectedMissionKeys:['alpha'],
    records:[successorRecord],permits:[permit],registry,now:new Date()});
   assert.equal(next.bindings.length,1);
   const execution=await runAdmittedGoalContinuation({authorityRoot:dir,bindings:next.bindings,registry,maxDispatches:1,now:new Date()});
   assert.equal(execution.completed,1);assert.equal(consumed,1);
   const nextState=JSON.parse(await readFile(join(dir,stage.goal_relpath),'utf8'));
   assert.equal(nextState.tasks[0].status,'complete');
   assert.ok(nextState.evidence_refs.includes('fixture:successor-memory-consumed'));
   assert.equal(await readFile(join(dir,'goal.json'),'utf8'),predecessor);
   // A repeated stage may read the already progressed successor, never reset it.
   await runPrivateCompanyInventory({...config,tick:config.tick+2,now:new Date(+config.now+600000)});
   // The durable execution uses the real clock, which is newer than this historical fixture.
   // Its future checkpoint must be held rather than overwritten.
   assert.equal(JSON.parse(await readFile(latest,'utf8')).successor_stage.status,'held');
   assert.equal(JSON.parse(await readFile(join(dir,stage.goal_relpath),'utf8')).tasks[0].status,'complete');
   await writeFile(join(dir,'artifact.json'),'{}');
   await runPrivateCompanyInventory({...config,tick:config.tick+3,now:new Date(+config.now+900000)});
   memory=JSON.parse(await readFile(latest,'utf8')).successor_memory_consumption;
   assert.equal(memory.memory_records_verified,0);assert.equal(await readFile(join(context,'records.jsonl'),'utf8'),first);
   assert.equal(JSON.parse(await readFile(latest,'utf8')).memory_bound_successor.candidates.length,0);
   await writeFile(join(dir,'artifact.json'),artifact);
   await writeFile(join(dir,'templates.json'),JSON.stringify({schema:'evercraft.systemia.memory-successor-templates.v1',records:[{...template,objective:'Unreviewed changed objective'}]}));
   await runPrivateCompanyInventory({...config,tick:config.tick+4,now:new Date(+config.now+1200000)});
   assert.equal(JSON.parse(await readFile(latest,'utf8')).memory_bound_successor.status,'held');
   assert.equal(calls(),0);
  }finally{await rm(memoryRoot,{recursive:true,force:true});}
 });
});

test('same heartbeat runs only the explicitly pinned memory readback canary and persists a completion receipt',async()=>{
 await exportFixture(async({config,latest,dir,bindingPath,calls})=>{
  const memoryRoot=await mkdtemp(join(tmpdir(),'collider-memory-fixture-'));
  try{
   const context=join(memoryRoot,'context'),passport=join(memoryRoot,'passport');
   await mkdir(context,{mode:0o700});await mkdir(passport,{mode:0o700});
   const actor='systemia:fixture-memory',p=new EvercraftPassport({stateDir:passport});
   p.issueGrant({grant_id:'fixture-memory-grant',idempotency_key:'grant:fixture-memory',subject_ref:actor,
    issuer_ref:'evercraft:identity-authority',product:'evercraft-context',scopes:['context.read.systemia','context.write.systemia'],
    starts_at:'2020-01-01T00:00:00Z',ends_at:'2099-01-01T00:00:00Z',authority_state:'verified_identity_authority',authority_receipt_ref:'fixture:identity'});
   await writeFile(join(context,'records.jsonl'),'',{mode:0o600});
   const plan=admitMission({request:{mission_key:'alpha',objective:'Memory fixture',tasks:[{work_key:'one',title:'Read result',work_type:'research'}]},now:config.now});
   const raw=JSON.stringify(plan);
   await writeFile(join(dir,'admission.json'),raw);
   const active=startGoalWork({state:plan.goal,workKey:'one',now:config.now});
   const done=recordGoalOutcome({state:active,workKey:'one',expectedAttempt:1,result:'complete',receiptRef:'fixture:artifact',now:config.now});
   await writeFile(join(dir,'goal.json'),JSON.stringify(done));
   const review=buildEstateSuccessorReview({state:done,admissionSha256:sha(raw)});
   const artifact=JSON.stringify({result:42});
   await writeFile(join(dir,'artifact.json'),artifact,{mode:0o600});
   const manifest=JSON.stringify({schema:'evercraft.systemia.successor-artifact-expectations.v1',records:[
    {mission_key:'alpha',review_key:review.review_key,artifacts:[{work_key:'one',attempt_key:done.tasks[0].attempt_key,evidence_ref:'fixture:artifact',relative_path:'artifact.json',sha256:sha(artifact)}]}]});
   await writeFile(join(dir,'expectations.json'),manifest,{mode:0o600});
   const binding=JSON.parse(await readFile(bindingPath,'utf8'));
   binding.records.find(r=>r.mission_key==='alpha').admission_sha256=sha(raw);
   binding.successor_artifact_review={enabled:true,manifest_relpath:'expectations.json',manifest_sha256:sha(manifest)};
   binding.successor_memory_consumption={enabled:true,actor_ref:actor,context_state_dir:context,passport_state_dir:passport};
   const template={mission_key:'alpha',review_key:review.review_key,objective:'Verify retained Collider memory readback',
    success_condition:'Read back exact authorized Context record and verify its digest',tasks:[
     {work_key:'memory-readback',title:'Read back exact retained memory record',work_type:'qa',dependency_keys:[]}]};
   const templates=JSON.stringify({schema:'evercraft.systemia.memory-successor-templates.v1',records:[template]});
   await writeFile(join(dir,'templates.json'),templates,{mode:0o600});
   binding.successor_memory_templates={enabled:true,manifest_relpath:'templates.json',manifest_sha256:sha(templates)};
   await writeFile(bindingPath,JSON.stringify(binding));
   assert.equal((await runPrivateCompanyInventory(config)).status,'private_observation_written');
   let memory=JSON.parse(await readFile(latest,'utf8')).successor_memory_consumption;
   assert.equal(memory.memory_records_verified,1);assert.equal(memory.rows[0].disposition,'recorded');
   const record=memory.rows[0].record_id;
   const firstSuccessor=JSON.parse(await readFile(latest,'utf8')).memory_bound_successor;
   assert.equal(firstSuccessor.status,'memory_bound_plan_preview');
   assert.equal(firstSuccessor.successor_admitted,false);
   const candidate=firstSuccessor.candidates[0];
   assert.ok(candidate.plan.goal.context_refs.includes('context:'+record));
   assert.equal(candidate.plan.goal.mission_key,'alpha');
   assert.equal(candidate.plan.goal.tasks[0].work_type,'qa');
   assert.equal(candidate.plan.receipt.execution_authority_granted,false);
   assert.equal(candidate.plan_sha256,sha(JSON.stringify(candidate.plan)));
   const fabric=new EvercraftContextFabric({stateDir:context,passportStateDir:passport,authorizationClock:()=>new Date()});
   assert.equal(fabric.getRecord(record,{actor_ref:actor}).visibility,'restricted');
   const first=await readFile(join(context,'records.jsonl'),'utf8');
   await mkdir(join(dir,'successor-originals'),{mode:0o700});
   await mkdir(join(dir,'successor-goals'),{mode:0o700});
   binding.successor_stage={enabled:true,goal_key:candidate.goal_key,plan_sha256:candidate.plan_sha256,
    original_directory:'successor-originals',goal_directory:'successor-goals'};
   binding.successor_readback_canary={enabled:true,goal_key:candidate.goal_key,plan_sha256:candidate.plan_sha256,
    memory_record_id:record,reserved_local_attempts:1};
   await writeFile(bindingPath,JSON.stringify(binding));
   const predecessor=await readFile(join(dir,'goal.json'),'utf8');
   await runPrivateCompanyInventory({...config,tick:config.tick+1,now:new Date(+config.now+300000)});
   memory=JSON.parse(await readFile(latest,'utf8')).successor_memory_consumption;
   assert.equal(memory.memory_records_verified,1);assert.equal(memory.rows[0].disposition,'already_observed');
   assert.equal(memory.rows[0].record_id,record);
   const stagedReport=JSON.parse(await readFile(latest,'utf8'));
   assert.equal(stagedReport.memory_bound_successor.candidates[0].goal_key,candidate.goal_key);
   assert.equal(stagedReport.memory_bound_successor.candidates[0].plan_sha256,candidate.plan_sha256);
   const stage=stagedReport.successor_stage;
   assert.equal(stage.status,'successor_checkpoint_materialized');
   assert.equal(stage.active_binding_modified,false);assert.equal(stage.execution_authorized,false);
   assert.equal(await readFile(join(dir,'goal.json'),'utf8'),predecessor);
   assert.equal(await readFile(join(context,'records.jsonl'),'utf8'),first);
   const canary=stagedReport.successor_readback_canary;
   assert.equal(canary.status,'memory_readback_canary_completed');
   assert.equal(canary.attempted,1);assert.equal(canary.completed,1);
   assert.equal(canary.objective_qa_verified,false);assert.equal(canary.general_worker_capacity_verified,false);
   const nextState=JSON.parse(await readFile(join(dir,stage.goal_relpath),'utf8'));
   assert.equal(nextState.tasks[0].status,'complete');
   assert.equal(nextState.tasks[0].attempt,1);
   assert.ok(nextState.evidence_refs.includes(canary.completion_ref));
   assert.equal(await readFile(join(dir,'goal.json'),'utf8'),predecessor);
   // A repeated stage may read the already progressed successor, never reset it.
   await runPrivateCompanyInventory({...config,tick:config.tick+2,now:new Date(+config.now+600000)});
   // The durable execution uses the real clock, which is newer than this historical fixture.
   // Its future checkpoint must be held rather than overwritten.
   assert.equal(JSON.parse(await readFile(latest,'utf8')).successor_stage.status,'held');
   assert.equal(JSON.parse(await readFile(join(dir,stage.goal_relpath),'utf8')).tasks[0].status,'complete');
   assert.equal(JSON.parse(await readFile(latest,'utf8')).successor_readback_canary.attempted,0);
   await writeFile(join(dir,'artifact.json'),'{}');
   await runPrivateCompanyInventory({...config,tick:config.tick+3,now:new Date(+config.now+900000)});
   memory=JSON.parse(await readFile(latest,'utf8')).successor_memory_consumption;
   assert.equal(memory.memory_records_verified,0);assert.equal(await readFile(join(context,'records.jsonl'),'utf8'),first);
   assert.equal(JSON.parse(await readFile(latest,'utf8')).memory_bound_successor.candidates.length,0);
   await writeFile(join(dir,'artifact.json'),artifact);
   await writeFile(join(dir,'templates.json'),JSON.stringify({schema:'evercraft.systemia.memory-successor-templates.v1',records:[{...template,objective:'Unreviewed changed objective'}]}));
   await runPrivateCompanyInventory({...config,tick:config.tick+4,now:new Date(+config.now+1200000)});
   assert.equal(JSON.parse(await readFile(latest,'utf8')).memory_bound_successor.status,'held');
   assert.equal(calls(),0);
  }finally{await rm(memoryRoot,{recursive:true,force:true});}
 });
});

test('existing company heartbeat reviews pinned historical identities without expanding owner roster or dispatch',async()=>{
 await exportFixture(async({config,latest,binding,bindingPath,calls,dir})=>{
  const packet={schema:'evercraft.systemia.historical-estate-identity-snapshot.v1',
   source:'base44_legacy_mission_ledger_and_standing_program',complete_current_estate:false,
   source_counts:{mission_records:18,standing_programs:1},
   mission_records:[{id:'one',mission_key:'alpha',status:'active'},
    {id:'two',mission_key:'alpha',status:'superseded'},
    ...Array.from({length:16},(_,i)=>({id:'old-'+i,mission_key:'legacy-'+String(i).padStart(2,'0'),status:'active'}))],
   standing_programs:[{id:'program-row',program_key:'program',mission_key:'alpha',status:'active'}]};
  const bytes=JSON.stringify(packet),digest=sha(bytes);
  const rel='collider-recovery/historical-identity-'+digest+'.json';
  await mkdir(join(dir,'collider-recovery'),{mode:0o700});
  await writeFile(join(dir,rel),bytes,{mode:0o600});
  const bound={...binding,historical_recovery_review:{enabled:true,source_relpath:rel,source_sha256:digest}};
  await writeFile(bindingPath,JSON.stringify(bound));
  const seen=new Set();
  for(let i=0;i<3;i++){
   const time=new Date(+config.now+i*300000);
   assert.deepEqual(await runPrivateCompanyInventory({...config,now:time,tick:Math.floor(+time/300000)}),{status:'private_observation_written'});
   const out=JSON.parse(await readFile(latest,'utf8')),review=out.historical_recovery_review;
   assert.equal(review.status,'private_review_prepared');
   assert.equal(review.historical_mission_keys,17);
   assert.equal(review.current_owner_roster_matches,1);
   assert.equal(review.historical_keys_outside_owner_roster,16);
   assert.equal(review.current_checkpoint_reports,1);
   assert.equal(review.authoritative_roster,false);
   assert.equal(review.coverage_verified,false);
   assert.equal(review.execution_authorized,false);
   assert.equal(review.review_window.consecutive_ticks,i+1);
   assert.equal(review.review_window.engineering_progress_implied,false);
   assert.equal(review.review_window.current_estate_coverage_verified,false);
   assert.equal(out.expected_count,2);
   assert.equal(out.dispatches,0);
   for(const row of review.batch)seen.add(row.mission_key);
  }
  assert.equal(seen.size,17);
  const complete=JSON.parse(await readFile(latest,'utf8')).historical_recovery_review.review_window;
  assert.equal(complete.historical_review_window_complete,true);
  assert.equal(complete.historical_keys_in_review_window,17);
  assert.equal(complete.historical_keys_remaining_in_window,0);
  const gapTime=new Date(+config.now+4*300000);
  assert.deepEqual(await runPrivateCompanyInventory({...config,now:gapTime,tick:Math.floor(+gapTime/300000)}),{status:'private_observation_written'});
  const gap=JSON.parse(await readFile(latest,'utf8')).historical_recovery_review.review_window;
  assert.equal(gap.consecutive_ticks,1);
  assert.equal(gap.historical_review_window_complete,false);
  assert.equal(gap.lineage_continued,false);
  assert.equal(calls(),0);
  await writeFile(join(dir,rel),bytes+' ');
  assert.deepEqual(await runPrivateCompanyInventory(config),{status:'private_observation_written'});
  const held=JSON.parse(await readFile(latest,'utf8'));
  assert.equal(held.historical_recovery_review.status,'held');
  assert.equal(held.expected_count,2);
  assert.equal(held.dispatches,0);
 });
});
