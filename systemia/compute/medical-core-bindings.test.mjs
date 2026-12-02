import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {prepareMedicalCoreBindings} from './medical-core-bindings.mjs';
import {planOwnedCompanyHeartbeat} from './kaidance-company-resident-admission.mjs';

function fixture(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-medical-core-'));
 const workspaceRoot=path.join(tmp,'workspace');
 fs.mkdirSync(workspaceRoot,{mode:0o750});
 const company=planOwnedCompanyHeartbeat({enabled:true,workspaceRoot});
 fs.mkdirSync(company.out_dir,{mode:0o700});
 return {tmp,workspaceRoot,company,cleanup:()=>fs.rmSync(tmp,{recursive:true,force:true})};
}
test('no medical authority by default, original company output unchanged',()=>{
 const f=fixture();
 try{
  const result=prepareMedicalCoreBindings({workspaceRoot:f.workspaceRoot,companyHeartbeat:f.company});
  assert.equal(result.status,'not_admitted');
  assert.deepEqual(result.env,{});
  assert.deepEqual(result.missionSources,[]);
  assert.equal(fs.existsSync(path.join(f.workspaceRoot,'kaidance-medical-discovery')),false);
  assert.equal(fs.existsSync(f.company.out_dir),true);
 }finally{f.cleanup();}
});
test('explicit medical intent uses the already-owned 300s company directory and one publisher source',()=>{
 const f=fixture();
 try{
  const before=fs.statSync(f.company.out_dir);
  const result=prepareMedicalCoreBindings({workspaceRoot:f.workspaceRoot,companyHeartbeat:f.company,
   admission:{enabled:true}});
  assert.equal(result.status,'admitted_private_paths_only');
  assert.deepEqual(Object.keys(result.env).sort(),[
   'SYSTEMIA_MEDICAL_DISCOVERY_ENABLED','SYSTEMIA_MEDICAL_DISCOVERY_OUT_DIR']);
  assert.equal(result.env.SYSTEMIA_MEDICAL_DISCOVERY_ENABLED,'true');
  assert.equal(path.dirname(result.env.SYSTEMIA_MEDICAL_DISCOVERY_OUT_DIR),f.workspaceRoot);
  assert.equal(path.basename(result.env.SYSTEMIA_MEDICAL_DISCOVERY_OUT_DIR),'kaidance-medical-discovery');
  assert.equal(result.existing_company_heartbeat,f.company.out_dir);
  assert.equal(fs.statSync(f.company.out_dir).ino,before.ino);
  assert.equal(fs.lstatSync(result.env.SYSTEMIA_MEDICAL_DISCOVERY_OUT_DIR).mode&0o777,0o700);
  assert.deepEqual(result.missionSources.map(x=>x.source_key),['kaidance-medical-discovery']);
  const combined=[...f.company.mission_sources,...result.missionSources];
  assert.deepEqual(combined.map(x=>x.source_key),[
   'kaidance-company-heartbeat','kaidance-medical-discovery']);
  assert.equal(new Set(combined.map(x=>x.source_key)).size,2);
  assert.equal(combined.filter(x=>x.source_key==='kaidance-company-heartbeat').length,1);
  assert.equal(result.missionSources[0].path,'kaidance-medical-discovery/mission-snapshot.json');
  assert.equal(result.service_added,false);
  assert.equal(result.new_scheduler_created,false);
  assert.equal(result.publication_authorized,false);
  assert.equal(result.research_history_handoff_required,true);
  assert.equal(fs.existsSync(path.join(result.env.SYSTEMIA_MEDICAL_DISCOVERY_OUT_DIR,'state.json')),false);
  assert.deepEqual(prepareMedicalCoreBindings({workspaceRoot:f.workspaceRoot,companyHeartbeat:f.company,
   admission:{enabled:true}}).env,result.env);
 }finally{f.cleanup();}
});
test('malformed admission, non-owned company, unsafe existing medical directory all hold',()=>{
 const f=fixture();
 try{
  for(const admission of [{enabled:false},{enabled:true,out:'/tmp/other'},{enabled:'true'}])
   assert.throws(()=>prepareMedicalCoreBindings({workspaceRoot:f.workspaceRoot,companyHeartbeat:f.company,admission}),
    /medical_core_explicit_admission_required/);
  assert.throws(()=>prepareMedicalCoreBindings({workspaceRoot:f.workspaceRoot,admission:{enabled:true}}),
   /medical_core_existing_heartbeat_required/);
  const wrong={...f.company,out_dir:'/tmp/other'};
  assert.throws(()=>prepareMedicalCoreBindings({workspaceRoot:f.workspaceRoot,companyHeartbeat:wrong,
   admission:{enabled:true}}),/medical_core_existing_heartbeat_required/);
  fs.chmodSync(f.workspaceRoot,0o770);
  assert.throws(()=>prepareMedicalCoreBindings({workspaceRoot:f.workspaceRoot,companyHeartbeat:f.company,
   admission:{enabled:true}}),/medical_core_private_directory_required/);
  fs.chmodSync(f.workspaceRoot,0o750);
  const target=path.join(f.workspaceRoot,'kaidance-medical-discovery');
  fs.mkdirSync(target,{mode:0o700});
  fs.chmodSync(target,0o750);
  assert.equal(fs.statSync(target).mode&0o777,0o750);
  assert.throws(()=>prepareMedicalCoreBindings({workspaceRoot:f.workspaceRoot,companyHeartbeat:f.company,
   admission:{enabled:true}}),/medical_core_private_directory_required/);
  fs.rmSync(target,{recursive:true,force:true});
  fs.symlinkSync(f.company.out_dir,target);
  assert.throws(()=>prepareMedicalCoreBindings({workspaceRoot:f.workspaceRoot,companyHeartbeat:f.company,
   admission:{enabled:true}}),/medical_core_private_directory_required/);
  assert.equal(fs.existsSync(path.join(f.workspaceRoot,'.private-medical-discovery')),false);
 }finally{f.cleanup();}
});
