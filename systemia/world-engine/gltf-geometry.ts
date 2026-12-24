import crypto from 'node:crypto';
import {
  generateDeterministicTangents
} from './fallen-geometry.js';
import {
  geometryAssetDigest,
  validateGeometryAsset,
  type GeometryAsset
} from './webgpu.js';

export type GltfRightsState=
  | 'owned'
  | 'licensed'
  | 'public_domain'
  | 'restricted'
  | 'unknown';

export interface GltfGeometryImportOptions {
  sourceRef:string;
  rightsState:GltfRightsState;
  license:string;
  attribution?:string;
  maxSourceBytes?:number;
  maxBufferBytes?:number;
  maxPrimitives?:number;
  maxTotalVertices?:number;
}

export interface GltfGeometryRecord {
  geometryId:string;
  geometryDigest:string;
  meshIndex:number;
  meshName:string|null;
  primitiveIndex:number;
  materialIndex:number|null;
  nodeIndices:number[];
  vertexCount:number;
  triangleCount:number;
  uv0Present:boolean;
  normalSource:'authored'|'generated';
  tangentSource:'authored'|'generated'|'absent';
  unsupportedAttributes:string[];
}

export interface GltfGeometryImportReceipt {
  schema:'evercraft.world-engine.gltf-geometry-import.v1';
  sourceFormat:'gltf-json'|'glb';
  sourceRef:string;
  sourceDigest:string;
  rightsState:GltfRightsState;
  license:string;
  attribution:string|null;
  bufferCount:number;
  primitiveCount:number;
  totalVertexCount:number;
  geometries:GltfGeometryRecord[];
  unsupportedFeatures:string[];
  digest:string;
}

export interface GltfGeometryImportResult {
  geometries:GeometryAsset[];
  receipt:GltfGeometryImportReceipt;
}

type JsonObject=Record<string,any>;
type SourceFormat='gltf-json'|'glb';

const GLB_MAGIC=0x46546c67;
const GLB_JSON=0x4e4f534a;
const GLB_BIN=0x004e4942;
const HARD_LIMITS={
  sourceBytes:64*1024*1024,
  bufferBytes:64*1024*1024,
  primitives:128,
  totalVertices:500000
} as const;

function object(value:unknown,label:string):JsonObject{
  if(!value || typeof value!=='object' || Array.isArray(value)){
    throw new Error(`gltf_${label}_invalid`);
  }
  return value as JsonObject;
}

function array(value:unknown,label:string):unknown[]{
  if(!Array.isArray(value)) throw new Error(`gltf_${label}_invalid`);
  return value;
}

function optionalArray(value:unknown,label:string):unknown[]{
  return value===undefined?[]:array(value,label);
}

function integer(value:unknown,label:string,min=0):number{
  if(!Number.isSafeInteger(value) || Number(value)<min){
    throw new Error(`gltf_${label}_invalid`);
  }
  return Number(value);
}

function boundedLimit(
  requested:number|undefined,
  fallback:number,
  hardMaximum:number,
  label:string
){
  const value=requested===undefined?fallback:integer(requested,label,1);
  if(value>hardMaximum) throw new Error(`gltf_${label}_exceeds_hard_limit`);
  return value;
}

function stable(value:unknown):unknown{
  if(Array.isArray(value)) return value.map(stable);
  if(value && typeof value==='object'){
    return Object.fromEntries(
      Object.entries(value as Record<string,unknown>)
        .sort(([a],[b])=>a.localeCompare(b))
        .map(([key,item])=>[key,stable(item)])
    );
  }
  return value;
}

function digest(value:unknown){
  return crypto.createHash('sha256')
    .update(JSON.stringify(stable(value)))
    .digest('hex');
}

