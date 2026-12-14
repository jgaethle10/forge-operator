import type {
  Vec3,
  WorldForgeNode,
  WorldForgeTransform
} from './world-forge.js';

export type WorldForgeMat4=Float32Array;

export function mat4Multiply(a:WorldForgeMat4,b:WorldForgeMat4):WorldForgeMat4{
  const out=new Float32Array(16);
  for(let column=0;column<4;column+=1){
    for(let row=0;row<4;row+=1){
      out[column*4+row]=
        a[row]*b[column*4]+
        a[4+row]*b[column*4+1]+
        a[8+row]*b[column*4+2]+
        a[12+row]*b[column*4+3];
    }
  }
  return out;
}

function translation(value:Vec3):WorldForgeMat4{
  return new Float32Array([
    1,0,0,0,
    0,1,0,0,
    0,0,1,0,
    value.x,value.y,value.z,1
  ]);
}

function scale(value:Vec3):WorldForgeMat4{
  return new Float32Array([
    value.x,0,0,0,
    0,value.y,0,0,
    0,0,value.z,0,
    0,0,0,1
  ]);
}

function rotationEuler(value:Vec3):WorldForgeMat4{
  const x=value.x*Math.PI/180;
  const y=value.y*Math.PI/180;
  const z=value.z*Math.PI/180;
  const cx=Math.cos(x),sx=Math.sin(x);
  const cy=Math.cos(y),sy=Math.sin(y);
  const cz=Math.cos(z),sz=Math.sin(z);
  const rx=new Float32Array([
    1,0,0,0,
    0,cx,sx,0,
    0,-sx,cx,0,
    0,0,0,1
  ]);
  const ry=new Float32Array([
    cy,0,-sy,0,
    0,1,0,0,
    sy,0,cy,0,
    0,0,0,1
  ]);
  const rz=new Float32Array([
    cz,sz,0,0,
    -sz,cz,0,0,
    0,0,1,0,
    0,0,0,1
  ]);
  return mat4Multiply(mat4Multiply(rz,ry),rx);
}

function rotationQuaternion(value:{x:number;y:number;z:number;w:number}):WorldForgeMat4{
  const length=Math.hypot(value.x,value.y,value.z,value.w);
  if(!Number.isFinite(length)||length<=1e-12){
    throw new Error('world_forge_quaternion_invalid');
  }
  const x=value.x/length,y=value.y/length,z=value.z/length,w=value.w/length;
  const xx=x*x,yy=y*y,zz=z*z;
  const xy=x*y,xz=x*z,yz=y*z;
  const wx=w*x,wy=w*y,wz=w*z;
  return new Float32Array([
    1-2*(yy+zz),2*(xy+wz),2*(xz-wy),0,
    2*(xy-wz),1-2*(xx+zz),2*(yz+wx),0,
    2*(xz+wy),2*(yz-wx),1-2*(xx+yy),0,
    0,0,0,1
  ]);
}

export function localWorldForgeMatrix(transform:WorldForgeTransform):WorldForgeMat4{
  const rotation=transform.rotationQuaternion
    ? rotationQuaternion(transform.rotationQuaternion)
    : rotationEuler(transform.rotationDeg);
  return mat4Multiply(
    mat4Multiply(translation(transform.position),rotation),
    scale(transform.scale)
  );
}

export function worldWorldForgeMatrix(
  nodes:WorldForgeNode[],
  nodeId:string
):WorldForgeMat4{
  const byId=new Map(nodes.map(node=>[node.id,node]));
  const chain:WorldForgeNode[]=[];
  const seen=new Set<string>();
  let current=byId.get(nodeId);
  if(!current) throw new Error(`world_forge_node_missing:${nodeId}`);
  while(current){
    if(seen.has(current.id)) throw new Error(`world_forge_hierarchy_cycle:${current.id}`);
    seen.add(current.id);
    chain.push(current);
    current=current.parentId?byId.get(current.parentId):undefined;
    if(chain.length>nodes.length) throw new Error('world_forge_hierarchy_depth_invalid');
  }
  let result=new Float32Array([
    1,0,0,0,
    0,1,0,0,
    0,0,1,0,
    0,0,0,1
  ]);
  for(let index=chain.length-1;index>=0;index-=1){
    result=mat4Multiply(result,localWorldForgeMatrix(chain[index].transform));
  }
  return result;
}

export function transformPointByWorldForgeMatrix(
  matrix:WorldForgeMat4,
  point:Vec3
):Vec3{
  const x=matrix[0]*point.x+matrix[4]*point.y+matrix[8]*point.z+matrix[12];
  const y=matrix[1]*point.x+matrix[5]*point.y+matrix[9]*point.z+matrix[13];
  const z=matrix[2]*point.x+matrix[6]*point.y+matrix[10]*point.z+matrix[14];
  const w=matrix[3]*point.x+matrix[7]*point.y+matrix[11]*point.z+matrix[15];
  if(!Number.isFinite(w)||Math.abs(w)<=1e-12) throw new Error('world_forge_point_transform_invalid');
  return {x:x/w,y:y/w,z:z/w};
}

export function transformWorldForgePoint(
  nodes:WorldForgeNode[],
  nodeId:string,
  point:Vec3
):Vec3{
  return transformPointByWorldForgeMatrix(worldWorldForgeMatrix(nodes,nodeId),point);
}

export function worldForgeWorldPosition(nodes:WorldForgeNode[],nodeId:string):Vec3{
  const matrix=worldWorldForgeMatrix(nodes,nodeId);
  return {x:matrix[12],y:matrix[13],z:matrix[14]};
}

export function quaternionToEulerDegrees(q:{x:number;y:number;z:number;w:number}):Vec3{
  const length=Math.hypot(q.x,q.y,q.z,q.w);
  if(!Number.isFinite(length)||length<=1e-12) return {x:0,y:0,z:0};
  const x=q.x/length,y=q.y/length,z=q.z/length,w=q.w/length;
  const sinr=2*(w*x+y*z);
  const cosr=1-2*(x*x+y*y);
  const roll=Math.atan2(sinr,cosr);
  const sinp=2*(w*y-z*x);
  const pitch=Math.abs(sinp)>=1?Math.sign(sinp)*Math.PI/2:Math.asin(sinp);
  const siny=2*(w*z+x*y);
  const cosy=1-2*(y*y+z*z);
  const yaw=Math.atan2(siny,cosy);
  return {
    x:roll*180/Math.PI,
    y:pitch*180/Math.PI,
    z:yaw*180/Math.PI
  };
}
