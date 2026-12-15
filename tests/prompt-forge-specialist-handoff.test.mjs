import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {planKaidanceNextAction} from '../systemia/organism/kaidance-next-action.mjs';
import {nominateSpecialists} from '../systemia/prompt-forge/specialist-handoff.mjs';
const registry=JSON.parse(readFileSync(new URL('../systemia/saban/multiplication-registry.json',import.meta.url),'utf8'));
const now=new Date('2026-12-15T17:00:00Z'),stamp=now.toISOString();
function report(){
 return planKaidanceNextAction({now,
 companyReport:{schema:'evercraft.kaidance.company-heartbeat.v1',observed_at:stamp,world_radio_development:{status:'verified_receipt'}},
 companyQueue:{schema:'evercraft.kaidance.company-heartbeat.queue.v1',observed_at:stamp,execution_authorized:false,candidates:[{
 lane_key:'worlds',work_key:'world-radio:ci_green_development_queued:abcdef012345',action:'review_next_bounded_world_radio_engineering_increment',
 mission_key:'evercraft-worlds-live-radio-development',goal_key:'world-radio-continuous-improvement',authority:'existing_systemia_saban_review_required',
 source_authority:'github_rest_read_only',evidence_ref:'source:synthetic-world-radio-proof',dispatch_authorized:false,execution_authorized:false,code_write_authorized:false,production_mutation_authorized:false,release_authorized:false
 }]}}).report;
}
const plan=(r=registry)=>nominateSpecialists({report:report(),registry:r,now});
test('real next-action planner and canonical Saban registry form a two-role shadow nomination',()=>{
 const r=plan();
 assert.equal(r.state,'review_only_nomination');
 assert.deepEqual(r.nominations.map(x=>x.role),['engine_architect','provenance_guard']);
 assert.deepEqual(r,plan());
 assert.ok(r.nominations.every(x=>!x.individual_runtime_verified&&!x.prompt_adapter_compatible&&!x.dispatch_authorized));
 assert.equal(r.execution_performed,false);assert.equal(r.model_invoked,false);
});
test('missing, duplicate, unsafe and role-incomplete contracts hold',()=>{
 for(const edit of [
  x=>x.software=x.software.filter(y=>y.software_id!=='world-engine-review'),
  x=>x.software.push(x.software.find(y=>y.software_id==='world-engine-review')),
  x=>x.software.find(y=>y.software_id==='world-engine-review').side_effects.external_network=true,
  x=>x.software.find(y=>y.software_id==='world-engine-review').roles=['engine_architect']
 ]){
  const r=structuredClone(registry);edit(r);assert.equal(plan(r).state,'held');
 }
});
test('reconciliation status does not produce specialist nominations',()=>{
 const r=nominateSpecialists({report:{...report(),status:'requires_reconciliation'},registry,now});
 assert.equal(r.state,'held');assert.equal(r.dispatch_authorized,false);
});
