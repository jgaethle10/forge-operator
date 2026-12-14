import assert from 'node:assert/strict';
import test from 'node:test';
import { Buffer } from 'node:buffer';
import { deflateSync } from 'node:zlib';
import {
  importGltfToWorldForge,
  type WorldForgeGltfImportOptions
} from './world-forge-gltf.js';
import { worldForgeDigest } from './world-forge.js';
import { renderWorldForgeNativePreview } from './world-forge-native-preview.js';
import { renderWorldForgeNativeSolidPreview } from './world-forge-native-solid-preview.js';
import { compileWorldForgeWebGpuRenderPlan } from './world-forge-webgpu.js';
import { worldWorldForgeMatrix, transformWorldForgePoint } from './world-forge-transform.js';

function options(overrides:Partial<WorldForgeGltfImportOptions>={}):WorldForgeGltfImportOptions{
  return {
    sourceRef:'fixture:shared-scene.glb',
    rightsState:'unknown',
    license:'unknown',
    ...overrides
  };
}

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
  const scanline=Buffer.from([0,255,0,0,255]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR',header),
    pngChunk('IDAT',deflateSync(scanline)),
    pngChunk('IEND',Buffer.alloc(0))
  ]);
}

function buildFixture(withTexture=false,imageInBufferView=false,corruptPng=false,matrixNode=false,withoutSampler=false){
  const positions=Buffer.alloc(36);
  [
    0,0,0,
    1,0,0,
    0,1,0
  ].forEach((value,index)=>positions.writeFloatLE(value,index*4));
  const indices=Buffer.alloc(6);
  [0,1,2].forEach((value,index)=>indices.writeUInt16LE(value,index*2));
  const uvs=Buffer.alloc(24);
  [0,0,1,0,0,1].forEach((value,index)=>uvs.writeFloatLE(value,index*4));
  const png=withTexture?buildPng():Buffer.alloc(0);
  if(corruptPng&&png.length) png[png.length-1]^=0xff;
  const binary=Buffer.concat([positions,indices,Buffer.alloc(2),uvs,...(withTexture&&imageInBufferView?[png]:[])]);
  const material:any={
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
  };
  if(withTexture){
    material.pbrMetallicRoughness.baseColorTexture={index:0};
    material.pbrMetallicRoughness.metallicRoughnessTexture={index:0};
    material.normalTexture={index:0};
  }
  const document:any={
    asset:{version:'2.0',generator:'Evercraft World Forge fixture'},
    buffers:[{byteLength:binary.byteLength}],
    bufferViews:[
      {buffer:0,byteOffset:0,byteLength:36},
      {buffer:0,byteOffset:36,byteLength:6},
      {buffer:0,byteOffset:44,byteLength:24},
      ...(withTexture&&imageInBufferView?[{buffer:0,byteOffset:68,byteLength:png.byteLength}]:[])
    ],
    accessors:[
      {bufferView:0,componentType:5126,count:3,type:'VEC3'},
      {bufferView:1,componentType:5123,count:3,type:'SCALAR'},
      {bufferView:2,componentType:5126,count:3,type:'VEC2'}
    ],
    materials:[material],
    meshes:[{
      name:'Triangle',
      primitives:[{
        attributes:{POSITION:0,TEXCOORD_0:2},
        indices:1,
        material:0
      }]
    }],
    nodes:[
      {name:'Parent',translation:[1,2,3],children:[1]},
      matrixNode
        ? {name:'Triangle Instance',matrix:[0,1,0,0,-1,0,0,0,0,0,1,0,1,2,3,1],mesh:0}
        : {name:'Triangle Instance',rotation:[0,0,Math.SQRT1_2,Math.SQRT1_2],mesh:0}
    ],
    scenes:[
      {name:'Scene A',nodes:[0]},
      {name:'Scene B',nodes:[0]}
    ],
    scene:0
  };
  if(withTexture){
    document.images=[imageInBufferView
      ? {bufferView:3,mimeType:'image/png'}
      : {uri:`data:image/png;base64,${png.toString('base64')}`}];
    document.samplers=[{magFilter:9728,minFilter:9984,wrapS:33071,wrapT:33648}];
    document.textures=withoutSampler?[{source:0}]:[{source:0,sampler:0}];
  }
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
  const sharedGeometryAssetId=instances[0].geometry.assetId;
  assert.equal(sharedGeometryAssetId,instances[1].geometry.assetId);
  assert.ok(first.project.assets.some(asset=>asset.id===sharedGeometryAssetId));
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

test('decodes embedded PNG data URIs and bufferView textures into rights-bound color-space assets',()=>{
  const result=importGltfToWorldForge(buildFixture(true),options());
  assert.equal(result.validation.status,'accepted');
  const textures=result.project.assets.filter(asset=>asset.kind==='texture');
  assert.equal(textures.length,2);
  const srgb=textures.find(asset=>asset.metadata?.colorSpace==='srgb');
  const linear=textures.find(asset=>asset.metadata?.colorSpace==='linear');
  assert.ok(srgb&&linear);
  assert.equal(srgb.metadata?.width,1);
  assert.equal(srgb.metadata?.height,1);
  assert.equal(srgb.metadata?.format,'rgba8unorm');
  assert.deepEqual(srgb.metadata?.sampler,{
    magFilter:'nearest',
    minFilter:'nearest',
    mipmapFilter:'nearest',
    wrapS:'clamp-to-edge',
    wrapT:'mirrored-repeat'
  });
  assert.equal(srgb.rightsState,'unknown');
  assert.equal(linear.rightsState,'unknown');
  assert.deepEqual(
    Buffer.from(String(srgb.metadata?.rgba8Base64),'base64'),
    Buffer.from([255,0,0,255])
  );
  assert.deepEqual(
    result.project.materials[0].textureBindings?.map(binding=>({slot:binding.slot,channel:binding.channel})).sort((a,b)=>a.slot.localeCompare(b.slot)),
    [
      {slot:'base_color',channel:'rgba'},
      {slot:'metallic',channel:'b'},
      {slot:'normal',channel:'rgb'},
      {slot:'roughness',channel:'g'}
    ]
  );
  assert.equal(result.receipt.unsupportedFeatures.some(item=>item.includes('image_mime_type_unsupported')),false);

  const defaultSamplerResult=importGltfToWorldForge(buildFixture(true,false,false,false,true),options({
    sourceRef:'fixture:default-texture-sampler.glb'
  }));
  const defaultSampler=defaultSamplerResult.project.assets.find(asset=>asset.kind==='texture'&&asset.metadata?.colorSpace==='srgb');
  assert.deepEqual(defaultSampler?.metadata?.sampler,{
    magFilter:'linear',
    minFilter:'linear',
    mipmapFilter:'none',
    wrapS:'repeat',
    wrapT:'repeat'
  });

  const bufferViewResult=importGltfToWorldForge(buildFixture(true,true),options({
    sourceRef:'fixture:buffer-view-texture.glb'
  }));
  assert.equal(bufferViewResult.validation.status,'accepted');
  assert.equal(bufferViewResult.project.assets.filter(asset=>asset.kind==='texture').length,2);
  assert.deepEqual(
    Buffer.from(String(bufferViewResult.project.assets.find(asset=>asset.kind==='texture'&&asset.metadata?.colorSpace==='srgb')?.metadata?.rgba8Base64),'base64'),
    Buffer.from([255,0,0,255])
  );
});

test('rejects out-of-range glTF base color factors',()=>{
  const source=buildFixture();
  const parsed=Buffer.from(source);
  const jsonLength=parsed.readUInt32LE(12);
  const json=parsed.toString('utf8',20,20+jsonLength).trim();
  const document=JSON.parse(json);
  document.materials[0].pbrMetallicRoughness.baseColorFactor=[1.2,.4,.6,1];
  const encoded=Buffer.from(JSON.stringify(document));
  const padded=Buffer.concat([encoded,Buffer.alloc((4-encoded.length%4)%4,0x20)]);
  const binOffset=20+jsonLength;
  const binLength=parsed.readUInt32LE(binOffset);
  const bin=parsed.subarray(binOffset+8,binOffset+8+binLength);
  const total=12+8+padded.length+8+bin.length;
  const glb=Buffer.alloc(total);
  glb.writeUInt32LE(0x46546c67,0);glb.writeUInt32LE(2,4);glb.writeUInt32LE(total,8);
  glb.writeUInt32LE(padded.length,12);glb.writeUInt32LE(0x4e4f534a,16);padded.copy(glb,20);
  const next=20+padded.length;glb.writeUInt32LE(bin.length,next);glb.writeUInt32LE(0x004e4942,next+4);bin.copy(glb,next+8);
  assert.throws(()=>importGltfToWorldForge(glb,options()),/base_color_out_of_range/);
});

test('rejects embedded PNG data with invalid chunk integrity',()=>{
  assert.throws(
    ()=>importGltfToWorldForge(buildFixture(true,false,true),options()),
    /world_forge_gltf_png_crc_invalid/
  );
});

test('decomposes glTF affine node matrices into quaternion transforms',()=>{
  const result=importGltfToWorldForge(buildFixture(false,false,false,true),options({
    sourceRef:'fixture:matrix-node.glb'
  }));
  const node=result.project.nodes.find(item=>item.name==='Triangle Instance');
  assert.ok(node);
  assert.deepEqual(node.transform.position,{x:1,y:2,z:3});
  assert.ok(node.transform.rotationQuaternion);
  assert.ok(Math.abs(node.transform.rotationQuaternion.z-Math.SQRT1_2)<1e-6);
  assert.ok(Math.abs(node.transform.rotationQuaternion.w-Math.SQRT1_2)<1e-6);
});

test('native World Forge previews render imported shared geometry and PNG texture assets',()=>{
  const result=importGltfToWorldForge(buildFixture(true),options());
  const camera=result.project.nodes.find(node=>node.id==='camera-main');
  assert.ok(camera);
  camera.transform.position={x:0,y:-6,z:10};

  const wireframe=renderWorldForgeNativePreview({
    project:result.project,
    renderIntentId:'preview'
  });
  const solid=renderWorldForgeNativeSolidPreview({
    project:result.project,
    renderIntentId:'preview'
  });

  assert.ok(wireframe.receipt.lineCount>=6);
  assert.ok(solid.receipt.polygonCount>=2);
  assert.equal(wireframe.receipt.productionGrade,false);
  assert.equal(solid.receipt.productionGrade,false);
  assert.equal(wireframe.receipt.boundaries.productionRenderAuthorityGranted,false);
  assert.equal(solid.receipt.boundaries.publicationAuthorityGranted,false);
});


test('compiles imported glTF hierarchy, PBR material and embedded textures into a canonical WebGPU render plan',()=>{
  const imported=importGltfToWorldForge(
    buildFixture(true,false,false,false,true),
    options({sourceRef:'fixture:world-forge-webgpu.glb'})
  );
  const compiled=compileWorldForgeWebGpuRenderPlan({
    project:imported.project,
    viewport:{width:1280,height:720}
  });

  assert.equal(compiled.schema,'evercraft.fallen.world-forge-webgpu-compile.v1');
  assert.equal(compiled.renderPlan.schema,'evercraft.world-engine.webgpu-plan.v1');
  assert.equal(compiled.renderPlan.draws.length,2);
  assert.equal(compiled.receipt.meshInstanceCount,2);
  assert.equal(compiled.receipt.geometryCount,1);
  assert.equal(compiled.receipt.materialCount,1);
  assert.equal(compiled.receipt.textureCount,3);
  assert.equal(compiled.renderPlan.draws[0].materialId,'gltf-material-0');
  assert.deepEqual(compiled.renderPlan.draws[0].textureFlags,[1,1,0,1]);
  const ormTexture=compiled.textures.find(texture=>texture.id===compiled.renderPlan.draws[0].textureRefs.orm);
  assert.ok(ormTexture);
  assert.deepEqual(ormTexture.data,[255,255,0,255]);
  assert.equal(compiled.renderPlan.draws[0].alphaMode,'blend');
  assert.equal(compiled.renderPlan.draws[0].doubleSided,true);
  assert.ok(Math.abs(compiled.renderPlan.draws[0].modelMatrix[12]-1)<1e-5);
  assert.ok(Math.abs(compiled.renderPlan.draws[0].modelMatrix[13]-2)<1e-5);
  assert.ok(Math.abs(compiled.renderPlan.draws[0].modelMatrix[14]-3)<1e-5);
  assert.equal(compiled.renderPlan.draws[0].vertexCount,3);
  assert.equal(compiled.renderPlan.draws[0].indexCount,3);
  assert.equal(compiled.receipt.boundaries.productionRenderAuthorityGranted,false);
  assert.equal(compiled.receipt.boundaries.publicationAuthorityGranted,false);
  assert.ok(compiled.receipt.warnings.some(item=>item.startsWith('mesh_rights_unknown:')));
  assert.ok(compiled.receipt.warnings.some(item=>item.startsWith('texture_rights_unknown:')));
});

test('fails closed when an imported World Forge mesh references restricted source geometry',()=>{
  const imported=importGltfToWorldForge(buildFixture(),options({
    sourceRef:'fixture:restricted-world-forge-webgpu.glb',
    rightsState:'restricted'
  }));
  assert.throws(
    ()=>compileWorldForgeWebGpuRenderPlan({
      project:imported.project,
      viewport:{width:640,height:480}
    }),
    /restricted_asset_blocked/
  );
});


test('rejects glTF mipmap sampler modes not represented by the canonical WebGPU sampler contract',()=>{
  const imported=importGltfToWorldForge(buildFixture(true),options({
    sourceRef:'fixture:unsupported-mipmap-sampler.glb'
  }));
  assert.throws(
    ()=>compileWorldForgeWebGpuRenderPlan({
      project:imported.project,
      viewport:{width:640,height:480}
    }),
    /mipmap_filter_unsupported/
  );
});
