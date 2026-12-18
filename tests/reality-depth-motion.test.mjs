import test from 'node:test';
import assert from 'node:assert/strict';
import {render,classify,intersect} from '../research/reality-engine/depth-motion.mjs';
test('ray slab intersection handles parallel and forward rays',()=>{
 assert.equal(intersect([0,0,0],[0,0,1],[-1,-1,2],[1,1,3]),2);
 assert.equal(intersect([2,0,0],[0,0,1],[-1,-1,2],[1,1,3]),Infinity);
});
test('reference buffers deterministic and visible geometry finite',()=>{
 const a=render(0,128,72),b=render(0,128,72);
 for(const k of ['color','depth','ids','motion'])assert.deepEqual(a[k],b[k]);
 assert.ok(a.ids.includes(0)&&a.ids.includes(1)&&a.ids.includes(2));
 for(let i=0;i<a.ids.length;i++){if(a.ids[i])assert.ok(Number.isFinite(a.depth[i])&&a.depth[i]>0);else assert.equal(a.depth[i],Infinity)}
});
test('moving frames partition all pixels and exact candidates are bounded',()=>{
 const a=render(20,128,72),b=render(21,128,72),c=classify(b,a,128,72);
 assert.equal(c.candidate+c.rejected,c.total);
 assert.ok(c.candidate>0&&c.rejected>0&&c.exact<=c.candidate);
 assert.ok(b.motion.some(x=>Math.abs(x)>0.001));
});
