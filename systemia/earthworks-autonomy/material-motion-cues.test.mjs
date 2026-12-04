import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMaterialLoop} from './material-loop.mjs';
import {motionCue,liftSign} from './material-motion-cues.mjs';
test('bounded repeatable motion, rest during travel and at endpoints',()=>{
 const l=buildMaterialLoop(),fields=['boom','stick','bucket','slew','bed'],limits=[9,7,10,12,30];let transfers=new Set();
 for(let t=0;t<=l.duration;t+=.025){
  const c=motionCue(l,t);assert.deepEqual(c,motionCue(l,t));
  fields.forEach((k,i)=>assert.ok(Number.isFinite(c[k])&&Math.abs(c[k])<=limits[i]+1e-8));
  if(c.transfer){transfers.add(c.transfer);assert.ok(c.transferProgress>=0&&c.transferProgress<=1);}
 }
 assert.deepEqual([...transfers],['load','dump']);
 for(const t of [0,25,40,65,88]){const c=motionCue(l,t);fields.forEach(k=>assert.equal(Math.abs(c[k]),0));assert.equal(c.transfer,null);}
 assert.throws(()=>motionCue(l,NaN));
});
test('candidate lift sign rejects degenerate and near-vertical levers',()=>{
 assert.equal(liftSign([1,0,0],[0,0,1]),-1);
 assert.equal(liftSign([-1,0,0],[0,0,1]),1);
 assert.equal(liftSign([0,0,1],[1,0,0]),1);
 assert.equal(liftSign([0,0,1],[-1,0,0]),-1);
 assert.equal(liftSign([1,0,0],[0,1,0]),null);
 assert.equal(liftSign([0,0,0],[0,0,1]),null);
 assert.equal(liftSign([1,0,0],[0,0,0]),null);
 assert.throws(()=>liftSign([NaN,0,0],[1,0,0]));
});
