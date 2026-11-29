import test from 'node:test';
import assert from 'node:assert/strict';
import {fuseMetricPacket} from '../public/worlds/perception-lab/metric-fusion-bridge.mjs';
function fixture(){
 const a=Array.from({length:40},(_,i)=>[.025+(i%5)*.1,.025+(Math.floor(i/5)%4)*.1,2.025+Math.floor(i/20)*.2]);
 const b=a.map(([x,y,z])=>[x-.1,y,z]);
 b[0]=[5,5,5]; b[31]=[6,6,6];
 const fit=Array.from({length:30},(_,i)=>i),check=Array.from({length:10},(_,i)=>30+i);
 const denied={poseVerified:false,sourceMediaVerified:false,metricAccuracyVerified:false,persistenceAuthorized:false,reviewRequired:true};
 const k={fx:300,fy:300,cx:319.5,cy:239.5,depthKind:'metric_camera_z',poseVerified:false};
 return {schema:'evercraft.spatial-perception.metric-fusion-input.v1',evidenceKind:'synthetic',imageShape:[480,640],pixelSha256:['a'.repeat(64),'b'.repeat(64)],depthArraySha256:['c'.repeat(64),'d'.repeat(64)],depthDtypes:['float32','float32'],intrinsics:[k,k],matchCount:40,matchIndices:fit.concat(check),referencePointsM:a,movingPointsM:b,...denied,
 registration:{schema:'evercraft.spatial-perception.metric-consensus-preview.v1',pose:{rotation:[[1,0,0],[0,1,0],[0,0,1]],translationM:[.1,0,0]},fitIndices:fit,checkIndices:check,fitInlierIndices:fit.filter(i=>i!==0),checkInlierIndices:check.filter(i=>i!==31),checkResidualsM:check.map(i=>Math.hypot(...b[i].map((x,j)=>x+(j===0?.1:0)-a[i][j]))),checkInlierRmseM:0,toleranceM:.025,...denied}};
}
test('verified arithmetic excludes rejected pairs before existing voxel fusion',()=>{
 const p=fixture(),before=JSON.stringify(p),r=fuseMetricPacket(p);
 assert.equal(r.rejectedCount,2);assert.equal(r.acceptedMatchIndices.length,38);
 assert.equal(r.fusion.inputCount,76);assert.equal(r.fusion.pointCount,38);assert.equal(r.fusion.multiViewVoxelCount,38);
 assert.equal(r.sourceMediaVerified,false);assert.equal(r.persistenceAuthorized,false);assert.equal(r.geometryReconstructed,false);
 assert.equal(JSON.stringify(p),before);
});
test('invalid partitions, false inliers, altered residuals and authority fail closed',()=>{
 for(const mutate of [p=>p.registration.fitIndices[0]=30,p=>p.registration.fitInlierIndices.unshift(0),p=>p.registration.checkResidualsM[1]=0,p=>p.poseVerified=true,p=>p.registration.pose.rotation[2][2]=-1,p=>p.pixelSha256[0]='x',p=>p.matchIndices[0]=39]){
  const p=fixture();mutate(p);assert.throws(()=>fuseMetricPacket(p));
 }
});

import {inspectDenseReview,exportDensePly} from '../public/worlds/perception-lab/dense-review.mjs';
function denseFixture(){
 const registrationPacket=fixture(),k=registrationPacket.intrinsics[0],z=2;
 const referencePixels=[[1,1],[1,9],[9,9],[9,1]];
 return {schema:'evercraft.spatial-perception.dense-review.v1',registrationPacket,persistenceAuthorized:false,reviewRequired:true,surface:{
 schema:'evercraft.spatial-perception.dense-surface-preview.v1',evidenceKind:'synthetic',sampleCount:4,vertexCount:4,triangleCount:2,
 verticesM:referencePixels.map(([u,v])=>[(u-k.cx)*z/k.fx,(k.cy-v)*z/k.fy,z]),vertexRGB:[[210,60,12],[30,90,210],[20,40,80],[255,200,100]],referencePixels,triangles:[[0,1,2],[0,2,3]],
 rgbArraySha256:['e'.repeat(64),'f'.repeat(64)],depthArraySha256:[...registrationPacket.depthArraySha256],
 sourceMediaVerified:false,poseVerified:false,metricAccuracyVerified:false,geometryReconstructed:false,textureVerified:false,collisionAuthority:false,persistenceAuthorized:false,reviewRequired:true}};
}
test('dense review preserves color, position, provenance claims and PLY face indices',()=>{
 const p=denseFixture(),before=JSON.stringify(p),r=inspectDenseReview(p),ply=exportDensePly(p);
 assert.equal(r.vertexCount,4);assert.equal(r.triangleCount,2);assert.equal(r.vertices[0].rgb.join(','),'210,60,12');
 assert.equal(r.textureVerified,false);assert.equal(r.persistenceAuthorized,false);
 assert.ok(ply.startsWith('ply\nformat ascii 1.0\n'));assert.ok(ply.includes('element vertex 4\n'));assert.ok(ply.includes('element face 2\n'));
 assert.ok(ply.includes('210 60 12\n'));assert.ok(ply.endsWith('3 0 1 2\n3 0 2 3\n'));assert.equal(JSON.stringify(p),before);
});
test('dense structural review rejects altered geometry, color, topology, depth claims and authority',()=>{
 for(const mutate of [p=>p.surface.verticesM[0][0]+=1,p=>p.surface.vertexRGB[0][0]=256,p=>p.surface.triangles[0]=[0,0,1],p=>p.surface.triangles[1]=[2,1,0],p=>p.surface.depthArraySha256[0]='e'.repeat(64),p=>p.surface.persistenceAuthorized=true,p=>p.surface.referencePixels[0]=[9,9],p=>p.surface.vertexCount=30001,p=>p.registrationPacket.registration.pose.translationM[0]=2]){
 const p=denseFixture();mutate(p);assert.throws(()=>inspectDenseReview(p));assert.throws(()=>exportDensePly(p));
 }
});
