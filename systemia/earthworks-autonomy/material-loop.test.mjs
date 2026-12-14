import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMaterialLoop,sampleMaterialLoop,materialHeight,CUT,DEPOSIT} from './material-loop.mjs';
test('complete deterministic controller loop, one delivery and return',()=>{
 const l=buildMaterialLoop();assert.deepEqual(l,buildMaterialLoop());assert.equal(l.duration,88);
 assert.deepEqual([...new Set(l.frames.map(f=>f.state))],['queue','approach','loading','haul','dump','return']);
 const end=l.frames.at(-1);assert.equal(end.cycles,1);assert.equal(end.excavatedTons,18);assert.equal(end.stockpileTons,18);assert.equal(end.onTruckTons,0);assert.equal(end.state,'queue');
 assert.equal(end.position.x,l.frames[0].position.x);assert.equal(end.position.z,l.frames[0].position.z);
});
test('interpolated mass conservation and persistent landforms across reversible scrubbing',()=>{
 const l=buildMaterialLoop();let prev=0;
 for(let t=0;t<=l.duration;t+=.125){const f=sampleMaterialLoop(l,t);assert.ok(Math.abs(f.excavatedTons-f.onTruckTons-f.stockpileTons)<1e-8);assert.ok(f.excavatedTons>=prev-1e-8);assert.ok(f.onTruckTons>=0&&f.onTruckTons<=l.capacityTons);assert.ok([f.position.x,f.position.z,f.position.heading].every(Number.isFinite));prev=f.excavatedTons;}
 const end=sampleMaterialLoop(l,88);assert.ok(materialHeight(...CUT,end)<0);assert.ok(materialHeight(...DEPOSIT,end)>0);assert.ok(Math.abs(materialHeight(...CUT,end)+materialHeight(...DEPOSIT,end))<1e-8);
 assert.equal(materialHeight(...CUT,sampleMaterialLoop(l,0)),0);
 assert.throws(()=>sampleMaterialLoop(l,NaN));
});
