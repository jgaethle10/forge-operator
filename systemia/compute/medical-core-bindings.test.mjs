import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {prepareMedicalCoreBindings} from './medical-core-bindings.mjs';

function fixture(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-medical-core-'));
 const workspaceRoot=path.join(tmp,'workspace');
 fs.mkdirSync(workspaceRoot,{mode:0o750});
 return {tmp,workspaceRoot,cleanup:()=>fs.rmSync(tmp,{recursive:true,force:true})};
}
test('existing Core has no medical authority by default; no directories created',()=>{
 const f=fixture();
 try{
  const result=prepareMedicalCoreBindings({workspaceRoot:f.workspaceRoot});
  assert.equal(result.status,'not_admitted');
  assert.deepEqual(result.env,{});
  assert.deepEqual(result.missionSources,[]);
  assert.equal(fs.existsSync(path.join(f.workspaceRoot,'.private-medical-discovery')),false);
 }finally{f.cleanup();}
});
test('explicit owner intent derives fixed private sibling paths in the current Core workspace',()=>{
 const f=fixture();
 try{
  const result=prepareMedicalCoreBindings({workspaceRoot:f.workspaceRoot,admission:{enabled:true}});
  assert.equal(result.status,'admitted_private_paths_only');
  const keys=Object.keys(result.env).sort();
  assert.deepEqual(keys,[
   'SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR',
   'SYSTEMIA_MEDICAL_DISCOVERY_ENABLED',
   'SYSTEMIA_MEDICAL_DISCOVERY_OUT_DIR'
  ]);
  const company=result.env.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR;
  const medical=result.env.SYSTEMIA_MEDICAL_DISCOVERY_OUT_DIR;
  assert.equal(path.basename(company),'kaidance-company-heartbeat');
  assert.equal(path.basename(medical),'kaidance-medical-discovery');
  assert.equal(path.dirname(company),path.dirname(medical));
  assert.equal(result.env.SYSTEMIA_MEDICAL_DISCOVERY_ENABLED,'true');
  assert.deepEqual(result.missionSources.map(x=>x.source_key),[
   'kaidance-company-heartbeat','kaidance-medical-discovery'
  ]);
  for(const source of result.missionSources){
   assert.equal(source.required,false);
   assert.equal(source.stale_after_seconds,900);
   assert.ok(source.path.startsWith('.private-medical-discovery/'));
   assert.ok(source.path.endsWith('/mission-snapshot.json'));
  }
  for(const dir of [path.dirname(company),company,medical]){
   assert.equal(fs.lstatSync(dir).mode&0o777,0o700);
   assert.equal(fs.lstatSync(dir).uid,process.getuid());
  }
  assert.equal(fs.existsSync(path.join(medical,'state.json')),false);
  const again=prepareMedicalCoreBindings({workspaceRoot:f.workspaceRoot,admission:{enabled:true}});
  assert.deepEqual(again.env,result.env);
 }finally{f.cleanup();}
});
test('reject malformed owner admission, shared or symlinked private binding',()=>{
 const f=fixture();
 try{
  for(const admission of [{enabled:false},{enabled:true,out:'/tmp/other'},{enabled:'true'}])
   assert.throws(()=>prepareMedicalCoreBindings({workspaceRoot:f.workspaceRoot,admission}),
    /medical_core_explicit_admission_required/);
  const parent=path.join(f.workspaceRoot,'.private-medical-discovery');
  fs.mkdirSync(parent,{mode:0o700});
  // On NextGen umask 077 turns mkdir(0750) into 0700. Explicitly model
  // a genuinely group-accessible existing directory before the rejection.
  fs.chmodSync(parent,0o750);
  assert.equal(fs.lstatSync(parent).mode&0o777,0o750);
  assert.throws(()=>prepareMedicalCoreBindings({workspaceRoot:f.workspaceRoot,
   admission:{enabled:true}}),/medical_core_private_directory_required/);
  fs.rmSync(parent,{recursive:true,force:true});
  fs.symlinkSync(f.workspaceRoot,parent);
  assert.throws(()=>prepareMedicalCoreBindings({workspaceRoot:f.workspaceRoot,
   admission:{enabled:true}}),/medical_core_private_directory_required/);
 }finally{f.cleanup();}
});
