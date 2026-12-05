import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSurfacePreview} from '../public/worlds/perception-lab/surface-preview.mjs';
const point=(x,y,z=40,shared=true)=>({voxel:[x,y,z].join(','),positionM:[x,y,z].map(v=>v*.05+.025),sourceViewIds:shared?['reference','moving']:['reference'],supportViews:shared?2:1,samples:shared?2:1});
const grid=()=>Array.from({length:36},(_,i)=>point(i%6,Math.floor(i/6)));
const review=points=>({schema:'evercraft.spatial-perception.metric-fusion-review.v1',poseVerified:false,metricAccuracyVerified:false,sourceMediaVerified:false,geometryReconstructed:false,persistenceAuthorized:false,reviewRequired:true,fusion:{schema:'evercraft.spatial-perception.fusion-preview.v1',voxelSizeM:.05,points,pointCount:points.length}});
test('6x6 observed shared grid produces 50 local triangles with no geometry authority',()=>{
 const input=review(grid()),before=JSON.stringify(input),r=buildSurfacePreview(input);
 assert.equal(r.vertices.length,36);assert.equal(r.triangleCount,50);
 assert.ok(r.triangles.every(t=>t.length===3&&new Set(t).size===3&&t.every(i=>i>=0&&i<36)));
 assert.equal(r.watertight,false);assert.equal(r.collisionAuthority,false);assert.equal(r.persistenceAuthorized,false);assert.equal(JSON.stringify(input),before);
});
test('missing interior point, single-view point and ambiguous depth column remain holes',()=>{
 const g=grid();
 const variants=[g.filter((_,i)=>i!==14),g.map((p,i)=>i===14?point(2,2,40,false):p),[...g,point(2,2,45)]];
 for(const points of variants){const r=buildSurfacePreview(review(points));assert.equal(r.triangleCount,42);assert.ok(!r.vertices.some(v=>v.sourceVoxel==='2,2,40'));}
});
test('depth discontinuity is never bridged',()=>{
 const g=grid().map((p,i)=>i%6>=3?point(i%6,Math.floor(i/6),45):p);
 const r=buildSurfacePreview(review(g));assert.equal(r.triangleCount,40);assert.equal(r.rejectedCells,5);
});
test('malformed coordinate, duplicate voxel and authority escalation rejected',()=>{
 const p=grid();assert.throws(()=>buildSurfacePreview(review([...p,p[0]])));
 const bad=grid();bad[0].positionM=[100,100,100];assert.throws(()=>buildSurfacePreview(review(bad)));
 assert.throws(()=>buildSurfacePreview({...review(p),poseVerified:true}));
});
test('sparse points never produce artificial faces',()=>{
 const r=buildSurfacePreview(review([point(0,0),point(2,0),point(0,2),point(2,2)]));assert.equal(r.triangleCount,0);
});

import {fuseMetricPacket} from '../public/worlds/perception-lab/metric-fusion-bridge.mjs';
test('surface preview consumes existing validated metric fusion output',()=>{
 const points=grid().map(p=>p.positionM);
 const moving=points.map(([x,y,z])=>[x-.1,y,z]);
 const fit=Array.from({length:27},(_,i)=>i),check=Array.from({length:9},(_,i)=>27+i);
 const deny={poseVerified:false,sourceMediaVerified:false,metricAccuracyVerified:false,persistenceAuthorized:false,reviewRequired:true};
 const k={fx:300,fy:300,cx:319.5,cy:239.5,depthKind:'metric_camera_z',poseVerified:false};
 const packet={schema:'evercraft.spatial-perception.metric-fusion-input.v1',evidenceKind:'synthetic',imageShape:[480,640],pixelSha256:['a'.repeat(64),'b'.repeat(64)],depthArraySha256:['c'.repeat(64),'d'.repeat(64)],depthDtypes:['float32','float32'],intrinsics:[k,k],matchCount:36,matchIndices:[...fit,...check],referencePointsM:points,movingPointsM:moving,...deny,
 registration:{schema:'evercraft.spatial-perception.metric-consensus-preview.v1',pose:{rotation:[[1,0,0],[0,1,0],[0,0,1]],translationM:[.1,0,0]},fitIndices:fit,checkIndices:check,fitInlierIndices:fit,checkInlierIndices:check,checkResidualsM:check.map(()=>0),checkInlierRmseM:0,toleranceM:.025,...deny}};
 const r=buildSurfacePreview(fuseMetricPacket(packet));assert.equal(r.triangleCount,50);
 assert.equal(r.metricAccuracyVerified,false);
});
