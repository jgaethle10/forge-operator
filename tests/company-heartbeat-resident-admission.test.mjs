import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {planCompanyHeartbeatResidentAdmission} from '../systemia/compute/company-heartbeat-resident-admission.mjs';

test('existing organism defaults to no additional company clock or mission source',()=>{
 const r=planCompanyHeartbeatResidentAdmission();
 assert.equal(r.enabled,false);
 assert.deepEqual(r.environment,{});
 assert.equal(r.mission_source,null);
 assert.equal(r.no_additional_resident,true);
 const kennedyOnly=planCompanyHeartbeatResidentAdmission({
   enabled:false,kennedyQualityEnabled:true,workspaceRoot:'/tmp/never-admit'
 });
 assert.deepEqual(kennedyOnly.environment,{});
});

test('admitted private company pulse uses one exact existing Workspace root and publisher source',()=>{
 const r=planCompanyHeartbeatResidentAdmission({
   enabled:true,workspaceRoot:'/tmp/evercraft/organism/compute/services/systemia-core/workspace'
 });
 assert.equal(r.enabled,true);
 assert.equal(r.environment.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR,
  '/tmp/evercraft/organism/compute/services/systemia-core/workspace/kaidance-company-heartbeat');
 assert.equal('SYSTEMIA_KENNEDY_QUALITY_RECEIPT_FILE' in r.environment,false);
 assert.deepEqual(r.mission_source,{
  source_key:'kaidance-company-heartbeat',
  path:'kaidance-company-heartbeat/mission-snapshot.json',
  required:false,stale_after_seconds:900
 });
 assert.equal(r.no_additional_resident,true);
});

test('Kennedy source file binding is opt-in, under the same private workspace',()=>{
 const root='/tmp/evercraft-core/workspace';
 const r=planCompanyHeartbeatResidentAdmission({enabled:true,
  kennedyQualityEnabled:true,workspaceRoot:root});
 assert.equal(r.environment.SYSTEMIA_KENNEDY_QUALITY_RECEIPT_FILE,
  path.join(root,'kennedy-quality','latest.json'));
 assert.equal(r.kennedy_quality_enabled,true);
});

test('unsafe relative, root and noncanonical company workspaces cannot be admitted',()=>{
 for(const workspaceRoot of ['','/','../workspace','workspace',
  '/tmp/path/../other','/tmp/example/./workspace']){
  assert.throws(()=>planCompanyHeartbeatResidentAdmission({
   enabled:true,workspaceRoot
  }));
 }
});

test('production source retains explicit opt-in path from local organism to existing Core',()=>{
 const dir=path.dirname(fileURLToPath(import.meta.url));
 const local=fs.readFileSync(path.resolve(dir,'../systemia/compute/local-organism.mjs'),'utf8');
 const runtime=fs.readFileSync(path.resolve(dir,'../systemia/compute/runtime-node.mjs'),'utf8');
 const services=JSON.parse(fs.readFileSync(
  path.resolve(dir,'../systemia/core/resident-services.json'),'utf8'));
 assert.match(local,/kaidance_company_heartbeat_enabled:\s*companyHeartbeatEnabled === true/);
 assert.match(local,/EVERCRAFT_LOCAL_COMPANY_HEARTBEAT_ENABLED === 'true'/);
 assert.match(runtime,/planCompanyHeartbeatResidentAdmission\(/);
 assert.match(runtime,/\.\.\.companyHeartbeatAdmission\.environment/);
 assert.match(runtime,/companyHeartbeatAdmission\.mission_source/);
 const service=services.services.find(x=>x.service_key==='kaidance-company-heartbeat');
 assert.equal(service.optional_when_unconfigured,true);
 assert.equal(service.env_args['--out'],'SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR');
});
