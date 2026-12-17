import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createFaieRuntime} from '../faie/runtime.mjs';
import {createFencedFaieSurface} from './fabric-faie-writer-authority.mjs';

function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'faie-writer-'));
 const authority=path.join(root,'authority');fs.mkdirSync(authority);fs.chmodSync(authority,0o755);
 const lockPath=path.join(authority,'faie.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
 return {root,lockOptions:{lockPath,ownerUid:process.getuid()},surfaceOptions:{
  stateDir:path.join(root,'state'),collectorConfig:{enabled:false},
  fetchImpl:async()=>{throw Error('unexpected_fixture_network')}
 }};
}
const external=f=>spawnSync('/usr/bin/flock',['-xn','-E','75',f.lockOptions.lockPath,'/bin/true'],{stdio:'ignore'}).status;
const snapshot=dir=>Object.fromEntries(fs.readdirSync(dir,{recursive:true}).sort().flatMap(name=>{
 const file=path.join(dir,name);
 return fs.statSync(file).isFile()?[[name,createHash('sha256').update(fs.readFileSync(file)).digest('hex')]]:[];
}));
const observation={
 observation_id:'usgs:yakima-water-2026-11-19',source_system:'systemia_sentinel_official',
 source_family:'usgs-water-data-api',observed_at:'2026-11-19T16:00:00Z',region_keys:['yakima-wa'],
 domains:['water','environment'],kind:'official_water_gauge',evidence_state:'observed',
 reliability:0.9,anomaly_score:0.2,summary:'Synthetic official-shaped water discharge fixture.',
 provenance_refs:['https://api.waterdata.usgs.gov/ogcapi/v0/collections/latest-continuous/items/YK1?f=json'],
 facts:{metric_value:75,metric_unit:'cfs'}
};
test('FAIE contender never opens shared state or provisions alternate state; explicit successor preserves archive',async()=>{
 const f=fixture();let a,b,c,alternate;
 try{
  // Offline fixture setup, before any cooperating resident is running.
  const seed=createFaieRuntime(f.surfaceOptions);
  try{seed.ingest(observation,{now:'2026-11-19T16:05:00Z'});}finally{seed.close();}
  a=createFencedFaieSurface(f);
  assert.equal(a.state,'held');assert.equal(external(f),75);
  assert.equal(a.surface.health().land_history_archive.archived_records,1);
  const before=snapshot(f.surfaceOptions.stateDir);
  b=createFencedFaieSurface(f);
  assert.equal(b.state,'contended');assert.equal(b.surface,null);
  assert.deepEqual(snapshot(f.surfaceOptions.stateDir),before);
  const other=path.join(f.root,'alternate');
  alternate=createFencedFaieSurface({...f,surfaceOptions:{...f.surfaceOptions,stateDir:other}});
  assert.equal(alternate.state,'contended');assert.equal(fs.existsSync(other),false);
  await Promise.all([a.close(),a.close()]);
  assert.equal(external(f),0);
  assert.equal(b.surface,null);
  assert.throws(()=>a.surface.start(),/faie_writer_closing/);
  c=createFencedFaieSurface(f);
  assert.equal(c.state,'held');assert.equal(c.surface.health().land_history_archive.archived_records,1);
  assert.equal(c.surface.health().land_history_archive.backfilled_existing_public_records,0);
 }finally{
  try{await Promise.all([a?.close(),b?.close(),c?.close(),alternate?.close()]);}
  finally{fs.rmSync(f.root,{recursive:true,force:true});}
 }
});
test('FAIE missing authority fails closed before state initialization; injected runtime rejected',async()=>{
 const f=fixture();
 try{
  fs.unlinkSync(f.lockOptions.lockPath);
  const result=createFencedFaieSurface(f);
  assert.equal(result.state,'unavailable');assert.equal(result.surface,null);
  assert.equal(fs.existsSync(f.surfaceOptions.stateDir),false);
  assert.equal(fs.existsSync(f.lockOptions.lockPath),false);
  await result.close();
  assert.throws(()=>createFencedFaieSurface({...f,surfaceOptions:{...f.surfaceOptions,runtime:{}}}),/faie_external_runtime_not_fenceable/);
 }finally{fs.rmSync(f.root,{recursive:true,force:true});}
});
test('FAIE explicit collector startup and shutdown release authority only after quiesce',async()=>{
 const f=fixture();let a,b;
 try{
  a=createFencedFaieSurface(f);
  a.surface.start();
  const closed=a.close();
  assert.equal(external(f),75);
  assert.throws(()=>a.surface.start(),/faie_writer_closing/);
  await closed;
  assert.equal(external(f),0);
  b=createFencedFaieSurface(f);
  assert.equal(b.state,'held');
  assert.equal(b.surface.health().land_history_archive.status,'active');
 }finally{
  try{await Promise.all([a?.close(),b?.close()]);}
  finally{fs.rmSync(f.root,{recursive:true,force:true});}
 }
});
