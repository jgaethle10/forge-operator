import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,chmod,symlink,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {admitMission} from '../control-plane/control-plane.mjs';
import {createCapabilityRegistry} from './capability-runtime.mjs';
import {startGoalWork,recordGoalOutcome} from './goal-runtime.mjs';
import {reconcileContinuationInventory} from './goal-continuation-inventory.mjs';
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
