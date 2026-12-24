import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTerrain,buildVegetation,buildWorksiteRecipe,routeToWorld,SITE} from './worksite-scene.mjs';
import {ROUTES,CUT,DEPOSIT} from './material-loop.mjs';

test('procedural worksite is deterministic, bounded and meter-labelled as unsurveyed',()=>{
 const a=buildWorksiteRecipe(20261213),b=buildWorksiteRecipe(20261213);
 assert.deepEqual(a,b);assert.equal(a.schema,'evercraft.earthworks.cinematic-worksite.v1');
 assert.equal(a.site.surveyed,false);assert.equal(a.terrain.physicalVolumeCalibrated,false);
 assert.equal(a.terrain.baseHeights.length,SITE.nx*SITE.nz);
 assert.equal(a.terrain.excavationDelta.length,SITE.nx*SITE.nz);
 assert.equal(a.terrain.stockpileDelta.length,SITE.nx*SITE.nz);
 for(const values of [a.terrain.baseHeights,a.terrain.excavationDelta,a.terrain.stockpileDelta])assert.ok(values.every(Number.isFinite));
 assert.ok(a.terrain.excavationDelta.some(v=>v<-.1));
 assert.ok(a.terrain.stockpileDelta.some(v=>v>.1));
 assert.deepEqual(a.routes.approach[0],routeToWorld(ROUTES.approach[0]));
 assert.deepEqual(a.workZones.digFace.center,routeToWorld(CUT));
 assert.deepEqual(a.workZones.stockpile.center,routeToWorld(DEPOSIT));
 assert.equal(a.render.frameCount,a.render.previewSeconds*a.render.fps);
 assert.equal(a.limitations.customerDeliveryAuthorized,false);
});
test('vegetation remains outside the core work area and route corridor',()=>{
 const trees=buildVegetation(44,24),again=buildVegetation(44,24);
 assert.deepEqual(trees,again);assert.equal(trees.length,24);
 assert.equal(new Set(trees.map(t=>t.id)).size,trees.length);
 assert.ok(trees.every(t=>Number.isFinite(t.x)&&Number.isFinite(t.z)&&t.height>=5&&t.crown>=1.5));
 for(const t of trees)assert.ok(!(Math.abs(t.x)<27&&Math.abs(t.z)<20));
});
test('seed changes terrain and vegetation without changing geometry contract',()=>{
 const a=buildWorksiteRecipe(10),b=buildWorksiteRecipe(11);
 assert.notDeepEqual(a.terrain.baseHeights,b.terrain.baseHeights);
 assert.notDeepEqual(a.vegetation,b.vegetation);
 assert.equal(a.terrain.nx,b.terrain.nx);assert.equal(a.terrain.nz,b.terrain.nz);
});
