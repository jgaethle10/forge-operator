// Bounded 3-anchor rigid registration with disjoint check correspondences.
// No feature detector, camera calibration, SLAM, or verified pose authority.
export function estimateRelativePose({anchors,checks,evidenceKind}={}, {maxResidualM=0.02,minBaselineM=0.1}={}){
 const fail=x=>{throw Error('spatial_registration_'+x)};
 const finite=x=>typeof x==='number'&&Number.isFinite(x);
 const vec=p=>Array.isArray(p)&&p.length===3&&p.every(x=>finite(x)&&Math.abs(x)<=10000)&&p[2]>0;
 const sub=(a,b)=>a.map((x,i)=>x-b[i]);
 const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
 const norm=a=>Math.hypot(...a);
 const scale=(a,s)=>a.map(x=>x*s);
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
 if(!['synthetic','unverified_reference'].includes(evidenceKind))fail('evidence_kind');
 if(!finite(maxResidualM)||maxResidualM<=0||maxResidualM>0.1||!finite(minBaselineM)||minBaselineM<0.01||minBaselineM>10)fail('limits');
 if(!Array.isArray(anchors)||anchors.length!==3||!Array.isArray(checks)||checks.length<3||checks.length>256)fail('pair_budget');
 const seen=new Set(),referencePoints=new Set(),movingPoints=new Set();
 for(const p of [...anchors,...checks]){
  if(!p||typeof p.id!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(p.id)||seen.has(p.id)||!vec(p.referenceM)||!vec(p.movingM))fail('invalid_pair');
  const a=JSON.stringify(p.referenceM),b=JSON.stringify(p.movingM);
  if(referencePoints.has(a)||movingPoints.has(b))fail('duplicate_point');
  seen.add(p.id);referencePoints.add(a);movingPoints.add(b);
 }
 function basis(points){
  const a=sub(points[1],points[0]),b=sub(points[2],points[0]);
  const la=norm(a),lb=norm(b);
  if(la<minBaselineM||lb<minBaselineM)fail('short_baseline');
  const x=scale(a,1/la),z0=cross(x,b),lz=norm(z0);
  if(lz<minBaselineM||lz/lb<0.15)fail('degenerate_anchors');
  const z=scale(z0,1/lz),y=cross(z,x);
  return [x,y,z];
 }
 const a=anchors.map(p=>p.referenceM),b=anchors.map(p=>p.movingM);
 const A=basis(a),B=basis(b);
 const rotation=Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>A.reduce((s,v,k)=>s+v[i]*B[k][j],0)));
 const apply=p=>rotation.map(row=>dot(row,p));
 const translationM=sub(a[0],apply(b[0]));
 if(translationM.some(x=>Math.abs(x)>10000))fail('translation_budget');
 const residual=p=>norm(sub(apply(p.movingM).map((x,i)=>x+translationM[i]),p.referenceM));
 const anchorResidualsM=anchors.map(residual),checkResidualsM=checks.map(residual);
 if(!checks.some(p=>Math.abs(dot(sub(p.referenceM,a[0]),A[2]))>=minBaselineM&&Math.abs(dot(sub(p.movingM,b[0]),B[2]))>=minBaselineM))fail('check_3d_coverage');
 if(Math.max(...anchorResidualsM,...checkResidualsM)>maxResidualM)fail('residual_limit');
 return {schema:'evercraft.spatial-perception.relative-pose-preview.v1',evidenceKind,pose:{rotation,translationM},anchorIds:anchors.map(p=>p.id),checkIds:checks.map(p=>p.id),anchorResidualsM,checkResidualsM,maxCheckResidualM:Math.max(...checkResidualsM),checkRmseM:Math.sqrt(checkResidualsM.reduce((s,x)=>s+x*x,0)/checks.length),maxResidualM,poseVerified:false,sourceMediaVerified:false,metricAccuracyVerified:false,correspondenceIdentityVerified:false,persistenceAuthorized:false,reviewRequired:true};
}