function sha256(bytes:Uint8Array){
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function decodeDataUri(uri:string,maxBytes:number):Buffer{
  const comma=uri.indexOf(',');
  if(!uri.startsWith('data:') || comma<5){
    throw new Error('gltf_buffer_uri_unsupported');
  }
  const metadata=uri.slice(5,comma);
  if(!/;base64$/i.test(metadata)){
    throw new Error('gltf_buffer_data_uri_must_be_base64');
  }
  const encoded=uri.slice(comma+1).replace(/\s/g,'');
  if(encoded.length>Math.ceil(maxBytes*4/3)+8){
    throw new Error('gltf_buffer_data_uri_exceeds_limit');
  }
  const bytes=Buffer.from(encoded,'base64');
  const canonical=bytes.toString('base64').replace(/=+$/,'');
  if(canonical!==encoded.replace(/=+$/,'')){
    throw new Error('gltf_buffer_data_uri_base64_invalid');
  }
  if(bytes.byteLength>maxBytes){
    throw new Error('gltf_buffer_exceeds_limit');
  }
  return bytes;
}

function parseGlb(bytes:Buffer):{
  json:Buffer;
  binary:Buffer|null;
  unknownChunkTypes:number[];
}{
  if(bytes.byteLength<20) throw new Error('gltf_glb_header_truncated');
  if(bytes.readUInt32LE(0)!==GLB_MAGIC) throw new Error('gltf_glb_magic_invalid');
  if(bytes.readUInt32LE(4)!==2) throw new Error('gltf_glb_version_unsupported');
  if(bytes.readUInt32LE(8)!==bytes.byteLength){
    throw new Error('gltf_glb_length_mismatch');
  }

  let offset=12;
  let json:Buffer|null=null;
  let binary:Buffer|null=null;
  const unknownChunkTypes:number[]=[];

  while(offset<bytes.byteLength){
    if(offset+8>bytes.byteLength) throw new Error('gltf_glb_chunk_header_truncated');
    const length=bytes.readUInt32LE(offset);
    const type=bytes.readUInt32LE(offset+4);
    const start=offset+8;
    const end=start+length;
    if(length%4!==0 || end>bytes.byteLength){
      throw new Error('gltf_glb_chunk_bounds_invalid');
    }
    const chunk=bytes.subarray(start,end);

    if(offset===12 && type!==GLB_JSON){
      throw new Error('gltf_glb_json_chunk_must_be_first');
    }
    if(type===GLB_JSON){
      if(json) throw new Error('gltf_glb_duplicate_json_chunk');
      json=chunk;
    }else if(type===GLB_BIN){
      if(binary) throw new Error('gltf_glb_duplicate_bin_chunk');
      binary=chunk;
    }else{
      unknownChunkTypes.push(type);
    }
    offset=end;
  }

  if(!json) throw new Error('gltf_glb_json_chunk_missing');
  return {json,binary,unknownChunkTypes};
}

function parseInput(source:Uint8Array|string,maxSourceBytes:number):{
  sourceBytes:Buffer;
  sourceFormat:SourceFormat;
  document:JsonObject;
  glbBinary:Buffer|null;
  unknownGlbChunkTypes:number[];
}{
  if(typeof source==='string' && Buffer.byteLength(source,'utf8')>maxSourceBytes){
    throw new Error('gltf_source_size_invalid');
  }
  if(typeof source!=='string' && source.byteLength>maxSourceBytes){
    throw new Error('gltf_source_size_invalid');
  }
  const sourceBytes=typeof source==='string'
    ? Buffer.from(source,'utf8')
    : Buffer.from(source);
  if(sourceBytes.byteLength===0 || sourceBytes.byteLength>maxSourceBytes){
    throw new Error('gltf_source_size_invalid');
  }

  const isGlb=sourceBytes.byteLength>=4 &&
    sourceBytes.readUInt32LE(0)===GLB_MAGIC;
  let jsonBytes:Buffer;
  let glbBinary:Buffer|null=null;
  let unknownGlbChunkTypes:number[]=[];

  if(isGlb){
    const parsed=parseGlb(sourceBytes);
    jsonBytes=parsed.json;
    glbBinary=parsed.binary;
    unknownGlbChunkTypes=parsed.unknownChunkTypes;
  }else{
    jsonBytes=sourceBytes;
  }

  let document:JsonObject;
  try{
    const text=new TextDecoder('utf-8',{fatal:true})
      .decode(jsonBytes)
      .replace(/[\u0000\s]+$/,'');
    document=object(JSON.parse(text),'document');
  }catch(error){
    if(error instanceof Error && error.message.startsWith('gltf_')) throw error;
    throw new Error('gltf_json_invalid');
  }

  if(object(document.asset,'asset').version!=='2.0'){
    throw new Error('gltf_asset_version_unsupported');
  }

  return {
    sourceBytes,
    sourceFormat:isGlb?'glb':'gltf-json',
    document,
    glbBinary,
    unknownGlbChunkTypes
  };
}

function decodeBuffers(
  document:JsonObject,
  glbBinary:Buffer|null,
  maxBufferBytes:number
):{buffers:Buffer[];declaredLengths:number[]}{
  const definitions=array(document.buffers,'buffers');
  if(definitions.length===0) throw new Error('gltf_buffers_missing');

  let totalBytes=0;
  const buffers:Buffer[]=[];
  const declaredLengths:number[]=[];

  for(let index=0;index<definitions.length;index++){
    const definition=object(definitions[index],`buffer_${index}`);
    const declared=integer(definition.byteLength,`buffer_${index}_byte_length`,1);
    let bytes:Buffer;
    let isGlbBin=false;

    if(typeof definition.uri==='string'){
      if(!definition.uri.startsWith('data:')){
        throw new Error('gltf_external_buffer_uri_forbidden');
      }
      bytes=decodeDataUri(definition.uri,maxBufferBytes);
    }else if(index===0 && glbBinary){
      bytes=glbBinary;
      isGlbBin=true;
    }else{
      throw new Error('gltf_buffer_payload_missing');
    }

    const paddingAllowance=isGlbBin?3:0;
    if(bytes.byteLength<declared || bytes.byteLength>declared+paddingAllowance){
      throw new Error(`gltf_buffer_${index}_length_mismatch`);
    }
    totalBytes+=declared;
    if(totalBytes>maxBufferBytes){
      throw new Error('gltf_total_buffer_bytes_exceeds_limit');
    }
    buffers.push(bytes);
    declaredLengths.push(declared);
  }

  return {buffers,declaredLengths};
}

type AccessorRole='position'|'normal'|'uv'|'tangent'|'indices';

const COMPONENT_BYTES:Record<number,number>={
  5120:1,
  5121:1,
  5122:2,
  5123:2,
  5125:4,
  5126:4
};

const TYPE_COMPONENTS:Record<string,number>={
  SCALAR:1,
  VEC2:2,
  VEC3:3,
  VEC4:4
};

function readComponent(
  view:DataView,
  offset:number,
  componentType:number
):number{
  switch(componentType){
    case 5120:return view.getInt8(offset);
    case 5121:return view.getUint8(offset);
    case 5122:return view.getInt16(offset,true);
    case 5123:return view.getUint16(offset,true);
    case 5125:return view.getUint32(offset,true);
    case 5126:return view.getFloat32(offset,true);
    default:throw new Error('gltf_component_type_unsupported');
  }
}

function normalizeComponent(value:number,componentType:number){
  switch(componentType){
    case 5120:return Math.max(value/127,-1);
    case 5121:return value/255;
    case 5122:return Math.max(value/32767,-1);
    case 5123:return value/65535;
    case 5125:return value/4294967295;
    default:return value;
  }
}

function validateAccessorComponent(
  role:AccessorRole,
  componentType:number,
  normalized:boolean
){
  const allowed:Record<AccessorRole,number[]>={
    position:[5126],
    normal:[5126,5120,5122],
    uv:[5126,5121,5123],
    tangent:[5126,5120,5122],
    indices:[5121,5123,5125]
  };
  if(!allowed[role].includes(componentType)){
    throw new Error(`gltf_${role}_component_type_unsupported`);
  }
  if(role==='indices' && normalized){
    throw new Error('gltf_indices_cannot_be_normalized');
  }
  if(role==='position' && normalized){
    throw new Error('gltf_position_cannot_be_normalized');
  }
  if(componentType!==5126 && role!=='indices' && !normalized){
    throw new Error(`gltf_${role}_integer_component_must_be_normalized`);
  }
  if(componentType===5126 && normalized){
    throw new Error(`gltf_${role}_float_component_cannot_be_normalized`);
  }
}

function readAccessor(
  document:JsonObject,
  buffers:Buffer[],
  declaredLengths:number[],
  accessorIndex:number,
  role:AccessorRole,
  expectedType:string,
  maxCount:number
):number[]{
  const accessors=array(document.accessors,'accessors');
  const accessor=object(accessors[integer(accessorIndex,'accessor_index')],`accessor_${accessorIndex}`);
  if(accessor.sparse) throw new Error('gltf_sparse_accessor_unsupported');
  if(accessor.type!==expectedType) throw new Error(`gltf_${role}_accessor_type_invalid`);

  const count=integer(accessor.count,`accessor_${accessorIndex}_count`,1);
  if(count>maxCount) throw new Error('gltf_accessor_count_exceeds_limit');
  const componentType=integer(accessor.componentType,`accessor_${accessorIndex}_component_type`);
  const componentBytes=COMPONENT_BYTES[componentType];
  if(!componentBytes) throw new Error('gltf_component_type_unsupported');
  if(accessor.normalized!==undefined && typeof accessor.normalized!=='boolean'){
    throw new Error('gltf_accessor_normalized_invalid');
  }
  const normalized=accessor.normalized===true;
  validateAccessorComponent(role,componentType,normalized);

  const componentCount=TYPE_COMPONENTS[expectedType];
  const elementBytes=componentBytes*componentCount;
  const views=array(document.bufferViews,'buffer_views');
  const viewIndex=integer(accessor.bufferView,`accessor_${accessorIndex}_buffer_view`);
  const bufferView=object(views[viewIndex],`buffer_view_${viewIndex}`);
  if(bufferView.extensions!==undefined && Object.keys(object(bufferView.extensions,'buffer_view_extensions')).length){
    throw new Error('gltf_buffer_view_extension_unsupported');
  }
  if(accessor.extensions!==undefined && Object.keys(object(accessor.extensions,'accessor_extensions')).length){
    throw new Error('gltf_accessor_extension_unsupported');
  }

  const bufferIndex=integer(bufferView.buffer,`buffer_view_${viewIndex}_buffer`);
  const buffer=buffers[bufferIndex];
  const declaredLength=declaredLengths[bufferIndex];
  if(!buffer || declaredLength===undefined){
    throw new Error('gltf_buffer_view_buffer_missing');
  }

  const viewOffset=integer(bufferView.byteOffset??0,`buffer_view_${viewIndex}_byte_offset`);
  const viewLength=integer(bufferView.byteLength,`buffer_view_${viewIndex}_byte_length`,1);
  if(viewOffset+viewLength>declaredLength){
    throw new Error('gltf_buffer_view_out_of_bounds');
  }

  const accessorOffset=integer(accessor.byteOffset??0,`accessor_${accessorIndex}_byte_offset`);
  if((viewOffset+accessorOffset)%componentBytes!==0){
    throw new Error('gltf_accessor_alignment_invalid');
  }

  const stride=bufferView.byteStride===undefined
    ? elementBytes
    : integer(bufferView.byteStride,`buffer_view_${viewIndex}_stride`,4);
  if(
    stride<elementBytes ||
    stride>252 ||
    stride%componentBytes!==0 ||
    (bufferView.byteStride!==undefined && stride%4!==0) ||
    (role==='indices' && bufferView.byteStride!==undefined)
  ){
    throw new Error('gltf_accessor_stride_invalid');
  }

  const lastEnd=accessorOffset+(count-1)*stride+elementBytes;
  if(lastEnd>viewLength){
    throw new Error('gltf_accessor_out_of_bounds');
  }

  const data=new DataView(buffer.buffer,buffer.byteOffset,buffer.byteLength);
  const output:number[]=[];
  for(let item=0;item<count;item++){
    const itemOffset=viewOffset+accessorOffset+item*stride;
    for(let component=0;component<componentCount;component++){
      const value=readComponent(
        data,
        itemOffset+component*componentBytes,
        componentType
      );
      output.push(normalized?normalizeComponent(value,componentType):value);
    }
  }
  return output;
}

function normalizeNormals(values:number[],vertexCount:number){
  if(values.length!==vertexCount*3) throw new Error('gltf_normal_count_mismatch');
  const result:number[]=[];
  for(let index=0;index<values.length;index+=3){
    const x=values[index],y=values[index+1],z=values[index+2];
    if(!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)){
      throw new Error('gltf_normal_non_finite');
    }
    const length=Math.hypot(x,y,z);
    if(length<=1e-12) throw new Error('gltf_normal_zero');
    result.push(x/length,y/length,z/length);
  }
  return result;
}

