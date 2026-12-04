import test from 'node:test';
import assert from 'node:assert/strict';
import {benchmark,bounds} from '../research/reality-engine/selective.mjs';
test('selective renderer preserves all four buffers and skips intersection work',()=>{
 const r=benchmark([0,1,20,50,100,180,250,399,480,520,700,900],128,72);
 assert.equal(r.mismatches,0);assert.ok(r.rays<r.referenceRays);
 console.log(JSON.stringify(r));
});
test('camera crossing geometry falls back to full screen',()=>{
 assert.deepEqual(bounds({min:[-1,-1,-1],max:[1,1,1]},[0,0,0],128,72),[0,0,127,71]);
 assert.equal(bounds({min:[-1,-1,-2],max:[1,1,-1]},[0,0,0],128,72),null);
});
