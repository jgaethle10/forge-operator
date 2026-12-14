import test from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import {
  importGltfGeometry,
  verifyGltfGeometryImportReceipt,
  type GltfGeometryImportOptions
} from './gltf-geometry.js';

function options(overrides:Partial<GltfGeometryImportOptions>={}):GltfGeometryImportOptions{
  return {
    sourceRef:'fixture:owned-triangle.glb',
    rightsState:'unknown' as const,
    license:'unknown',
    ...overrides
  };
}

function triangleBinary(){
  const positions=Buffer.alloc(36);
  [
    -1,-1,0,
    1,-1,0,
    0,1,0
  ].forEach((value,index)=>positions.writeFloatLE(value,index*4));

  const normals=Buffer.alloc(36);
  [
    0,0,1,
    0,0,1,
    0,0,1
  ].forEach((value,index)=>normals.writeFloatLE(value,index*4));

  const uvs=Buffer.alloc(24);
  [
    0,0,
    1,0,
    .5,1
  ].forEach((value,index)=>uvs.writeFloatLE(value,index*4));

  const indices=Buffer.alloc(6);
  [0,1,2].forEach((value,index)=>indices.writeUInt16LE(value,index*2));
  return Buffer.concat([positions,normals,uvs,indices]);
}

function triangleDocument(byteLength:number){
  return {
    asset:{version:'2.0',generator:'Evercraft test fixture'},
    buffers:[{byteLength}],
    bufferViews:[
      {buffer:0,byteOffset:0,byteLength:36},
      {buffer:0,byteOffset:36,byteLength:36},
      {buffer:0,byteOffset:72,byteLength:24},
      {buffer:0,byteOffset:96,byteLength:6}
    ],
    accessors:[
      {bufferView:0,componentType:5126,count:3,type:'VEC3'},
      {bufferView:1,componentType:5126,count:3,type:'VEC3'},
      {bufferView:2,componentType:5126,count:3,type:'VEC2'},
      {bufferView:3,componentType:5123,count:3,type:'SCALAR'}
    ],
    materials:[{name:'fixture-material'}],
    meshes:[{
      name:'fixture-mesh',
      primitives:[{
        attributes:{POSITION:0,NORMAL:1,TEXCOORD_0:2},
        indices:3,
        material:0
      }]
    }],
    nodes:[{name:'fixture-instance',mesh:0}],
    scenes:[{nodes:[0]}],
    scene:0
  };
}

function buildGlb(document:Record<string,unknown>,binary:Buffer){
  const json=Buffer.from(JSON.stringify(document),'utf8');
  const jsonPadding=(4-json.byteLength%4)%4;
  const binPadding=(4-binary.byteLength%4)%4;
  const jsonChunk=Buffer.concat([json,Buffer.alloc(jsonPadding,0x20)]);
  const binChunk=Buffer.concat([binary,Buffer.alloc(binPadding)]);
  const totalLength=12+8+jsonChunk.byteLength+8+binChunk.byteLength;
  const output=Buffer.alloc(totalLength);
  output.writeUInt32LE(0x46546c67,0);
  output.writeUInt32LE(2,4);
  output.writeUInt32LE(totalLength,8);
  output.writeUInt32LE(jsonChunk.byteLength,12);
  output.writeUInt32LE(0x4e4f534a,16);
  jsonChunk.copy(output,20);
  const binHeader=20+jsonChunk.byteLength;
  output.writeUInt32LE(binChunk.byteLength,binHeader);
  output.writeUInt32LE(0x004e4942,binHeader+4);
  binChunk.copy(output,binHeader+8);
  return output;
}

function minimalGlb(overrides:Record<string,unknown>={}){
  const binary=triangleBinary();
  const document={
    ...triangleDocument(binary.byteLength),
    ...overrides
  };
  return buildGlb(document,binary);
}