function generateNormals(positions:number[],indices:number[]){
  const normals=new Array<number>(positions.length).fill(0);
  for(let offset=0;offset<indices.length;offset+=3){
    const a=indices[offset]*3;
    const b=indices[offset+1]*3;
    const c=indices[offset+2]*3;
    const ab=[
      positions[b]-positions[a],
      positions[b+1]-positions[a+1],
      positions[b+2]-positions[a+2]
    ];
    const ac=[
      positions[c]-positions[a],
      positions[c+1]-positions[a+1],
      positions[c+2]-positions[a+2]
    ];
    const normal=[
      ab[1]*ac[2]-ab[2]*ac[1],
      ab[2]*ac[0]-ab[0]*ac[2],
      ab[0]*ac[1]-ab[1]*ac[0]
    ];
    if(Math.hypot(...normal)<=1e-12){
      throw new Error('gltf_degenerate_triangle_without_authored_normals');
    }
    for(const vertex of [a,b,c]){
      normals[vertex]+=normal[0];
      normals[vertex+1]+=normal[1];
      normals[vertex+2]+=normal[2];
    }
  }
  return normalizeNormals(normals,positions.length/3);
}

function normalizeAuthoredTangents(
  values:number[],
  normals:number[],
  vertexCount:number
){
  if(values.length!==vertexCount*4) throw new Error('gltf_tangent_count_mismatch');
  const result:number[]=[];
  for(let vertex=0;vertex<vertexCount;vertex++){
    const offset=vertex*4;
    const nx=normals[vertex*3],ny=normals[vertex*3+1],nz=normals[vertex*3+2];
    const tx=values[offset],ty=values[offset+1],tz=values[offset+2];
    const handedness=values[offset+3];
    if(![tx,ty,tz,handedness].every(Number.isFinite)){
      throw new Error('gltf_tangent_non_finite');
    }
    if(handedness!==1 && handedness!==-1){
      throw new Error('gltf_tangent_handedness_invalid');
    }
    const dot=tx*nx+ty*ny+tz*nz;
    const ox=tx-dot*nx,oy=ty-dot*ny,oz=tz-dot*nz;
    const length=Math.hypot(ox,oy,oz);
    if(length<=1e-12 || Math.abs(dot)>1e-3){
      throw new Error('gltf_tangent_not_orthogonal');
    }
    result.push(ox/length,oy/length,oz/length,handedness);
  }
  return result;
}

