import test from 'node:test';
import assert from 'node:assert/strict';
import {FLEET_CANDIDATES,fleetPose} from './cinematic-fleet.mjs';
test('candidate identity and provenance are explicit',()=>{
 assert.equal(FLEET_CANDIDATES.length,3);
 assert.equal(new Set(FLEET_CANDIDATES.map(x=>x.id)).size,3);
 for(const x of FLEET_CANDIDATES){assert.equal(x.url,'https://tevy.dev/models/'+x.id+'/v1/lod0.glb');assert.equal(x.declaredLicense,'CC0-1.0');assert.ok(x.triangles>0);}
});
test('fleet enters and departs; bounded deterministic choreography',()=>{
 for(let t=0;t<=84;t+=.25)for(const a of FLEET_CANDIDATES){
  const p=fleetPose(a.id,t);assert.deepEqual(p,fleetPose(a.id,t));
  assert.ok([p.x,p.z,p.yaw].every(Number.isFinite));assert.ok(Math.abs(p.x)<=8.5&&Math.abs(p.z)<=8.5);
  if(t===0||t===84)assert.equal(p.visible,false);
 }
 assert.equal(fleetPose('bulldozer',26).visible,true);
 assert.equal(fleetPose('dump-truck',26).visible,true);
 assert.equal(fleetPose('concrete-pump-truck',52).visible,true);
 assert.throws(()=>fleetPose('unknown',1));assert.throws(()=>fleetPose('bulldozer',NaN));
});