test('imports GLB triangle geometry with deterministic digest and honest provenance',()=>{
  const source=minimalGlb();
  const first=importGltfGeometry(source,options());
  const second=importGltfGeometry(source,options());

  assert.equal(first.receipt.sourceFormat,'glb');
  assert.equal(first.receipt.rightsState,'unknown');
  assert.equal(first.receipt.license,'unknown');
  assert.equal(first.receipt.primitiveCount,1);
  assert.equal(first.receipt.totalVertexCount,3);
  assert.equal(first.geometries.length,1);
  assert.deepEqual(first.geometries[0].positions,[
    -1,-1,0,
    1,-1,0,
    0,1,0
  ]);
  assert.deepEqual(first.geometries[0].indices,[0,1,2]);
  assert.equal(first.receipt.geometries[0].meshName,'fixture-mesh');
  assert.equal(first.receipt.geometries[0].materialIndex,0);
  assert.deepEqual(first.receipt.geometries[0].nodeIndices,[0]);
  assert.equal(first.receipt.geometries[0].normalSource,'authored');
  assert.equal(first.receipt.geometries[0].tangentSource,'generated');
  assert.equal(first.receipt.geometries[0].triangleCount,1);
  assert.equal(first.receipt.digest,second.receipt.digest);
  assert.equal(first.receipt.sourceDigest,second.receipt.sourceDigest);
  assert.equal(verifyGltfGeometryImportReceipt(first.receipt),true);
  assert.ok(first.receipt.unsupportedFeatures.includes('scene_node_transforms_not_instantiated'));
  assert.ok(first.receipt.unsupportedFeatures.includes('material_definitions_not_imported'));
});

test('imports embedded glTF JSON, generates missing normals and does not invent UVs',()=>{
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
    asset:{version:'2.0'},
    buffers:[{
      byteLength:binary.byteLength,
      uri:`data:application/octet-stream;base64,${binary.toString('base64')}`
    }],
    bufferViews:[
      {buffer:0,byteOffset:0,byteLength:36},
      {buffer:0,byteOffset:36,byteLength:6}
    ],
    accessors:[
      {bufferView:0,componentType:5126,count:3,type:'VEC3'},
      {bufferView:1,componentType:5123,count:3,type:'SCALAR'}
    ],
    meshes:[{
      primitives:[{
        attributes:{POSITION:0},
        indices:1
      }]
    }]
  };

  const result=importGltfGeometry(JSON.stringify(document),options({
    sourceRef:'fixture:embedded-triangle.gltf'
  }));
  const geometry=result.geometries[0];

  assert.equal(result.receipt.sourceFormat,'gltf-json');
  assert.deepEqual(geometry.normals,[0,0,1,0,0,1,0,0,1]);
  assert.equal(geometry.uvs,undefined);
  assert.equal(geometry.tangents,undefined);
  assert.equal(result.receipt.geometries[0].normalSource,'generated');
  assert.equal(result.receipt.geometries[0].tangentSource,'absent');
});

test('refuses external buffer URIs without attempting network access',()=>{
  const document={
    asset:{version:'2.0'},
    buffers:[{byteLength:36,uri:'https://example.invalid/mesh.bin'}],
    meshes:[]
  };
  assert.throws(
    ()=>importGltfGeometry(JSON.stringify(document),options()),
    /gltf_external_buffer_uri_forbidden/
  );
});

test('fails closed on required extensions and non-triangle primitives',()=>{
  assert.throws(
    ()=>importGltfGeometry(
      minimalGlb({extensionsRequired:['KHR_draco_mesh_compression']}),
      options()
    ),
    /gltf_required_extensions_unsupported/
  );

  const document=triangleDocument(102);
  const meshes=document.meshes as Array<{primitives:Array<Record<string,unknown>>}>;
  meshes[0].primitives[0].mode=1;
  assert.throws(
    ()=>importGltfGeometry(buildGlb(document,triangleBinary()),options()),
    /gltf_primitive_mode_unsupported/
  );
});

test('rejects accessor bounds that exceed their declared buffer view',()=>{
  const document=triangleDocument(102);
  document.bufferViews[0].byteLength=8;
  assert.throws(
    ()=>importGltfGeometry(buildGlb(document,triangleBinary()),options()),
    /gltf_accessor_out_of_bounds/
  );
});

test('enforces total vertex budgets before admitting geometry',()=>{
  assert.throws(
    ()=>importGltfGeometry(
      minimalGlb(),
      options({maxTotalVertices:2})
    ),
    /gltf_accessor_count_exceeds_limit/
  );
});

test('rejects a forged receipt digest',()=>{
  const result=importGltfGeometry(minimalGlb(),options());
  const altered={
    ...result.receipt,
    rightsState:'owned' as const
  };
  assert.equal(verifyGltfGeometryImportReceipt(altered),false);
});