function validateProvenance(options:GltfGeometryImportOptions){
  if(typeof options.sourceRef!=='string' || !options.sourceRef.trim() || options.sourceRef.length>512){
    throw new Error('gltf_source_ref_invalid');
  }
  if(!['owned','licensed','public_domain','restricted','unknown'].includes(options.rightsState)){
    throw new Error('gltf_rights_state_invalid');
  }
  if(typeof options.license!=='string' || !options.license.trim() || options.license.length>256){
    throw new Error('gltf_license_invalid');
  }
  if(options.attribution!==undefined && (
    typeof options.attribution!=='string' || options.attribution.length>1024
  )){
    throw new Error('gltf_attribution_invalid');
  }
}

function collectUnsupportedFeatures(
  document:JsonObject,
  unknownGlbChunkTypes:number[],
  unsupportedAttributes:Set<string>
){
  const features:string[]=[];
  const nodes=optionalArray(document.nodes,'nodes');
  const materials=optionalArray(document.materials,'materials');
  const textures=optionalArray(document.textures,'textures');
  const images=optionalArray(document.images,'images');
  const animations=optionalArray(document.animations,'animations');
  const skins=optionalArray(document.skins,'skins');
  const extensionsUsed=optionalArray(document.extensionsUsed,'extensions_used');

  if(nodes.length) features.push('scene_node_transforms_not_instantiated');
  if(materials.length) features.push('material_definitions_not_imported');
  if(textures.length || images.length) features.push('textures_and_images_not_imported');
  if(animations.length) features.push('animations_not_imported');
  if(skins.length) features.push('skins_not_imported');
  if(extensionsUsed.length){
    features.push(`optional_extensions_not_applied:${extensionsUsed.map(String).sort().join(',')}`);
  }
  if(unsupportedAttributes.size){
    features.push(`vertex_attributes_not_imported:${[...unsupportedAttributes].sort().join(',')}`);
  }
  if(unknownGlbChunkTypes.length){
    features.push(`unknown_glb_chunks_ignored:${unknownGlbChunkTypes.map(value=>value.toString(16)).join(',')}`);
  }
  return [...new Set(features)].sort();
}

