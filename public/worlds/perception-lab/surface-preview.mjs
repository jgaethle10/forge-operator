// Conservative surface candidates: no hole filling, no occlusion inference or asset admission.
export function buildSurfacePreview(review){
 const fail=x=>{throw Error('spatial_surface_'+x)};
 if(review?.schema!=='evercraft.spatial-perception.metric-fusion-review.v1'||review.poseVerified!==false||review.metricAccuracyVerified!==false||review.sourceMediaVerified!==false||review.geometryReconstructed!==false||review.persistenceAuthorized!==false||review.reviewRequired!==true)fail('review_contract');
 const f=review.fusion,points=f?.points,s=f?.voxelSizeM;
 if(f?.schema!=='evercraft.spatial-perception.fusion-preview.v1'||s!==.05||!Array.isArray(points)||points.length>4000||f.pointCount!==points.length)fail('point_contract');
 const columns=new Map(),keys=new Set(),vertices=[],triangles=[];
 let singleViewColumns=0,ambiguousColumns=0,rejectedCells=0;
 for(const p of points){
  if(typeof p.voxel!=='string'||!/^(-?\d+),(-?\d+),(-?\d+)$/.test(p.voxel)||keys.has(p.voxel))fail('voxel');
  keys.add(p.voxel);
  const [x,y,z]=p.voxel.split(',').map(Number);
  if(![x,y,z].every(v=>Number.isSafeInteger(v)&&Math.abs(v)<=800000)||!Array.isArray(p.positionM)||p.positionM.length!==3||!p.positionM.every((v,i)=>typeof v==='number'&&Number.isFinite(v)&&v>=[x,y,z][i]*s-1e-8&&v<=([x,y,z][i]+1)*s+1e-8))fail('position');
  if(!Array.isArray(p.sourceViewIds)||new Set(p.sourceViewIds).size!==p.supportViews||!p.sourceViewIds.every(v=>v==='reference'||v==='moving')||![1,2].includes(p.supportViews)||!Number.isInteger(p.samples)||p.samples<p.supportViews)fail('support');
  const key=x+','+y;
  if(!columns.has(key))columns.set(key,[]);
  columns.get(key).push({x,y,z,p});
 }
 const eligible=new Map();
 for(const [key,rows] of columns){
  if(rows.length!==1){ambiguousColumns++;continue;}
  const row=rows[0];
  if(row.p.supportViews!==2){singleViewColumns++;continue;}
  eligible.set(key,{...row,index:vertices.length});
  vertices.push({positionM:[...row.p.positionM],sourceVoxel:row.p.voxel});
 }
 const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
 const area=(a,b,c)=>{
  const u=b.map((v,i)=>v-a[i]),v=c.map((v,i)=>v-a[i]);
  return Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0])/2;
 };
 for(const row of eligible.values()){
  const {x,y}=row;
  const corners=[row,eligible.get((x+1)+','+y),eligible.get((x+1)+','+(y+1)),eligible.get(x+','+(y+1))];
  if(corners.some(v=>!v))continue;
  const p=corners.map(c=>c.p.positionM);
  if(Math.max(...p.map(v=>v[2]))-Math.min(...p.map(v=>v[2]))>s+1e-9||
     [[0,1],[1,2],[2,3],[3,0]].some(([a,b])=>distance(p[a],p[b])>1.8*s)){
   rejectedCells++;continue;
  }
  const variants=distance(p[0],p[2])<=distance(p[1],p[3])?[[0,1,2],[0,2,3]]:[[0,1,3],[1,2,3]];
  if(variants.some(([a,b,c])=>area(p[a],p[b],p[c])<.05*s*s||Math.max(distance(p[a],p[b]),distance(p[b],p[c]),distance(p[c],p[a]))>2.2*s)){rejectedCells++;continue;}
  for(const tri of variants)triangles.push(tri.map(i=>corners[i].index));
 }
 return {schema:'evercraft.spatial-perception.surface-preview.v1',method:'reference_xy_adjacent_shared_voxel_quads',vertices,triangles,triangleCount:triangles.length,ambiguousColumns,singleViewColumns,rejectedCells,coordinateFrame:'supplied_local_pose_frame',sourceMediaVerified:false,poseVerified:false,metricAccuracyVerified:false,geometryReconstructed:false,watertight:false,textureVerified:false,collisionAuthority:false,persistenceAuthorized:false,reviewRequired:true};
}
