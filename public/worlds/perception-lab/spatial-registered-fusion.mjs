// Bind explicit correspondence indices to actual input point arrays before fusion.
import {estimateRelativePose} from './spatial-registration.mjs';
import {fuseSpatialViews} from './spatial-fusion.mjs';
export function registerAndFuseViews({reference,moving,anchorPairs,checkPairs}={}, {maxResidualM=0.02,minBaselineM=0.1,voxelSize=0.05,maxPoints=50000}={}){
 const fail=x=>{throw Error('spatial_registered_fusion_'+x)};
 const rawSchema='evercraft.spatial-perception.unposed-points.v1';
 for(const v of [reference,moving]){
  if(!v||v.schema!==rawSchema||v.pose!=null||v.poseVerified!==false||v.georegistered!==false||v.persistenceAuthorized!==false||v.depthKind!=='metric_camera_z'||v.coordinateFrame!=='camera_x_right_y_up_z_forward'||!Array.isArray(v.points)||v.points.length<6||v.points.length>50000)fail('view_contract');
 }
 if(reference.id===moving.id||reference.evidenceKind!==moving.evidenceKind)fail('view_identity');
 if(!Number.isInteger(maxPoints)||maxPoints<12||maxPoints>50000||reference.points.length+moving.points.length>maxPoints)fail('point_budget');
 if(!Array.isArray(anchorPairs)||anchorPairs.length!==3||!Array.isArray(checkPairs)||checkPairs.length<3||checkPairs.length>256)fail('pair_budget');
 const seenA=new Set(),seenB=new Set();
 const bind=([ai,bi],i)=>{
  if(!Number.isInteger(ai)||!Number.isInteger(bi)||ai<0||bi<0||ai>=reference.points.length||bi>=moving.points.length||seenA.has(ai)||seenB.has(bi))fail('pair_index');
  seenA.add(ai);seenB.add(bi);
  return {id:'pair-'+i,referenceM:reference.points[ai],movingM:moving.points[bi]};
 };
 const all=[...anchorPairs,...checkPairs];
 if(!all.every(p=>Array.isArray(p)&&p.length===2))fail('pair_shape');
 const pairs=all.map(bind);
 const registration=estimateRelativePose({anchors:pairs.slice(0,3),checks:pairs.slice(3),evidenceKind:reference.evidenceKind},{maxResidualM,minBaselineM});
 const posed=(v,pose)=>({schema:'evercraft.spatial-perception.posed-points.v1',id:v.id,depthKind:v.depthKind,coordinateFrame:v.coordinateFrame,evidenceKind:v.evidenceKind,sourceSha256:v.sourceSha256,points:v.points,georegistered:false,poseVerified:false,persistenceAuthorized:false,pose});
 const fusion=fuseSpatialViews([posed(reference,{rotation:[[1,0,0],[0,1,0],[0,0,1]],translationM:[0,0,0]}),posed(moving,registration.pose)],{voxelSize,maxPoints});
 return {schema:'evercraft.spatial-perception.registered-fusion-preview.v1',referenceViewId:reference.id,movingViewId:moving.id,registration,fusion,poseVerified:false,sourceMediaVerified:false,metricAccuracyVerified:false,geometryReconstructed:false,collisionAuthority:false,persistenceAuthorized:false,reviewRequired:true};
}
