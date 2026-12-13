import test from 'node:test';
import assert from 'node:assert/strict';
import {sectionTriangles,assemblyFrame} from './cutaway-core.mjs';

test('visible and hidden triangles',()=>{
 assert.equal(sectionTriangles([1,0,0,2,1,0,2,0,1],[1,0,0],0).triangles.length,9);
 assert.equal(sectionTriangles([-1,0,0,-2,1,0,-2,0,1],[1,0,0],0).triangles.length,0);
});
test('actual split triangle and uncapped section edge',()=>{
 const r=sectionTriangles([-1,0,0,1,1,0,1,0,1],[1,0,0],0);
 assert.equal(r.triangles.length,18);
 assert.equal(r.sectionSegments.length,6);
 assert.equal(r.sectionCapped,false);
 assert.ok(r.triangles.every((v,i)=>i%3!==0||v>=0));
 assert.deepEqual(r.sectionSegments,[0,.5,0,0,0,.5]);
});
test('normalized plane offset and on-plane vertex',()=>{
 assert.equal(sectionTriangles([1,0,0,2,1,0,2,0,1],[2,0,0],1).triangles.length,9);
 const r=sectionTriangles([0,0,0,-1,1,0,1,0,1],[1,0,0],0);
 assert.equal(r.triangles.length,9);
 assert.equal(r.sectionSegments.length,6);
});
test('assembly endpoints, easing, moving annotation anchor and nonmutation',()=>{
 const parts=[{id:'motor',origin:[1,2,3],explodeOffset:[4,0,0],anchor:[0,1,0]}];
 const before=JSON.stringify(parts);
 assert.deepEqual(assemblyFrame(parts,0)[0].translation,[1,2,3]);
 assert.deepEqual(assemblyFrame(parts,1)[0].worldAnchor,[5,3,3]);
 assert.equal(assemblyFrame(parts,.5)[0].translation[0],3);
 assert.equal(JSON.stringify(parts),before);
});
test('invalid geometry, zero normal, duplicate IDs and bad progress fail closed',()=>{
 const p={id:'x',origin:[0,0,0],explodeOffset:[0,0,0],anchor:[0,0,0]};
 assert.throws(()=>sectionTriangles([],[0,0,0],0));
 assert.throws(()=>sectionTriangles([NaN],[1,0,0],0));
 assert.throws(()=>assemblyFrame([p,p],1));
 assert.throws(()=>assemblyFrame([p],1.1));
});
