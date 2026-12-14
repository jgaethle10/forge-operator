import assert from 'node:assert/strict';
import test from 'node:test';
import { Buffer } from 'node:buffer';
import {
  importGltfToWorldForge,
  type WorldForgeGltfImportOptions
} from './world-forge-gltf.js';
import { worldForgeDigest } from './world-forge.js';
import { worldWorldForgeMatrix, transformWorldForgePoint } from './world-forge-transform.js';

function options(overrides:Partial<WorldForgeGltfImportOptions>={}):WorldForgeGltfImportOptions{
  return {
    sourceRef:'fixture:shared-scene.glb',
    rightsState:'unknown',
    license:'unknown',
    ...overrides
  };
}

function buildFixture(){
  const positions=Buffer.alloc(36);
  [
    0,0,0,
    1,0,0,
    0,1,0
  ].forEach((value,index)=>positions.writeFloatLE(value,index*4));
  const indices=Buffer.alloc(6);
  [0,1,2].forEach((value,index)=>indices.writeUInt16LE(value,index*2));
  const binary=Buffer.concat([positions,indices]);
  const document={
    asset:{version:'2.0',generator:'Evercraft World Forge fixture'},
    buffers:[{byteLength:binary.byteLength}],
    bufferViews:[
      {buffer:0,byteOffset:0,byteLength:36},
      {buffer:0,byteOffset:36,byteLength:6}
    ],
    accessors:[
      {bufferView:0,componentType:5126,count:3,type:'VEC3'},
      {bufferView:1,componentType:5123,count:3,type:'SCALAR'}
    ],
    materials:[{
      name:'Ceramic',
      pbrMetallicRoughness:{
        baseColorFactor:[.2,.4,.6,.8],
        metallicFactor:.25,
        roughnessFactor:.75
      },
      emissiveFactor:[.1,.2,.3],
      alphaMode:'BLEND',
      alphaCutoff:.3,
      doubleSided:true
    }],
    meshes:[{
      name:'Triangle',
      primitives:[{
        attributes:{POSITION:0},
        indices:1,
        material:0
      }]
    }],
    nodes:[
      {name:'Parent',translation:[1,2,3],children:[1]},
      {name:'Triangle Instance',rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2],mesh:0}
    ],
    scenes:[
      {name:'Scene A',nodes:[0]},
      {name:'Scene B',nodes:[0]}
    ],
    scene:0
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

test('imports multiple glTF scenes into native World Forge hierarchy with shared geometry identity',()=>{
  const source=buildFixture();
  const first=importGltfToWorldForge(source,options());
  const second=importGltfToWorldForge(source,options());

  assert.equal(first.validation.status,'accepted');
  assert.equal(first.receipt.sourceFormat,'glb');
  assert.equal(first.receipt.sceneCount,2);
  assert.equal(first.receipt.sceneNodeCount,4);
  assert.equal(first.receipt.meshInstanceCount,2);
  assert.equal(first.receipt.primitiveAssetCount,1);
  assert.equal(first.receipt.materialCount,1);
  assert.equal(first.receipt.rightsState,'unknown');
  assert.equal(first.receipt.license,'unknown');
  assert.equal(first.receipt.digest,second.receipt.digest);
  assert.equal(first.receipt.projectDigest,second.receipt.projectDigest);
  assert.equal(worldForgeDigest(first.project),first.receipt.projectDigest);

  const instances=first.project.nodes.filter(node=>node.name.startsWith('Triangle Instance /'));
  assert.equal(instances.length,2);
  assert.equal(instances[0].geometry?.kind,'asset');
  assert.equal(instances[1].geometry?.kind,'asset');
  if(instances[0].geometry?.kind!=='asset'||instances[1].geometry?.kind!=='asset') return;
  assert.equal(instances[0].geometry.assetId,instances[1].geometry.assetId);
  assert.ok(first.project.assets.some(asset=>asset.id===instances[0].geometry!.assetId));
  assert.ok(instances.every(node=>node.parentId));
  assert.ok(first.project.nodes.some(node=>node.name==='Scene A'));
  assert.ok(first.project.nodes.some(node=>node.name==='Scene B'));

  const importedNode=first.project.nodes.find(node=>node.name==='Triangle Instance');
  assert.ok(importedNode?.transform.rotationQuaternion);
  assert.ok(Math.abs(importedNode.transform.rotationQuaternion.z-Math.SQRT1_2)<1e-6);
  assert.ok(Math.abs(importedNode.transform.rotationQuaternion.w-Math.SQRT1_2)<1e-6);

  const material=first.project.materials[0];
  assert.deepEqual(material.baseColor,[.2,.4,.6,.8]);
  assert.equal(material.metallic,.25);
  assert.equal(material.roughness,.75);
  assert.equal(material.alphaMode,'BLEND');
  assert.equal(material.alphaCutoff,.3);
  assert.equal(material.doubleSided,true);
  assert.deepEqual(material.emissive,[.1,.2,.3]);
  assert.ok(first.receipt.unsupportedFeatures.includes('images_and_textures_not_decoded')===false);
});

test('World Forge transform runtime composes parent transforms and quaternion rotations',()=>{
  const source=buildFixture();
  const result=importGltfToWorldForge(source,options());
  const parent=result.project.nodes.find(node=>node.name==='Parent');
  const child=result.project.nodes.find(node=>node.name==='Triangle Instance');
  assert.ok(parent&&child);
  const world=worldWorldForgeMatrix(result.project.nodes,child.id);
  assert.ok(Math.abs(world[12]-1)<1e-6);
  assert.ok(Math.abs(world[13]-2)<1e-6);
  assert.ok(Math.abs(world[14]-3)<1e-6);
  const point=transformWorldForgePoint(result.project.nodes,child.id,{x:1,y:0,z:0});
  assert.ok(Math.abs(point.x-1)<1e-6);
  assert.ok(Math.abs(point.y-3)<1e-6);
  assert.ok(Math.abs(point.z-3)<1e-6);
});

test('refuses cyclic glTF node hierarchies and unverified external buffers',()=>{
  const source=buildFixture();
  const text=Buffer.from(source).toString('binary');
  assert.ok(text.length>0);
  const cycleDocument={
    asset:{version:'2.0'},
    buffers:[{byteLength:36,uri:'data:application/octet-stream;base64,'+Buffer.alloc(36).toString('base64')}],
    bufferViews:[{buffer:0,byteLength:36}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3'}],
    meshes:[{primitives:[{attributes:{POSITION:0}}]}],
    nodes:[{children:[1]},{children:[0],mesh:0}],
    scenes:[{nodes:[0]}]
  };
  assert.throws(
    ()=>importGltfToWorldForge(JSON.stringify(cycleDocument),options()),
    /world_forge_gltf_node_cycle/
  );
  const external={
    asset:{version:'2.0'},
    buffers:[{byteLength:36,uri:'https://example.invalid/mesh.bin'}],
    meshes:[]
  };
  assert.throws(
    ()=>importGltfToWorldForge(JSON.stringify(external),options()),
    /gltf_external_buffer_uri_forbidden/
  );
});