export interface GltfDecodedSource {
  sourceFormat:SourceFormat;
  sourceDigest:string;
  document:Record<string,unknown>;
  buffers:Uint8Array[];
  declaredLengths:number[];
}

export function decodeGltfSource(
  source:Uint8Array|string,
  limits:{maxSourceBytes?:number;maxBufferBytes?:number}={}
):GltfDecodedSource{
  const maxSourceBytes=boundedLimit(
    limits.maxSourceBytes,
    HARD_LIMITS.sourceBytes,
    HARD_LIMITS.sourceBytes,
    'max_source_bytes'
  );
  const maxBufferBytes=boundedLimit(
    limits.maxBufferBytes,
    HARD_LIMITS.bufferBytes,
    HARD_LIMITS.bufferBytes,
    'max_buffer_bytes'
  );
  const parsed=parseInput(source,maxSourceBytes);
  const decoded=decodeBuffers(parsed.document,parsed.glbBinary,maxBufferBytes);
  return {
    sourceFormat:parsed.sourceFormat,
    sourceDigest:sha256(parsed.sourceBytes),
    document:structuredClone(parsed.document),
    buffers:decoded.buffers.map(buffer=>new Uint8Array(buffer)),
    declaredLengths:[...decoded.declaredLengths]
  };
}

