import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {SystemiaCoreResidentSupervisor} from '../core/resident-supervisor.mjs';
import {reviewHistoricalEstate} from './historical-estate-recovery.mjs';
import {reconcileResidentEstate} from './resident-estate-reconciliation.mjs';
import {crosswalkEstateContinuity} from './estate-continuity-crosswalk.mjs';

const verifyReceipt=({receipt_hash,...body})=>receipt_hash==='sha256:'+createHash('sha256').update(JSON.stringify(body)).digest('hex');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
test('actual isolated supervisor receipts reconcile with retained historical identity without fabricating authority',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'estate-supervisor-fixture-'));
 const state=path.join(root,'state');
 const configPath=path.join(root,'services.json');
 const services=[
  {service_key:'fixture-historical',mode:'cycle',manifest:'historical.workflow.json',executable:'fixture.mjs',cadence_seconds:300},
  {service_key:'fixture-source-only',mode:'cycle',manifest:'source-only.workflow.json',executable:'fixture.mjs',cadence_seconds:300},
  {service_key:'fixture-unassociated',mode:'cycle',manifest:'unassociated.workflow.json',executable:'fixture.mjs',cadence_seconds:300}
 ];
 const manifests=services.map((s,i)=>({
  path:s.manifest,schema:'evercraft.systemia.workflow-manifest.v1',workflow_key:s.service_key,
  runtime:'systemia-organism+collider',cadence_seconds:300,entrypoint:'fixture.mjs',
  ...(i===2?{}:{mission_key:i===0?'historical-mission':'source-only-mission'})
 }));
 let supervisor;
 try{
  fs.writeFileSync(path.join(root,'fixture.mjs'),'console.log("isolated synthetic process completed");\n');
  for(const {path:rel,...manifest} of manifests)fs.writeFileSync(path.join(root,rel),JSON.stringify(manifest));
  fs.writeFileSync(configPath,JSON.stringify({schema:'evercraft.systemia.resident-supervisor-config.v1',services}));
  const startupAt=new Date().toISOString();
  supervisor=new SystemiaCoreResidentSupervisor({repoRoot:root,configPath,stateDir:state,env:{}});
  supervisor.start({immediateCycles:true});
  const deadline=Date.now()+5000;
  while(Date.now()<deadline&&!supervisor.health().services.every(s=>s.status==='idle'&&s.last_exit_code===0))await pause(20);
  const health=JSON.parse(fs.readFileSync(path.join(state,'health.json'),'utf8'));
  assert.ok(health.services.every(s=>s.status==='idle'&&s.last_exit_code===0));
  const receipts=fs.readFileSync(path.join(state,'receipts.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(receipts.every(verifyReceipt));
  const resident=reconcileResidentEstate({services,manifests,health,receipts,startupAt,now:new Date().toISOString(),verifyReceipt});
  assert.equal(resident.status_counts.fresh_cycle_completion_observed,3);
  const historical=reviewHistoricalEstate({
   missionRecords:[
    {id:'old-1',mission_key:'historical-mission',status:'active',priority:'critical',next_actions:['retain historical proof']},
    {id:'old-2',mission_key:'historical-only-mission',status:'active',priority:'high'}
   ],standingPrograms:[]});
  const result=crosswalkEstateContinuity({historical,resident});
  assert.equal(result.counts.candidate_mission_keys,3);
  assert.equal(result.counts.exact_historical_resident_matches,1);
  assert.equal(result.counts.source_service_only_mission_keys,1);
  assert.equal(result.counts.historical_without_resident_association,1);
  assert.equal(result.counts.unassociated_services,1);
  assert.equal(result.counts.missions_with_fresh_process_completion,2);
  assert.equal(result.counts.independently_verified_work,0);
  assert.equal(result.coverage_verified,false);
  assert.equal(result.execution_authorized,false);
  const broken=receipts.map(r=>r.type==='cycle.completed'&&r.service_key==='fixture-historical'?{...r,exit_code:9}:r);
  const rejected=reconcileResidentEstate({services,manifests,health,receipts:broken,startupAt,now:new Date().toISOString(),verifyReceipt});
  assert.equal(rejected.invalid_receipts,1);
  assert.equal(crosswalkEstateContinuity({historical,resident:rejected}).counts.missions_with_fresh_process_completion,1);
 }finally{
  if(supervisor)await supervisor.stop();
  fs.rmSync(root,{recursive:true,force:true});
 }
});
