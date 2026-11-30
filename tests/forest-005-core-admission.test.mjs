import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {resolveCompanyHeartbeatBindings} from '../systemia/compute/company-heartbeat-admission.mjs';

function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'company-admission-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 return root;
}
test('default and false leave existing workspace and services untouched',t=>{
 const workspaceRoot=fixture(t);
 for(const admission of [undefined,false])assert.deepEqual(resolveCompanyHeartbeatBindings({admission,workspaceRoot}),{});
 assert.deepEqual(fs.readdirSync(workspaceRoot),[]);
});
test('exact owner opt-in creates one private durable company root and is idempotent',t=>{
 const workspaceRoot=fixture(t);
 const env=resolveCompanyHeartbeatBindings({admission:true,workspaceRoot});
 assert.deepEqual(env,{SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR:path.join(workspaceRoot,'company-private','kaidance-company-heartbeat'),SYSTEMIA_FOREST_GROWTH_ENABLED:'true'});
 for(const dir of [path.dirname(env.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR),env.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR]){
  assert.equal(fs.statSync(dir).mode&0o777,0o700);
  assert.equal(fs.statSync(dir).uid,process.getuid());
 }
 fs.writeFileSync(path.join(env.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR,'preserved'), 'existing');
 assert.deepEqual(resolveCompanyHeartbeatBindings({admission:true,workspaceRoot}),env);
 assert.equal(fs.readFileSync(path.join(env.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR,'preserved'),'utf8'),'existing');
});
test('truthy strings, relative roots, unsafe permissions, and symlinks hold',t=>{
 const workspaceRoot=fixture(t);
 for(const admission of ['true',1,{},null])assert.throws(()=>resolveCompanyHeartbeatBindings({admission,workspaceRoot}),/admission_invalid/);
 assert.throws(()=>resolveCompanyHeartbeatBindings({admission:true,workspaceRoot:'relative'}),/workspace_hold/);
 const base=path.join(workspaceRoot,'company-private');fs.mkdirSync(base,{mode:0o755});fs.chmodSync(base,0o755);
 assert.throws(()=>resolveCompanyHeartbeatBindings({admission:true,workspaceRoot}),/private_root_hold/);
 fs.rmdirSync(base);const other=path.join(workspaceRoot,'other');fs.mkdirSync(other,{mode:0o700});fs.symlinkSync(other,base);
 assert.throws(()=>resolveCompanyHeartbeatBindings({admission:true,workspaceRoot}),/private_root_hold/);
 assert.deepEqual(fs.readdirSync(other),[]);
});
test('existing Core and organism pass only explicit admission, with no separate scheduler',()=>{
 const core=fs.readFileSync(new URL('../systemia/compute/runtime-node.mjs',import.meta.url),'utf8');
 const local=fs.readFileSync(new URL('../systemia/compute/local-organism.mjs',import.meta.url),'utf8');
 assert.match(core,/admission: body\.input\?\.forest_growth/);
 assert.match(core,/\.\.\.companyHeartbeatEnv,/);
 assert.match(local,/forestGrowth === true \? \{forest_growth:true\}/);
 assert.match(local,/EVERCRAFT_LOCAL_FOREST_GROWTH_ENABLED === 'true'/);
});