export function importGltfGeometry(
  source:Uint8Array|string,
  options:GltfGeometryImportOptions
):GltfGeometryImportResult{
  validateProvenance(options);

  const maxSourceBytes=boundedLimit(
    options.maxSourceBytes,
    HARD_LIMITS.sourceBytes,
    HARD_LIMITS.sourceBytes,
    'max_source_bytes'
  );
  const maxBufferBytes=boundedLimit(
    options.maxBufferBytes,
    HARD_LIMITS.bufferBytes,
    HARD_LIMITS.bufferBytes,
    'max_buffer_bytes'
  );
  const maxPrimitives=boundedLimit(
    options.maxPrimitives,
    HARD_LIMITS.primitives,
    HARD_LIMITS.primitives,
    'max_primitives'
  );
  const maxTotalVertices=boundedLimit(
    options.maxTotalVertices,
    HARD_LIMITS.totalVertices,
    HARD_LIMITS.totalVertices,
    'max_total_vertices'
  );

  const parsed=parseInput(source,maxSourceBytes);
  const document=parsed.document;
  const requiredExtensions=optionalArray(document.extensionsRequired,'extensions_required')
    .map(String);
  if(requiredExtensions.length){
    throw new Error(`gltf_required_extensions_unsupported:${requiredExtensions.sort().join(',')}`);
  }

  const {buffers,declaredLengths}=decodeBuffers(
    document,
    parsed.glbBinary,
    maxBufferBytes
  );
  const meshes=array(document.meshes,'meshes');
  if(meshes.length===0) throw new Error('gltf_meshes_missing');

  const materials=optionalArray(document.materials,'materials');
  const nodeIndicesByMesh=new Map<number,number[]>();
  const nodes=optionalArray(document.nodes,'nodes');
  for(let nodeIndex=0;nodeIndex<nodes.length;nodeIndex++){
    const node=object(nodes[nodeIndex],`node_${nodeIndex}`);
    if(node.mesh===undefined) continue;
    const meshIndex=integer(node.mesh,`node_${nodeIndex}_mesh`);
    if(meshIndex>=meshes.length) throw new Error('gltf_node_mesh_index_invalid');
    const list=nodeIndicesByMesh.get(meshIndex) || [];
    list.push(nodeIndex);
    nodeIndicesByMesh.set(meshIndex,list);
  }

  const geometries:GeometryAsset[]=[];
  const records:GltfGeometryRecord[]=[];
  const sourceDigest=sha256(parsed.sourceBytes);
  const unsupportedAttributes=new Set<string>();
  let totalVertexCount=0;

  for(let meshIndex=0;meshIndex<meshes.length;meshIndex++){
    const mesh=object(meshes[meshIndex],`mesh_${meshIndex}`);
    const primitives=array(mesh.primitives,`mesh_${meshIndex}_primitives`);
    for(let primitiveIndex=0;primitiveIndex<primitives.length;primitiveIndex++){
      if(records.length>=maxPrimitives){
        throw new Error('gltf_primitive_count_exceeds_limit');
      }
      const primitive=object(
        primitives[primitiveIndex],
        `mesh_${meshIndex}_primitive_${primitiveIndex}`
      );
      if((primitive.mode??4)!==4){
        throw new Error('gltf_primitive_mode_unsupported');
      }
      if(primitive.targets!==undefined && array(primitive.targets,'primitive_targets').length){
        throw new Error('gltf_morph_targets_unsupported');
      }
      if(primitive.extensions && Object.keys(object(primitive.extensions,'primitive_extensions')).length){
        throw new Error('gltf_primitive_extension_unsupported');
      }

      const attributes=object(primitive.attributes,'primitive_attributes');
      const supported=new Set(['POSITION','NORMAL','TEXCOORD_0','TANGENT']);
      for(const name of Object.keys(attributes)){
        if(!supported.has(name)) unsupportedAttributes.add(name);
      }
      if(attributes.POSITION===undefined){
        throw new Error('gltf_position_attribute_missing');
      }

      const positions=readAccessor(
        document,buffers,declaredLengths,
        integer(attributes.POSITION,'position_accessor'),
        'position','VEC3',
        maxTotalVertices-totalVertexCount
      );
      const vertexCount=positions.length/3;
      if(vertexCount<3) throw new Error('gltf_vertex_count_invalid');
      totalVertexCount+=vertexCount;
      if(totalVertexCount>maxTotalVertices){
        throw new Error('gltf_total_vertices_exceeds_limit');
      }

      let indices:number[];
      if(primitive.indices!==undefined){
        indices=readAccessor(
          document,buffers,declaredLengths,
          integer(primitive.indices,'indices_accessor'),
          'indices','SCALAR',
          maxTotalVertices*3
        );
      }else{
        if(vertexCount%3!==0) throw new Error('gltf_unindexed_triangle_vertex_count_invalid');
        indices=Array.from({length:vertexCount},(_,index)=>index);
      }
      if(indices.length<3 || indices.length%3!==0){
        throw new Error('gltf_triangle_indices_invalid');
      }
      for(const index of indices){
        if(!Number.isInteger(index) || index<0 || index>=vertexCount){
          throw new Error('gltf_triangle_index_out_of_range');
        }
      }

      let normals:number[];
      let normalSource:'authored'|'generated';
      if(attributes.NORMAL!==undefined){
        normals=readAccessor(
          document,buffers,declaredLengths,
          integer(attributes.NORMAL,'normal_accessor'),
          'normal','VEC3',
          maxTotalVertices
        );
        normals=normalizeNormals(normals,vertexCount);
        normalSource='authored';
      }else{
        normals=generateNormals(positions,indices);
        normalSource='generated';
      }

      let uvs:number[]|undefined;
      if(attributes.TEXCOORD_0!==undefined){
        uvs=readAccessor(
          document,buffers,declaredLengths,
          integer(attributes.TEXCOORD_0,'uv_accessor'),
          'uv','VEC2',
          maxTotalVertices
        );
        if(uvs.length!==vertexCount*2) throw new Error('gltf_uv_count_mismatch');
      }

      let tangents:number[]|undefined;
      let tangentSource:GltfGeometryRecord['tangentSource']='absent';
      if(attributes.TANGENT!==undefined){
        if(!uvs) throw new Error('gltf_tangent_requires_uv0');
        const authored=readAccessor(
          document,buffers,declaredLengths,
          integer(attributes.TANGENT,'tangent_accessor'),
          'tangent','VEC4',
          maxTotalVertices
        );
        tangents=normalizeAuthoredTangents(authored,normals,vertexCount);
        tangentSource='authored';
      }else if(uvs){
        tangents=generateDeterministicTangents(
          positions,normals,uvs,indices
        );
        tangentSource='generated';
      }

      const materialIndex=primitive.material===undefined
        ? null
        : integer(primitive.material,'material_index');
      if(materialIndex!==null && materialIndex>=materials.length){
        throw new Error('gltf_material_index_out_of_range');
      }

      const id=`gltf:${sourceDigest}:mesh-${meshIndex}:primitive-${primitiveIndex}`;
      const geometry:GeometryAsset={
        schema:'evercraft.world-engine.geometry.v1',
        id,
        primitive:'triangles',
        positions,
        normals,
        ...(uvs?{uvs}:{}),
        ...(tangents?{tangents}:{}),
        ...(primitive.indices!==undefined?{indices}:{})
      };
      validateGeometryAsset(geometry);
      const geometryDigest=geometryAssetDigest(geometry);
      const nodeIndices=[...(nodeIndicesByMesh.get(meshIndex)||[])].sort((a,b)=>a-b);

      geometries.push(geometry);
      records.push({
        geometryId:id,
        geometryDigest,
        meshIndex,
        meshName:typeof mesh.name==='string'?mesh.name:null,
        primitiveIndex,
        materialIndex,
        nodeIndices,
        vertexCount,
        triangleCount:indices.length/3,
        uv0Present:Boolean(uvs),
        normalSource,
        tangentSource,
        unsupportedAttributes:Object.keys(attributes)
          .filter(name=>!supported.has(name))
          .sort()
      });

    }
  }

  if(geometries.length===0) throw new Error('gltf_triangle_geometry_missing');
  const unsupportedFeatures=collectUnsupportedFeatures(
    document,
    parsed.unknownGlbChunkTypes,
    unsupportedAttributes
  );
  const core:Omit<GltfGeometryImportReceipt,'digest'>={
    schema:'evercraft.world-engine.gltf-geometry-import.v1',
    sourceFormat:parsed.sourceFormat,
    sourceRef:options.sourceRef,
    sourceDigest,
    rightsState:options.rightsState,
    license:options.license,
    attribution:options.attribution??null,
    bufferCount:buffers.length,
    primitiveCount:records.length,
    totalVertexCount,
    geometries:records,
    unsupportedFeatures
  };

  return {
    geometries,
    receipt:{...core,digest:digest(core)}
  };
}

export function verifyGltfGeometryImportReceipt(
  receipt:GltfGeometryImportReceipt
){
  if(receipt?.schema!=='evercraft.world-engine.gltf-geometry-import.v1'){
    return false;
  }
  const {digest:claimed,...core}=receipt;
  return typeof claimed==='string' && claimed===digest(core);
}
