import test from 'node:test';
import assert from 'node:assert/strict';
import {fuseSpatialViews} from '../public/worlds/perception-lab/spatial-fusion.mjs';
const identity=[[1,0,0],[0,1,0],[0,0,1]];
const view=(id,t,points)=>({id,schema:'evercraft.spatial-perception.posed-points.v1',depthKind:'metric_camera_z',coordinateFrame:'camera_x_right_y_up_z_forward',evidenceKind:'synthetic',georegistered:false,poseVerified:false,persistenceAuthorized:false,sourceSha256:null,pose:{rotation:identity,translationM:t},points});
const a=view('a',[0,0,0],[[.025,.025,2.025],[.525,.025,2.025]]);
const b=view('b',[1,0,0],[[-.975,.025,2.025],[-.475,.025,2.025]]);
test('translated cameras fuse overlapping samples into common local voxels',()=>{
 const r=fuseSpatialViews([a,b]);assert.equal(r.inputCount,4);assert.equal(r.pointCount,2);assert.equal(r.multiViewVoxelCount,2);
 assert.ok(r.points.every(p=>p.supportViews===2&&p.samples===2));assert.equal(r.geometryReconstructed,false);assert.equal(r.metricAccuracyVerified,false);
 assert.equal(r.persistenceAuthorized,false);assert.equal(r.collisionAuthority,false);
});
test('proper rotations transform camera points, reflections are rejected',()=>{
 const rotated={...b,pose:{rotation:[[0,-1,0],[1,0,0],[0,0,1]],translationM:[0,0,0]},points:[[.025,-.025,2.025]]};
 assert.equal(fuseSpatialViews([a,rotated]).multiViewVoxelCount,1);
 assert.throws(()=>fuseSpatialViews([a,{...b,pose:{rotation:[[1,0,0],[0,1,0],[0,0,-1]],translationM:[0,0,0]}}]),/reflected_pose/);
});
test('missing or invalid geometry, relative depth and forged authority fail closed',()=>{
 for(const [bad,reason] of [[{...b,id:'a'},/view_id/],[{...b,depthKind:'relative'},/input_contract/],[{...b,poseVerified:true},/authority/],[{...b,points:[[0,0,-1]]},/invalid_point/],[{...b,sourceSha256:'fake'},/source_digest/],[{...b,pose:{rotation:[[2,0,0],[0,1,0],[0,0,1]],translationM:[0,0,0]}},/nonrigid_pose/]])assert.throws(()=>fuseSpatialViews([a,bad]),reason);
 assert.throws(()=>fuseSpatialViews([a,b],{maxPoints:3}),/point_budget/);
});
test('equal per-view weighting and stable ordering; no source mutation',()=>{
 const crowded={...a,points:Array(20).fill([.01,.025,2.025])};
 const other=view('b',[0,0,0],[[.04,.025,2.025]]);
 const before=JSON.stringify([crowded,other]);const r=fuseSpatialViews([crowded,other]);
 assert.equal(r.pointCount,1);assert.ok(Math.abs(r.points[0].positionM[0]-.025)<1e-10);
 assert.deepEqual(r,fuseSpatialViews([other,crowded]));assert.equal(JSON.stringify([crowded,other]),before);
});
test('separate observed regions remain separate and are not invented',()=>{
 const other=view('b',[0,0,0],[[5.025,.025,2.025]]);
 const r=fuseSpatialViews([a,other]);assert.equal(r.pointCount,3);assert.equal(r.multiViewVoxelCount,0);
 assert.ok(r.points.every(p=>p.supportViews===1));
});

import {estimateRelativePose} from '../public/worlds/perception-lab/spatial-registration.mjs';
import {registerAndFuseViews} from '../public/worlds/perception-lab/spatial-registered-fusion.mjs';
const scenePoints=[[.225,.325,2.025],[1.225,.325,2.025],[.225,1.325,2.025],[.425,.725,3.025],[1.125,.925,2.725],[.725,.125,3.425]];
function registrationFixture(){
 const c=Math.cos(.4),s=Math.sin(.4),t=[.5,-.2,.3];
 const moved=scenePoints.map(p=>{const x=p[0]-t[0],y=p[1]-t[1];return [c*x+s*y,-s*x+c*y,p[2]-t[2]]});
 const v=(id,points)=>({schema:'evercraft.spatial-perception.unposed-points.v1',id,depthKind:'metric_camera_z',coordinateFrame:'camera_x_right_y_up_z_forward',evidenceKind:'synthetic',sourceSha256:null,points,georegistered:false,poseVerified:false,persistenceAuthorized:false});
 const pairs=scenePoints.map((referenceM,i)=>({id:'p'+i,referenceM,movingM:moved[i]}));
 return {input:{reference:v('ref',scenePoints),moving:v('move',moved),anchorPairs:[[0,0],[1,1],[2,2]],checkPairs:[[3,3],[4,4],[5,5]]},poseInput:{anchors:pairs.slice(0,3),checks:pairs.slice(3),evidenceKind:'synthetic'},t};
}
test('registration recovers known rigid transform with disjoint check points',()=>{
 const {poseInput,t}=registrationFixture();const r=estimateRelativePose(poseInput);
 assert.ok(r.maxCheckResidualM<1e-10);
 assert.ok(r.pose.translationM.every((x,i)=>Math.abs(x-t[i])<1e-10));
 assert.equal(r.poseVerified,false);assert.equal(r.correspondenceIdentityVerified,false);
});
test('registration rejects mismatches, degenerate anchors and reused evidence',()=>{
 const {poseInput:p}=registrationFixture();
 assert.throws(()=>estimateRelativePose({...p,checks:[...p.checks.slice(0,2),{...p.checks[2],movingM:[1,2,3]}]}),/residual_limit/);
 assert.throws(()=>estimateRelativePose({...p,anchors:[p.anchors[0],p.anchors[1],{...p.anchors[2],referenceM:[2.225,.325,2.025]}]}),/degenerate_anchors/);
 assert.throws(()=>estimateRelativePose({...p,checks:[p.anchors[0],...p.checks.slice(1)]}),/invalid_pair/);
 assert.throws(()=>estimateRelativePose({...p,checks:p.checks.map(x=>({...x,referenceM:[x.referenceM[0],x.referenceM[1],2.025],movingM:[x.movingM[0],x.movingM[1],1.725]}))}),/check_3d_coverage/);
});
test('registered fusion binds matches to source points and reuses existing fusion',()=>{
 const {input}=registrationFixture();const before=JSON.stringify(input);const r=registerAndFuseViews(input);
 assert.equal(r.fusion.inputCount,12);assert.equal(r.fusion.pointCount,6);assert.equal(r.fusion.multiViewVoxelCount,6);
 assert.equal(r.geometryReconstructed,false);assert.equal(r.persistenceAuthorized,false);assert.equal(r.collisionAuthority,false);
 assert.equal(JSON.stringify(input),before);
});
test('registered fusion refuses anchor reuse, mismatched index and supplied authority',()=>{
 const {input}=registrationFixture();
 assert.throws(()=>registerAndFuseViews({...input,checkPairs:[[0,0],[4,4],[5,5]]}),/pair_index/);
 assert.throws(()=>registerAndFuseViews({...input,checkPairs:[[3,3],[4,4],[5,4]]}),/pair_index/);
 assert.throws(()=>registerAndFuseViews({...input,moving:{...input.moving,pose:{}}}),/view_contract/);
 assert.throws(()=>registerAndFuseViews({...input,moving:{...input.moving,depthKind:'relative'}}),/view_contract/);
});
