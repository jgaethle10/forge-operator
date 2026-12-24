import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMaterialLoop} from './material-loop.mjs';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {buildWorksiteRecipe} from './worksite-scene.mjs';
import {worldDefinition,buildWorldTimeline,verifyTerrainMaps} from './generate-worksite-world.mjs';
import {verifyWorldSnapshot} from '../world-engine/engine.ts';
import {verifyVisualFrameContract} from '../world-engine/visual.ts';

test('EarthWorks material loop compiles into deterministic canonical World Engine frames',()=>{
 const recipe=buildWorksiteRecipe(20261213),loop=buildMaterialLoop();
 const assets={
  excavator:{sha256:'a'.repeat(64)},
  truck:{sha256:'b'.repeat(64)},
  terrainMaps:[]
 };
 const world=worldDefinition(recipe,assets),first=buildWorldTimeline(world,recipe,loop),second=buildWorldTimeline(world,recipe,loop);
 assert.equal(first.replay.deterministic,true);
 assert.deepEqual(first.replay,second.replay);
 assert.deepEqual(first.timeline,second.timeline);
 assert.equal(first.timeline.length,loop.frames.length);
 for(const frame of first.timeline){
  assert.ok(verifyWorldSnapshot(frame.worldSnapshot));
  assert.ok(verifyVisualFrameContract(frame.visualFrame));
  const truck=frame.worldSnapshot.entities.find(e=>e.id==='HT-01');
  const props=truck.properties;
  assert.ok(Math.abs(props.excavatedTons-props.payloadTons-props.stockpileTons)<1e-8);
  assert.ok(frame.visualFrame.renderables.some(r=>r.entityId==='EX-01'));
  assert.ok(frame.visualFrame.renderables.some(r=>r.entityId==='HT-01'));
  assert.ok(frame.visualFrame.renderables.some(r=>r.entityId==='SITE-TERRAIN'));
 }
 const headings=first.timeline.map(f=>f.worldSnapshot.entities.find(e=>e.id==='HT-01').transform.rotationDeg?.y);
 assert.ok(headings.every(Number.isFinite));assert.ok(new Set(headings.map(x=>x.toFixed(3))).size>1);
 const final=first.timeline.at(-1).worldSnapshot.entities.find(e=>e.id==='HT-01').properties;
 assert.equal(final.state,'queue');
 assert.equal(final.payloadTons,0);
 assert.equal(final.excavatedTons,18);
 assert.equal(final.stockpileTons,18);
 assert.equal(first.timeline.at(-1).worldSnapshot.tick,loop.frames.length-1);
 assert.ok(first.timeline.some(f=>f.visualFrame.camera.cameraId==='camera-follow'));
});

test('terrain intake verifies six maps from the supplied material root',async()=>{
 const root=await mkdtemp(join(tmpdir(),'evercraft-terrain-materials-'));
 const required=['muddy_tracks-diff.jpg','muddy_tracks-nor_gl.jpg','muddy_tracks-rough.jpg','rock_ground-diff.jpg','rock_ground-nor_gl.jpg','rock_ground-rough.jpg'];
 try{
  const files=[];
  for(const file of required){
   const bytes=Buffer.from('fixture:'+file);
   await writeFile(join(root,file),bytes);
   files.push({file,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),declared_license:'CC0-1.0',source:'fixture',asset_page:'fixture'});
  }
  await writeFile(join(root,'receipt.json'),JSON.stringify({schema:'evercraft.earthworks.terrain-intake.v1',files}));
  const verified=await verifyTerrainMaps(root);
  assert.equal(verified.length,6);
  assert.deepEqual(verified.map(x=>x.file),required);
  await writeFile(join(root,required[0]),Buffer.from('tampered'));
  await assert.rejects(()=>verifyTerrainMaps(root),/terrain_map_integrity_hold/);
 }finally{
  await rm(root,{recursive:true,force:true});
 }
});
