// Local structural review; source array claims and physical calibration are not independently verified.
import {fuseMetricPacket} from './metric-fusion-bridge.mjs';
export function inspectDenseReview(packet){
 const fail=x=>{throw Error('dense_review_'+x)};
 const denied=o=>o&&o.poseVerified===false&&o.sourceMediaVerified===false&&o.metricAccuracyVerified===false&&o.persistenceAuthorized===false&&o.reviewRequired===true;
 if(packet?.schema!=='evercraft.spatial-perception.dense-review.v1'||packet.persistenceAuthorized!==false||packet.reviewRequired!==true)fail('packet');
 const reg=packet.registrationPacket,s=packet.surface;
 if(s?.schema!=='evercraft.spatial-perception.dense-surface-preview.v1'||!denied(s)||s.geometryReconstructed!==false||s.textureVerified!==false||s.collisionAuthority!==false||s.evidenceKind!==reg?.evidenceKind)fail('surface');
 const registration=fuseMetricPacket(reg);
 const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
 if(!Array.isArray(s.rgbArraySha256)||s.rgbArraySha256.length!==2||!s.rgbArraySha256.every(digest)||!Array.isArray(s.depthArraySha256)||s.depthArraySha256.length!==2||!s.depthArraySha256.every((x,i)=>x===reg.depthArraySha256[i]))fail('source_claim');
 const n=s.vertexCount,m=s.triangleCount;
 if(!Number.isInteger(s.sampleCount)||s.sampleCount<0||s.sampleCount>30000||!Number.isInteger(n)||n<0||n>s.sampleCount||!Number.isInteger(m)||m<0||m>2*n)fail('budget');
 const a=s.verticesM,c=s.vertexRGB,p=s.referencePixels,t=s.triangles;
 if(![a,c,p].every(x=>Array.isArray(x)&&x.length===n)||!Array.isArray(t)||t.length!==m)fail('counts');
 const [h,w]=reg.imageShape,k=reg.intrinsics[0],seen=new Set();
 const vertices=a.map((v,i)=>{
  const rgb=c[i],uv=p[i];
  if(!Array.isArray(v)||v.length!==3||!v.every(x=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=2000000)||v[2]<.1||v[2]>1000)fail('position');
  if(!Array.isArray(rgb)||rgb.length!==3||!rgb.every(x=>Number.isInteger(x)&&x>=0&&x<=255))fail('color');
  if(!Array.isArray(uv)||uv.length!==2||!uv.every(Number.isInteger)||uv[0]<1||uv[0]>=w-1||uv[1]<1||uv[1]>=h-1||seen.has(uv.join(',')))fail('pixel');
  seen.add(uv.join(','));
  if(Math.abs(v[0]-(uv[0]-k.cx)*v[2]/k.fx)>1e-7||Math.abs(v[1]-(k.cy-uv[1])*v[2]/k.fy)>1e-7)fail('projection');
  return {positionM:[...v],rgb:[...rgb],referencePixel:[...uv]};
 });
 const faces=new Set();let stride=null;
 const triangles=t.map(face=>{
  if(!Array.isArray(face)||face.length!==3||new Set(face).size!==3||!face.every(i=>Number.isInteger(i)&&i>=0&&i<n))fail('index');
  const key=[...face].sort((a,b)=>a-b).join(',');if(faces.has(key))fail('duplicate_face');faces.add(key);
  const uv=face.map(i=>p[i]),xs=uv.map(v=>v[0]),ys=uv.map(v=>v[1]),dx=Math.max(...xs)-Math.min(...xs),dy=Math.max(...ys)-Math.min(...ys);
  if(dx!==dy||dx<4||dx>32||(stride!==null&&stride!==dx)||uv.some(v=>(v[0]-1)%dx!==0||(v[1]-1)%dx!==0))fail('grid_face');
  stride=dx;
  const z=face.map(i=>a[i][2]),lo=Math.min(...z);if(Math.max(...z)-lo>Math.max(.02,.02*lo)+1e-8)fail('depth_jump');
  return [...face];
 });
 return {schema:'evercraft.spatial-perception.dense-browser-review.v1',evidenceKind:s.evidenceKind,vertices,triangles,vertexCount:n,triangleCount:m,sampleCount:s.sampleCount,claimedRgbArraySha256:[...s.rgbArraySha256],claimedDepthArraySha256:[...s.depthArraySha256],checkInlierRmseM:registration.checkInlierRmseM,sourceMediaVerified:false,poseVerified:false,metricAccuracyVerified:false,geometryReconstructed:false,textureVerified:false,collisionAuthority:false,persistenceAuthorized:false,reviewRequired:true};
}
export function exportDensePly(packet){
 const r=inspectDenseReview(packet);
 const lines=['ply','format ascii 1.0','comment Evercraft Worlds provisional review only','comment evidence '+r.evidenceKind,'comment source and metric accuracy unverified; no collision or persistence authority',...r.claimedRgbArraySha256.map(x=>'comment claimed_rgb_array_sha256 '+x),...r.claimedDepthArraySha256.map(x=>'comment claimed_depth_array_sha256 '+x),'element vertex '+r.vertexCount,'property double x','property double y','property double z','property uchar red','property uchar green','property uchar blue','element face '+r.triangleCount,'property list uchar int vertex_indices','end_header'];
 for(const v of r.vertices)lines.push([...v.positionM,...v.rgb].join(' '));
 for(const f of r.triangles)lines.push('3 '+f.join(' '));
 return lines.join('\n')+'\n';
}
