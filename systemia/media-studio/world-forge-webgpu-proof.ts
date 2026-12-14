import fs from 'node:fs';
import { Buffer } from 'node:buffer';
import { deflateSync } from 'node:zlib';
import { importGltfToWorldForge } from './world-forge-gltf.js';
import { compileWorldForgeWebGpuRenderPlan } from './world-forge-webgpu.js';
import { verifyWebGpuRenderPlan } from '../world-engine/webgpu.js';

function pngChunk(type:string,data:Buffer){
  const name=Buffer.from(type,'ascii');
  const payload=Buffer.concat([name,data]);
  let crc=0xffffffff;
  for(const byte of payload){
    crc^=byte;
    for(let bit=0;bit<8;bit++) crc=(crc&1)?(0xedb88320^(crc>>>1)):(crc>>>1);
  }
  crc=(crc^0xffffffff)>>>0;
  const chunk=Buffer.alloc(12+data.byteLength);
  chunk.writeUInt32BE(data.byteLength,0);
  name.copy(chunk,4);
  data.copy(chunk,8);
  chunk.writeUInt32BE(crc,8+data.byteLength);
  return chunk;
}

function buildPng(){
  const signature=Buffer.from([137,80,78,71,13,10,26,10]);
  const header=Buffer.alloc(13);
  header.writeUInt32BE(1,0);
  header.writeUInt32BE(1,4);
  header[8]=8;
  header[9]=6;
  const scanline=Buffer.from([0,0,255,0,255]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR',header),
    pngChunk('IDAT',deflateSync(scanline)),
    pngChunk('IEND',Buffer.alloc(0)),
  ]);
}

function buildGlb(){
  const positions=Buffer.alloc(36);
  [0,0,0,1,0,0,0,1,0].forEach((value,index)=>positions.writeFloatLE(value,index*4));
  const indices=Buffer.alloc(6);
  [0,1,2].forEach((value,index)=>indices.writeUInt16LE(value,index*2));
  const uvs=Buffer.alloc(24);
  [0,0,1,0,0,1].forEach((value,index)=>uvs.writeFloatLE(value,index*4));
  const binary=Buffer.concat([positions,indices,Buffer.alloc(2),uvs]);
  const png=buildPng();
  const document={
    asset:{version:'2.0',generator:'Evercraft World Forge WebGPU pixel proof'},
    buffers:[{byteLength:binary.byteLength}],
    bufferViews:[
      {buffer:0,byteOffset:0,byteLength:36},
      {buffer:0,byteOffset:36,byteLength:6},
      {buffer:0,byteOffset:44,byteLength:24},
    ],
    accessors:[
      {bufferView:0,componentType:5126,count:3,type:'VEC3'},
      {bufferView:1,componentType:5123,count:3,type:'SCALAR'},
      {bufferView:2,componentType:5126,count:3,type:'VEC2'},
    ],
    materials:[{
      name:'Proof Green PBR',
      pbrMetallicRoughness:{
        baseColorFactor:[1,1,1,1],
        baseColorTexture:{index:0},
        metallicFactor:0,
        roughnessFactor:.8,
      },
      alphaMode:'OPAQUE',
      doubleSided:true,
    }],
    images:[{uri:`data:image/png;base64,${png.toString('base64')}`}],
    textures:[{source:0}],
    meshes:[{
      name:'Imported Proof Triangle',
      primitives:[{
        attributes:{POSITION:0,TEXCOORD_0:2},
        indices:1,
        material:0,
      }],
    }],
    nodes:[
      {name:'Imported Root',translation:[1,2,3],children:[1]},
      {name:'Imported Triangle',rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2],mesh:0},
    ],
    scenes:[{name:'Proof Scene',nodes:[0]}],
    scene:0,
  };
  const json=Buffer.from(JSON.stringify(document),'utf8');
  const jsonChunk=Buffer.concat([json,Buffer.alloc((4-json.byteLength%4)%4,0x20)]);
  const binChunk=Buffer.concat([binary,Buffer.alloc((4-binary.byteLength%4)%4)]);
  const total=12+8+jsonChunk.byteLength+8+binChunk.byteLength;
  const glb=Buffer.alloc(total);
  glb.writeUInt32LE(0x46546c67,0);
  glb.writeUInt32LE(2,4);
  glb.writeUInt32LE(total,8);
  glb.writeUInt32LE(jsonChunk.byteLength,12);
  glb.writeUInt32LE(0x4e4f534a,16);
  jsonChunk.copy(glb,20);
  const binHeader=20+jsonChunk.byteLength;
  glb.writeUInt32LE(binChunk.byteLength,binHeader);
  glb.writeUInt32LE(0x004e4942,binHeader+4);
  binChunk.copy(glb,binHeader+8);
  return glb;
}

const output=process.argv[2];
if(!output) throw new Error('world_forge_webgpu_proof_output_path_required');

const imported=importGltfToWorldForge(buildGlb(),{
  sourceRef:'fixture:owned-world-forge-webgpu-pixel-proof.glb',
  rightsState:'owned',
  license:'Evercraft-owned synthetic CI fixture',
  title:'World Forge WebGPU Imported Scene Proof',
});
const project=imported.project;
const camera=project.nodes.find(node=>node.id===project.activeCameraNodeId);
if(!camera) throw new Error('world_forge_webgpu_proof_camera_missing');
camera.transform={
  position:{x:2/3,y:-6,z:9},
  rotationDeg:{x:53.1301023542,y:0,z:0},
  scale:{x:1,y:1,z:1},
};
project.nodes.push({
  id:'proof-sun',
  name:'Proof Sun',
  kind:'light',
  transform:{
    position:{x:0,y:0,z:9},
    rotationDeg:{x:0,y:0,z:0},
    scale:{x:1,y:1,z:1},
  },
  light:{type:'sun',intensity:3,color:[1,1,1]},
  sourceRefs:['fixture:world-forge-webgpu-pixel-proof'],
  tags:['ci-proof-light'],
});
const compiled=compileWorldForgeWebGpuRenderPlan({
  project,
  viewport:{width:128,height:128},
});
if(!verifyWebGpuRenderPlan(compiled.renderPlan)){
  throw new Error('world_forge_webgpu_proof_render_plan_digest_invalid');
}
if(compiled.renderPlan.draws.length!==1||compiled.renderPlan.textures.length!==1){
  throw new Error('world_forge_webgpu_proof_fixture_shape_invalid');
}
const bundle={
  schema:'evercraft.fallen.world-forge-webgpu-proof-bundle.v1',
  renderPlan:compiled.renderPlan,
  geometries:compiled.geometries,
  textures:compiled.textures,
  compileReceipt:compiled.receipt,
  importReceipt:imported.receipt,
};
fs.writeFileSync(output,JSON.stringify(bundle));
process.stdout.write(JSON.stringify({
  status:'ready',
  output,
  projectDigest:compiled.receipt.projectDigest,
  renderPlanDigest:compiled.renderPlan.digest,
  geometryCount:compiled.geometries.length,
  textureCount:compiled.textures.length,
  drawCount:compiled.renderPlan.draws.length,
  sourceRights:imported.receipt.rightsState,
})+'\n');
