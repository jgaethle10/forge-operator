import test from 'node:test';
import assert from 'node:assert/strict';
import {projectState,siteHeight} from './project-lifecycle.mjs';
test('persistent deterministic lifecycle reaches completed site and removes equipment',()=>{
 const end=projectState(84);
 assert.equal(end.phase,'Completed site');
 assert.equal(end.machineVisible,false);
 assert.equal(projectState(0).machineVisible,false);
 assert.equal(projectState(8).machineVisible,true);
 for(const key of ['clearing','grading','utilityInstalled','foundation','frame','walls','roof','paving','landscape'])assert.equal(end[key],1);
 assert.equal(end.trenchOpen,0);
 assert.deepEqual(projectState(37),projectState(37));
 assert.throws(()=>projectState(NaN));
});
test('terrain is finite, excavation is temporary, and foundation pad is graded',()=>{
 for(const t of [0,20,37,49,56,84])for(let i=0;i<=100;i++)for(let j=0;j<=100;j++)assert.ok(Number.isFinite(siteHeight(i*.17-8.5,j*.17-8.5,projectState(t))));
 assert.equal(siteHeight(2.4,-.3,projectState(37)),-.28);
 assert.equal(siteHeight(2.4,-.3,projectState(84)),0);
 assert.equal(siteHeight(0,0,projectState(84)),0);
});
test('progress remains monotonic except temporary open trench; bounds respected',()=>{
 let prev=projectState(0);
 for(let t=.25;t<=84;t+=.25){const s=projectState(t);for(const key of ['clearing','grading','utilityInstalled','foundation','frame','walls','roof','paving','landscape'])assert.ok(s[key]>=prev[key]&&s[key]<=1);assert.ok(s.trenchOpen>=0&&s.trenchOpen<=1);prev=s;}
});
