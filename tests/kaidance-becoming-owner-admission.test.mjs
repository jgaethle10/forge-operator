import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {planOwnedBecomingWorlds,BECOMING_OWNER_FLAG}
 from '../systemia/compute/becoming-worlds-resident-admission.mjs';
const ROOT=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const PIN='81f67a1e50d0cf7246b02d1207dc665b9adab865';
function stage(t){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-becoming-stage-'));
 t.after(()=>fs.rmSync(tmp,{force:true,recursive:true}));
 const stage=path.join(tmp,'becoming-worlds-pinned-'+PIN.slice(0,12));
 fs.mkdirSync(stage,{mode:0o700});
 return {stagingRoot:tmp,stage};
}
test('off by default, no new scheduler, no inferred authority',()=>{
 assert.equal(BECOMING_OWNER_FLAG,'SYSTEMIA_BECOMING_CONTINUITY_ENABLED');
 const p=planOwnedBecomingWorlds();
 assert.equal(p.enabled,false);
 assert.deepEqual(p.service_env,{});
 assert.deepEqual(p.mission_sources,[]);
 assert.equal(p.service_added,false);
 assert.equal(p.code_write_authorized,false);
 assert.equal(p.new_scheduler_created,false);
});
test('exact owner-pinned source enables only existing 300-second Worlds cycle',t=>{
 const {stagingRoot,stage:source_dir}=stage(t);
 const p=planOwnedBecomingWorlds({
  admission:{enabled:true,source_dir,source_commit:PIN},
  workspaceRoot:'/owner-private/organism/compute/services/systemia-core/workspace',
  stagingRoot
 });
 assert.equal(p.enabled,true);
 assert.equal(p.source_pin,PIN);
 assert.equal(p.service_env.SYSTEMIA_BECOMING_CONTINUITY_ENABLED,'true');
 assert.equal(p.service_env.SYSTEMIA_BECOMING_STAGE_SOURCE_DIR,source_dir);
 assert.equal(p.service_env.SYSTEMIA_BECOMING_STAGE_COMMIT,PIN);
 assert.equal(p.service_env.SYSTEMIA_KAIDANCE_SABAN_WORLD_REVIEW_OUT_DIR,
  '/owner-private/organism/compute/services/systemia-core/workspace/kaidance-worlds-saban-review');
 assert.equal(p.mission_sources.length,1);
 assert.equal(p.mission_sources[0].source_key,'kaidance-becoming-worlds-continuity');
 assert.equal(p.mission_sources[0].required,false);
 for(const x of ['service_added','new_scheduler_created','code_write_authorized'])assert.equal(p[x],false);
 const config=JSON.parse(fs.readFileSync(path.join(ROOT,'systemia/core/resident-services.json'),'utf8'));
 const keys=config.services.filter(x=>x.service_key==='kaidance-worlds-saban-review');
 assert.equal(keys.length,1);
 assert.equal(keys[0].cadence_seconds,300);
 assert.equal(keys[0].optional_when_unconfigured,true);
});
test('incomplete, malicious, redirected and untrusted admission holds',t=>{
 const {stagingRoot,stage:source_dir}=stage(t);
 const valid={enabled:true,source_dir,source_commit:PIN};
 for(const bad of [
  null,false,{}, {enabled:false,source_dir,source_commit:PIN},
  {...valid,source_commit:'main'},
  {...valid,source_commit:'0'.repeat(40)},
  {...valid,source_dir:'/tmp/untrusted'},
  {...valid,source_dir:source_dir+'/../../private'},
  {...valid,source_dir:source_dir+'-suffix'}
 ]){
  if(bad===null)continue;
  assert.throws(()=>planOwnedBecomingWorlds({admission:bad,workspaceRoot:'/private/workspace',stagingRoot}));
 }
 assert.throws(()=>planOwnedBecomingWorlds({admission:valid,workspaceRoot:'relative',stagingRoot}));
 assert.throws(()=>planOwnedBecomingWorlds({admission:valid,workspaceRoot:'/private/workspace',
  stagingRoot:'/tmp/not-the-stage'}));
 const alias=path.join(stagingRoot,'becoming-worlds-pinned-'+PIN.slice(0,12));
 fs.rmSync(alias,{recursive:true});
 fs.symlinkSync(stagingRoot,alias);
 assert.throws(()=>planOwnedBecomingWorlds({admission:valid,workspaceRoot:'/private/workspace',stagingRoot}));
});
test('actual local-organism-to-Yard-to-Core source path is explicitly gated',()=>{
 const local=fs.readFileSync(path.join(ROOT,'systemia/compute/local-organism.mjs'),'utf8');
 const node=fs.readFileSync(path.join(ROOT,'systemia/compute/runtime-node.mjs'),'utf8');
 assert.match(local,/becomingWorldsAdmission: process\.env\.SYSTEMIA_BECOMING_CONTINUITY_ENABLED === 'true'/);
 assert.match(local,/\{becoming_worlds:becomingWorldsAdmission\}/);
 assert.match(node,/admission:body\.input\?\.becoming_worlds\|\|null/);
 assert.match(node,/\.\.\.becomingWorlds\.service_env/);
 assert.match(node,/\.\.\.becomingWorlds\.mission_sources/);
 const registry=JSON.parse(fs.readFileSync(path.join(ROOT,'systemia/core/resident-services.json'),'utf8'));
 const worlds=registry.services.filter(x=>x.service_key==='kaidance-worlds-saban-review');
 assert.equal(worlds.length,1);
 assert.equal(worlds[0].mode,'cycle');
 assert.equal(worlds[0].cadence_seconds,300);
 assert.equal(worlds[0].env_args['--out'],'SYSTEMIA_KAIDANCE_SABAN_WORLD_REVIEW_OUT_DIR');
});
