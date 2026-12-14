import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import { inflateSync } from 'node:zlib';
import {
  decodeGltfSource,
  importGltfGeometry,
  type GltfGeometryImportOptions,
  type GltfGeometryImportReceipt,
  type GltfRightsState
} from '../world-engine/gltf-geometry.js';
import {
  createEmptyWorldForgeProject,
  validateWorldForgeProject,
  worldForgeDigest,
  identityWorldForgeTransform,
  type Quaternion,
  type Vec3,
  type WorldForgeAssetRef,
  type WorldForgeMaterial,
  type WorldForgeNode,
  type WorldForgeProject,
  type WorldForgeTransform
} from './world-forge.js';

export interface WorldForgeGltfImportOptions extends GltfGeometryImportOptions {
  projectId?:string;
  title?:string;
  maxDecodedTextureBytes?:number;
}

export interface WorldForgeGltfImportReceipt {
  schema:'evercraft.fallen.world-forge-gltf-import.v1';
  sourceRef:string;
  sourceFormat:'gltf-json'|'glb';
  sourceDigest:string;
  rightsState:GltfRightsState;
  license:string;
  attribution:string|null;
  geometryReceiptDigest:string;
  projectDigest:string;
  sceneCount:number;
  sceneNodeCount:number;
  meshInstanceCount:number;
  primitiveAssetCount:number;
  materialCount:number;
  unsupportedFeatures:string[];
  digest:string;
}

export interface WorldForgeGltfImportResult {
  project:WorldForgeProject;
  receipt:WorldForgeGltfImportReceipt;
  validation:ReturnType<typeof validateWorldForgeProject>;
}

type JsonObject=Record<string,any>;

function obj(value:unknown,label:string):JsonObject{
  if(!value||typeof value!=='object'||Array.isArray(value)){
    throw new Error(`world_forge_gltf_${label}_invalid`);
  }
  return value as JsonObject;
}

function list(value:unknown,label:string):unknown[]{
  if(!Array.isArray(value)) throw new Error(`world_forge_gltf_${label}_invalid`);
  return value;
}

function numberArray(value:unknown,length:number,label:string):number[]{
  if(!Array.isArray(value)||value.length!==length||
    !value.every(item=>typeof item==='number'&&Number.isFinite(item))){
    throw new Error(`world_forge_gltf_${label}_invalid`);
  }
  return value as number[];
}

function stable(value:unknown):unknown{
  if(Array.isArray(value)) return value.map(stable);
  if(value&&typeof value==='object'){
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

function vec3(value:number[]):Vec3{
  return {x:value[0],y:value[1],z:value[2]};
}

function normalizedQuaternion(value:number[]):Quaternion{
  const length=Math.hypot(...value);
  if(!Number.isFinite(length)||Math.abs(length-1)>.001){
    throw new Error('world_forge_gltf_quaternion_not_unit_length');
  }
  return {x:value[0],y:value[1],z:value[2],w:value[3]};
}

function quaternionFromRotationColumns(
  x:number[],y:number[],z:number[]
):Quaternion{
  const m00=x[0],m10=x[1],m20=x[2];
  const m01=y[0],m11=y[1],m21=y[2];
  const m02=z[0],m12=z[1],m22=z[2];
  const trace=m00+m11+m22;
  let qx:number,qy:number,qz:number,qw:number;
  if(trace>0){
    const s=Math.sqrt(trace+1)*2;
    qw=.25*s;
    qx=(m21-m12)/s;
    qy=(m02-m20)/s;
    qz=(m10-m01)/s;
  }else if(m00>m11&&m00>m22){
    const s=Math.sqrt(1+m00-m11-m22)*2;
    qw=(m21-m12)/s;
    qx=.25*s;
    qy=(m01+m10)/s;
    qz=(m02+m20)/s;
  }else if(m11>m22){
    const s=Math.sqrt(1+m11-m00-m22)*2;
    qw=(m02-m20)/s;
    qx=(m01+m10)/s;
    qy=.25*s;
    qz=(m12+m21)/s;
  }else{
    const s=Math.sqrt(1+m22-m00-m11)*2;
    qw=(m10-m01)/s;
    qx=(m02+m20)/s;
    qy=(m12+m21)/s;
    qz=.25*s;
  }
  const length=Math.hypot(qx,qy,qz,qw);
  if(!Number.isFinite(length)||length<=1e-12){
    throw new Error('world_forge_gltf_matrix_rotation_invalid');
  }
  return {x:qx/length,y:qy/length,z:qz/length,w:qw/length};
}

function decomposeMatrix(value:number[]):WorldForgeTransform{
  if(Math.abs(value[3])>1e-6||Math.abs(value[7])>1e-6||
    Math.abs(value[11])>1e-6||Math.abs(value[15]-1)>1e-6){
    throw new Error('world_forge_gltf_matrix_not_affine');
  }
  const x=[value[0],value[1],value[2]];
  const y=[value[4],value[5],value[6]];
  const z=[value[8],value[9],value[10]];
  let sx=Math.hypot(...x);
  const sy=Math.hypot(...y);
  const sz=Math.hypot(...z);
  if([sx,sy,sz].some(length=>!Number.isFinite(length)||length<=1e-12)){
    throw new Error('world_forge_gltf_matrix_scale_invalid');
  }
  const dot=(a:number[],b:number[])=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross=(a:number[],b:number[])=>[
    a[1]*b[2]-a[2]*b[1],
    a[2]*b[0]-a[0]*b[2],
    a[0]*b[1]-a[1]*b[0]
  ];
  let nx=x.map(value=>value/sx);
  const ny=y.map(value=>value/sy);
  const nz=z.map(value=>value/sz);
  const determinant=dot(nx,cross(ny,nz));
  if(determinant<0){
    sx=-sx;
    nx=nx.map(value=>-value);
  }
  if(Math.abs(dot(nx,ny))>1e-4||
    Math.abs(dot(nx,nz))>1e-4||
    Math.abs(dot(ny,nz))>1e-4){
    throw new Error('world_forge_gltf_matrix_shear_unsupported');
  }
  return {
    position:{x:value[12],y:value[13],z:value[14]},
    rotationDeg:{x:0,y:0,z:0},
    rotationQuaternion:quaternionFromRotationColumns(nx,ny,nz),
    scale:{x:sx,y:sy,z:sz}
  };
}

function nodeTransform(node:JsonObject):WorldForgeTransform{
  if(node.matrix!==undefined){
    if(node.translation!==undefined||node.rotation!==undefined||node.scale!==undefined){
      throw new Error('world_forge_gltf_node_matrix_and_trs_conflict');
    }
    return decomposeMatrix(numberArray(node.matrix,16,'node_matrix'));
  }
  const translation=node.translation===undefined?[0,0,0]:numberArray(node.translation,3,'node_translation');
  const rotation=node.rotation===undefined?[0,0,0,1]:numberArray(node.rotation,4,'node_rotation');
  const scale=node.scale===undefined?[1,1,1]:numberArray(node.scale,3,'node_scale');
  return {
    position:vec3(translation),
    rotationDeg:{x:0,y:0,z:0},
    rotationQuaternion:normalizedQuaternion(rotation),
    scale:vec3(scale)
  };
}

const PNG_SIGNATURE=Buffer.from([137,80,78,71,13,10,26,10]);
const CRC_TABLE=Uint32Array.from({length:256},(_,value)=>{
  let crc=value;
  for(let bit=0;bit<8;bit++) crc=(crc&1)?(0xedb88320^(crc>>>1)):(crc>>>1);
  return crc>>>0;
});

function crc32(bytes:Uint8Array){
  let crc=0xffffffff;
  for(const byte of bytes) crc=CRC_TABLE[(crc^byte)&0xff]^(crc>>>8);
  return (crc^0xffffffff)>>>0;
}

function paeth(a:number,b:number,c:number){
  const p=a+b-c;
  const pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);
  return pa<=pb&&pa<=pc?a:pb<=pc?b:c;
}

function decodePng(bytes:Uint8Array):{
  width:number;height:number;rgba:Buffer
}{
  const source=Buffer.from(bytes);
  if(source.length<33||!source.subarray(0,8).equals(PNG_SIGNATURE)){
    throw new Error('world_forge_gltf_png_signature_invalid');
  }
  let offset=8;
  let width=0,height=0,bitDepth=0,colorType=0;
  let seenHeader=false,seenEnd=false;
  const compressed:Buffer[]=[];
  while(offset<source.length){
    if(offset+12>source.length) throw new Error('world_forge_gltf_png_chunk_truncated');
    const length=source.readUInt32BE(offset);
    if(length>8*1024*1024||offset+12+length>source.length){
      throw new Error('world_forge_gltf_png_chunk_bounds_invalid');
    }
    const type=source.toString('ascii',offset+4,offset+8);
    const data=source.subarray(offset+8,offset+8+length);
    const expected=source.readUInt32BE(offset+8+length);
    const crcInput=source.subarray(offset+4,offset+8+length);
    if(crc32(crcInput)!==expected) throw new Error(`world_forge_gltf_png_crc_invalid:${type}`);

    if(!seenHeader){
      if(type!=='IHDR'||length!==13) throw new Error('world_forge_gltf_png_ihdr_missing');
      width=data.readUInt32BE(0);
      height=data.readUInt32BE(4);
      bitDepth=data[8];
      colorType=data[9];
      if(data[10]!==0||data[11]!==0||data[12]!==0){
        throw new Error('world_forge_gltf_png_encoding_unsupported');
      }
      if(!width||!height||width>4096||height>4096||width*height>1_048_576){
        throw new Error('world_forge_gltf_png_dimensions_exceed_limit');
      }
      if(bitDepth!==8||![0,2,4,6].includes(colorType)){
        throw new Error('world_forge_gltf_png_color_format_unsupported');
      }
      seenHeader=true;
    }else if(type==='IDAT'){
      compressed.push(data);
    }else if(type==='PLTE'&&[2,6].includes(colorType)){
      // Optional suggested palette; RGB/RGBA sample values remain authoritative.
    }else if(type==='tRNS'){
      throw new Error('world_forge_gltf_png_transparency_chunk_unsupported');
    }else if(type==='IEND'){
      if(length!==0) throw new Error('world_forge_gltf_png_iend_invalid');
      seenEnd=true;
      offset+=12+length;
      break;
    }else if(type!=='IHDR'&&(type[0]===type[0].toUpperCase())){
      throw new Error(`world_forge_gltf_png_critical_chunk_unsupported:${type}`);
    }
    offset+=12+length;
  }
  if(!seenHeader||!seenEnd||offset!==source.length||!compressed.length){
    throw new Error('world_forge_gltf_png_structure_invalid');
  }

  const channels=colorType===0?1:colorType===2?3:colorType===4?2:4;
  const stride=width*channels;
  const rawLength=height*(stride+1);
  if(rawLength>4*1024*1024+height) throw new Error('world_forge_gltf_png_decoded_size_exceeds_limit');
  let raw:Buffer;
  try{
    raw=inflateSync(Buffer.concat(compressed),{maxOutputLength:rawLength});
  }catch{
    throw new Error('world_forge_gltf_png_deflate_invalid');
  }
  if(raw.length!==rawLength) throw new Error('world_forge_gltf_png_scanline_length_invalid');

  const decoded=Buffer.alloc(height*stride);
  let inputOffset=0;
  for(let y=0;y<height;y++){
    const filter=raw[inputOffset++];
    if(filter>4) throw new Error('world_forge_gltf_png_filter_unsupported');
    const rowOffset=y*stride;
    const priorOffset=(y-1)*stride;
    for(let x=0;x<stride;x++){
      const value=raw[inputOffset++];
      const left=x>=channels?decoded[rowOffset+x-channels]:0;
      const up=y>0?decoded[priorOffset+x]:0;
      const upperLeft=y>0&&x>=channels?decoded[priorOffset+x-channels]:0;
      let predictor=0;
      if(filter===1) predictor=left;
      else if(filter===2) predictor=up;
      else if(filter===3) predictor=Math.floor((left+up)/2);
      else if(filter===4) predictor=paeth(left,up,upperLeft);
      decoded[rowOffset+x]=(value+predictor)&0xff;
    }
  }

  const rgba=Buffer.alloc(width*height*4);
  for(let pixel=0;pixel<width*height;pixel++){
    const input=pixel*channels,output=pixel*4;
    if(colorType===6){
      decoded.copy(rgba,output,input,input+4);
    }else if(colorType===2){
      rgba[output]=decoded[input];
      rgba[output+1]=decoded[input+1];
      rgba[output+2]=decoded[input+2];
      rgba[output+3]=255;
    }else if(colorType===4){
      rgba[output]=decoded[input];
      rgba[output+1]=decoded[input];
      rgba[output+2]=decoded[input];
      rgba[output+3]=decoded[input+1];
    }else{
      rgba[output]=decoded[input];
      rgba[output+1]=decoded[input];
      rgba[output+2]=decoded[input];
      rgba[output+3]=255;
    }
  }
  return {width,height,rgba};
}

function embeddedImageBytes(
  image:JsonObject,
  decoded:{buffers:Uint8Array[];declaredLengths:number[];document:JsonObject},
  imageIndex:number
):{bytes:Buffer|null;mimeType:string|null;reason?:string}{
  if(typeof image.uri==='string'){
    if(!image.uri.startsWith('data:')){
      return {bytes:null,mimeType:null,reason:`external_image_uri_not_fetched:${imageIndex}`};
    }
    const comma=image.uri.indexOf(',');
    if(comma<5) throw new Error(`world_forge_gltf_image_data_uri_invalid:${imageIndex}`);
    const mimeType=image.uri.slice(5,comma).split(';')[0].toLowerCase();
    if(typeof image.mimeType==='string'&&image.mimeType.toLowerCase()!==mimeType){
      throw new Error(`world_forge_gltf_image_mime_type_mismatch:${imageIndex}`);
    }
    if(!image.uri.slice(5,comma).toLowerCase().includes(';base64')){
      throw new Error(`world_forge_gltf_image_data_uri_must_be_base64:${imageIndex}`);
    }
    const encoded=image.uri.slice(comma+1).replace(/\s/g,'');
    if(encoded.length>Math.ceil(8*1024*1024*4/3)+8){
      throw new Error(`world_forge_gltf_image_exceeds_limit:${imageIndex}`);
    }
    const bytes=Buffer.from(encoded,'base64');
    if(bytes.toString('base64').replace(/=+$/,'')!==encoded.replace(/=+$/,'')){
      throw new Error(`world_forge_gltf_image_base64_invalid:${imageIndex}`);
    }
    return {bytes,mimeType};
  }
  if(image.bufferView!==undefined){
    const views=list(decoded.document.bufferViews,'buffer_views');
    const viewIndex=Number(image.bufferView);
    const view=obj(views[viewIndex],`image_${imageIndex}_buffer_view`);
    const bufferIndex=Number(view.buffer);
    const buffer=decoded.buffers[bufferIndex];
    const declared=decoded.declaredLengths[bufferIndex];
    const start=Number(view.byteOffset??0);
    const length=Number(view.byteLength);
    if(!buffer||!Number.isSafeInteger(start)||!Number.isSafeInteger(length)||start<0||length<=0||start+length>declared){
      throw new Error(`world_forge_gltf_image_buffer_view_bounds_invalid:${imageIndex}`);
    }
    return {
      bytes:Buffer.from(buffer.subarray(start,start+length)),
      mimeType:typeof image.mimeType==='string'?image.mimeType.toLowerCase():null
    };
  }
  return {bytes:null,mimeType:null,reason:`image_source_missing:${imageIndex}`};
}

function samplerForTexture(texture:JsonObject,samplers:unknown[],textureIndex:number){
  const samplerIndex=texture.sampler===undefined?null:Number(texture.sampler);
  if(samplerIndex===null) return {
    magFilter:'linear',
    minFilter:'linear',
    mipmapFilter:'none',
    wrapS:'repeat',
    wrapT:'repeat'
  };
  if(!Number.isInteger(samplerIndex)||samplerIndex<0||samplerIndex>=samplers.length){
    throw new Error(`world_forge_gltf_sampler_index_invalid:${textureIndex}`);
  }
  const sampler=obj(samplers[samplerIndex],`sampler_${samplerIndex}`);
  const min=Number(sampler.minFilter??9729);
  const wrap=(value:number)=>{
    if(value===33071) return 'clamp-to-edge';
    if(value===33648) return 'mirrored-repeat';
    if(value===10497) return 'repeat';
    throw new Error(`world_forge_gltf_sampler_wrap_unsupported:${textureIndex}`);
  };
  if(![9728,9729,9984,9985,9986,9987].includes(min)){
    throw new Error(`world_forge_gltf_sampler_min_filter_invalid:${textureIndex}`);
  }
  const mag=Number(sampler.magFilter??9729);
  if(![9728,9729].includes(mag)){
    throw new Error(`world_forge_gltf_sampler_mag_filter_invalid:${textureIndex}`);
  }
  return {
    magFilter:mag===9728?'nearest':'linear',
    minFilter:[9728,9984,9986].includes(min)?'nearest':'linear',
    mipmapFilter:[9984,9985].includes(min)?'nearest':[9986,9987].includes(min)?'linear':'none',
    wrapS:wrap(Number(sampler.wrapS??10497)),
    wrapT:wrap(Number(sampler.wrapT??10497))
  };
}

function materialFromGltf(
  value:JsonObject,
  index:number,
  sourceRef:string
):WorldForgeMaterial{
  const pbr=value.pbrMetallicRoughness===undefined
    ? {}
    : obj(value.pbrMetallicRoughness,`material_${index}_pbr`);
  const baseColor=pbr.baseColorFactor===undefined
    ? [1,1,1,1]
    : numberArray(pbr.baseColorFactor,4,`material_${index}_base_color`);
  if(baseColor.some(component=>component<0||component>1)){
    throw new Error(`world_forge_gltf_material_base_color_out_of_range:${index}`);
  }
  const metallic=pbr.metallicFactor===undefined?1:pbr.metallicFactor;
  const roughness=pbr.roughnessFactor===undefined?1:pbr.roughnessFactor;
  const emissive=value.emissiveFactor===undefined
    ? undefined
    : numberArray(value.emissiveFactor,3,`material_${index}_emissive`);
  if(emissive&&emissive.some(component=>component<0)){
    throw new Error(`world_forge_gltf_material_emissive_out_of_range:${index}`);
  }
  if(typeof metallic!=='number'||!Number.isFinite(metallic)||metallic<0||metallic>1||
    typeof roughness!=='number'||!Number.isFinite(roughness)||roughness<0||roughness>1||
    baseColor.some(component=>component<0||component>1)||
    (emissive??[]).some(component=>component<0)||
    (value.doubleSided!==undefined&&typeof value.doubleSided!=='boolean')){
    throw new Error(`world_forge_gltf_material_factor_invalid:${index}`);
  }
  const textureRefs:Record<string,unknown>={};
  for(const key of [
    'baseColorTexture',
    'metallicRoughnessTexture',
    'normalTexture',
    'occlusionTexture',
    'emissiveTexture'
  ]){
    if(value[key]!==undefined) textureRefs[key]=value[key];
    if(pbr[key]!==undefined) textureRefs[key]=pbr[key];
  }
  return {
    id:`gltf-material-${index}`,
    name:typeof value.name==='string'&&value.name.trim()?value.name:`Material ${index+1}`,
    model:'pbr',
    baseColor:baseColor as [number,number,number,number],
    metallic,
    roughness,
    ...(emissive?{emissive:emissive as [number,number,number]}:{}),
    opacity:baseColor[3],
    alphaMode:value.alphaMode??'OPAQUE',
    alphaCutoff:value.alphaCutoff??.5,
    doubleSided:value.doubleSided===true,
    sourceRefs:[sourceRef],
    metadata:{gltfTextureRefs:textureRefs}
  };
}

function sceneRoots(
  document:JsonObject,
  nodes:JsonObject[],
  parentByChild:Map<number,number>
):Array<{name:string;roots:number[]}>{
  if(Array.isArray(document.scenes)&&document.scenes.length){
    if(document.scenes.length>64) throw new Error('world_forge_gltf_scene_count_exceeds_limit');
    return document.scenes.map((raw,index)=>{
      const scene=obj(raw,`scene_${index}`);
      const roots=scene.nodes===undefined?[]:list(scene.nodes,`scene_${index}_nodes`)
        .map((value,nodeIndex)=>{
          if(!Number.isInteger(value)||Number(value)<0||Number(value)>=nodes.length){
            throw new Error(`world_forge_gltf_scene_node_index_invalid:${index}:${nodeIndex}`);
          }
          return Number(value);
        });
      return {name:typeof scene.name==='string'&&scene.name.trim()?scene.name:`Scene ${index+1}`,roots};
    });
  }
  const roots=nodes.map((_,index)=>index).filter(index=>!parentByChild.has(index));
  return [{name:'Scene',roots}];
}

function validateNodeGraph(nodes:JsonObject[]){
  const parentByChild=new Map<number,number>();
  for(let parent=0;parent<nodes.length;parent++){
    const node=nodes[parent];
    if(node.children===undefined) continue;
    const children=list(node.children,`node_${parent}_children`);
    for(const [position,raw] of children.entries()){
      if(!Number.isInteger(raw)||Number(raw)<0||Number(raw)>=nodes.length){
        throw new Error(`world_forge_gltf_child_index_invalid:${parent}:${position}`);
      }
      const child=Number(raw);
      const prior=parentByChild.get(child);
      if(prior!==undefined&&prior!==parent){
        throw new Error(`world_forge_gltf_multiple_parents:${child}`);
      }
      parentByChild.set(child,parent);
    }
  }
  const state=new Uint8Array(nodes.length);
  for(let start=0;start<nodes.length;start++){
    if(state[start]===2) continue;
    const stack:Array<{index:number;exit:boolean}>=[{index:start,exit:false}];
    while(stack.length){
      const current=stack.pop()!;
      if(current.exit){
        state[current.index]=2;
        continue;
      }
      if(state[current.index]===1){
        throw new Error(`world_forge_gltf_node_cycle:${current.index}`);
      }
      if(state[current.index]===2) continue;
      state[current.index]=1;
      stack.push({index:current.index,exit:true});
      const children=nodes[current.index].children===undefined
        ? []
        : list(nodes[current.index].children,`node_${current.index}_children`);
      for(let index=children.length-1;index>=0;index--){
        stack.push({index:Number(children[index]),exit:false});
      }
    }
  }
  return parentByChild;
}

export function importGltfToWorldForge(
  source:Uint8Array|string,
  options:WorldForgeGltfImportOptions
):WorldForgeGltfImportResult{
  if(typeof options.sourceRef!=='string'||!options.sourceRef.trim()||options.sourceRef.length>512){
    throw new Error('world_forge_gltf_source_ref_invalid');
  }
  if(typeof options.license!=='string'||!options.license.trim()||options.license.length>256){
    throw new Error('world_forge_gltf_license_invalid');
  }

  const importOptions:GltfGeometryImportOptions={
    ...options,
    maxSourceBytes:options.maxSourceBytes??16*1024*1024,
    maxBufferBytes:options.maxBufferBytes??16*1024*1024,
    maxPrimitives:options.maxPrimitives??64,
    maxTotalVertices:options.maxTotalVertices??100000
  };
  if(importOptions.maxSourceBytes!>32*1024*1024||importOptions.maxBufferBytes!>32*1024*1024||
    importOptions.maxPrimitives!>64||importOptions.maxTotalVertices!>100000){
    throw new Error('world_forge_gltf_resource_limit_exceeded');
  }
  const decoded=decodeGltfSource(source,{
    maxSourceBytes:importOptions.maxSourceBytes,
    maxBufferBytes:importOptions.maxBufferBytes
  });
  const document=decoded.document as JsonObject;
  const rawNodes=document.nodes===undefined?[]:list(document.nodes,'nodes');
  if(rawNodes.length>4096) throw new Error('world_forge_gltf_node_count_exceeds_limit');
  const nodes=rawNodes.map((value,index)=>obj(value,`node_${index}`));
  const parentByChild=validateNodeGraph(nodes);
  const scenes=sceneRoots(document,nodes,parentByChild);
  const meshDefs=document.meshes===undefined?[]:list(document.meshes,'meshes');
  const materialDefs=document.materials===undefined?[]:list(document.materials,'materials');
  if(meshDefs.length>2048||materialDefs.length>2048) throw new Error('world_forge_gltf_definition_count_exceeds_limit');
  const imageDefs=document.images===undefined?[]:list(document.images,'images');
  const textureDefs=document.textures===undefined?[]:list(document.textures,'textures');
  const samplerDefs=document.samplers===undefined?[]:list(document.samplers,'samplers');
  if(imageDefs.length>2048||textureDefs.length>2048||samplerDefs.length>2048) throw new Error('world_forge_gltf_texture_definition_count_exceeds_limit');
  const geometryResult=importGltfGeometry(source,importOptions);

  const project=createEmptyWorldForgeProject({
    id:options.projectId??`gltf-${decoded.sourceDigest.slice(0,16)}`,
    title:options.title??options.sourceRef.split(/[\\/]/).pop()??'Imported glTF Scene'
  });
  const geometryByKey=new Map<string,string>();
  const assetById=new Map<string,WorldForgeAssetRef>();
  const recordByKey=new Map<string,GltfGeometryImportReceipt['geometries'][number]>();
  for(const record of geometryResult.receipt.geometries){
    const key=`${record.meshIndex}:${record.primitiveIndex}`;
    recordByKey.set(key,record);
  }
  for(const geometry of geometryResult.geometries){
    const record=geometryResult.receipt.geometries.find(item=>item.geometryId===geometry.id);
    if(!record) throw new Error('world_forge_gltf_geometry_receipt_mismatch');
    const assetId=`gltf-geometry-${record.geometryDigest.slice(0,24)}`;
    geometryByKey.set(`${record.meshIndex}:${record.primitiveIndex}`,assetId);
    assetById.set(assetId,{
      id:assetId,
      kind:'mesh',
      uri:`evercraft://world-forge/geometry/${record.geometryDigest}`,
      digest:record.geometryDigest,
      evidenceState:'unknown',
      rightsState:options.rightsState,
      sourceRefs:[options.sourceRef],
      metadata:{
        schema:'evercraft.world-engine.geometry.v1',
        worldEngineGeometry:geometry,
        sourceDigest:geometryResult.receipt.sourceDigest,
        geometryDigest:record.geometryDigest
      }
    });
  }
  project.assets.push(...assetById.values());

  project.materials.push(...materialDefs.map((raw,index)=>
    materialFromGltf(obj(raw,`material_${index}`),index,options.sourceRef)
  ));
  const materialIds=project.materials.map(material=>material.id);
  const textureUnsupportedFeatures=new Set<string>();
  const textureAssetCache=new Map<string,string>();
  const maxDecodedTextureBytes=options.maxDecodedTextureBytes??16*1024*1024;
  if(!Number.isSafeInteger(maxDecodedTextureBytes)||maxDecodedTextureBytes<1||maxDecodedTextureBytes>16*1024*1024){
    throw new Error('world_forge_gltf_decoded_texture_limit_invalid');
  }
  let totalDecodedTextureBytes=0;
  const usedTextureIndices=new Set<number>();

  const textureAssetFor=(textureIndex:number,colorSpace:'srgb'|'linear')=>{
    if(!Number.isInteger(textureIndex)||textureIndex<0||textureIndex>=textureDefs.length){
      throw new Error(`world_forge_gltf_texture_index_invalid:${textureIndex}`);
    }
    usedTextureIndices.add(textureIndex);
    const cacheKey=`${textureIndex}:${colorSpace}`;
    const cached=textureAssetCache.get(cacheKey);
    if(cached) return cached;
    const texture=obj(textureDefs[textureIndex],`texture_${textureIndex}`);
    if(texture.extensions&&Object.keys(obj(texture.extensions,`texture_${textureIndex}_extensions`)).length){
      textureUnsupportedFeatures.add(`texture_extensions_not_applied:${textureIndex}`);
      return undefined;
    }
    const imageIndex=Number(texture.source);
    if(!Number.isInteger(imageIndex)||imageIndex<0||imageIndex>=imageDefs.length){
      textureUnsupportedFeatures.add(`texture_image_source_invalid:${textureIndex}`);
      return undefined;
    }
    const image=obj(imageDefs[imageIndex],`image_${imageIndex}`);
    const embedded=embeddedImageBytes(image,{
      buffers:decoded.buffers,
      declaredLengths:decoded.declaredLengths,
      document
    },imageIndex);
    if(!embedded.bytes){
      textureUnsupportedFeatures.add(embedded.reason??`image_not_embedded:${imageIndex}`);
      return undefined;
    }
    if(embedded.mimeType!=='image/png'){
      textureUnsupportedFeatures.add(`image_mime_type_unsupported:${embedded.mimeType??'missing'}:${imageIndex}`);
      return undefined;
    }
    if(embedded.bytes.byteLength>8*1024*1024){
      throw new Error(`world_forge_gltf_image_compressed_size_exceeds_limit:${imageIndex}`);
    }
    const png=decodePng(embedded.bytes);
    if(totalDecodedTextureBytes+png.rgba.byteLength>maxDecodedTextureBytes){
      throw new Error('world_forge_gltf_total_decoded_texture_bytes_exceeds_limit');
    }
    totalDecodedTextureBytes+=png.rgba.byteLength;
    const sampler=samplerForTexture(texture,samplerDefs,textureIndex);
    const sourceImageDigest=crypto.createHash('sha256').update(embedded.bytes).digest('hex');
    const textureDigest=digest({
      sourceImageDigest,
      colorSpace,
      sampler,
      width:png.width,
      height:png.height,
      format:'rgba8unorm'
    });
    const assetId=`gltf-texture-${textureDigest.slice(0,24)}`;
    if(!project.assets.some(asset=>asset.id===assetId)){
      project.assets.push({
        id:assetId,
        kind:'texture',
        uri:`evercraft://world-forge/texture/${textureDigest}`,
        digest:textureDigest,
        evidenceState:'unknown',
        rightsState:options.rightsState,
        sourceRefs:[options.sourceRef],
        metadata:{
          schema:'evercraft.world-forge.texture.rgba8.v1',
          width:png.width,
          height:png.height,
          format:'rgba8unorm',
          colorSpace,
          sourceMimeType:'image/png',
          sourceImageDigest,
          rgba8Base64:png.rgba.toString('base64'),
          sampler,
          gltfImageIndex:imageIndex,
          gltfTextureIndex:textureIndex
        }
      });
    }
    textureAssetCache.set(cacheKey,assetId);
    return assetId;
  };

  const bindTexture=(material:WorldForgeMaterial,info:unknown,slot:'base_color'|'normal'|'roughness'|'metallic'|'emissive'|'occlusion',colorSpace:'srgb'|'linear',channel:'r'|'g'|'b'|'a'|'rgb'|'rgba',materialIndex:number)=>{
    if(info===undefined) return;
    const textureInfo=obj(info,`material_${materialIndex}_${slot}_texture`);
    if(textureInfo.extensions&&Object.keys(obj(textureInfo.extensions,`material_${materialIndex}_${slot}_extensions`)).length){
      textureUnsupportedFeatures.add(`texture_info_extensions_not_applied:${materialIndex}:${slot}`);
      return;
    }
    const texCoord=Number(textureInfo.texCoord??0);
    if(texCoord!==0){
      textureUnsupportedFeatures.add(`texture_texcoord_set_unsupported:${materialIndex}:${slot}:${texCoord}`);
      return;
    }
    const assetId=textureAssetFor(Number(textureInfo.index),colorSpace);
    if(assetId){
      const bindings=material.textureBindings??(material.textureBindings=[]);
      bindings.push({slot,assetId,channel});
    }
  };

  for(let materialIndex=0;materialIndex<materialDefs.length;materialIndex++){
    const raw=obj(materialDefs[materialIndex],`material_${materialIndex}`);
    const pbr=raw.pbrMetallicRoughness===undefined?{}:obj(raw.pbrMetallicRoughness,`material_${materialIndex}_pbr`);
    const material=project.materials[materialIndex];
    bindTexture(material,pbr.baseColorTexture,'base_color','srgb','rgba',materialIndex);
    bindTexture(material,pbr.metallicRoughnessTexture,'metallic','linear','b',materialIndex);
    bindTexture(material,pbr.metallicRoughnessTexture,'roughness','linear','g',materialIndex);
    bindTexture(material,raw.normalTexture,'normal','linear','rgb',materialIndex);
    bindTexture(material,raw.occlusionTexture,'occlusion','linear','r',materialIndex);
    bindTexture(material,raw.emissiveTexture,'emissive','srgb','rgb',materialIndex);
  }


  let sceneNodeCount=0;
  let meshInstanceCount=0;
  const usedMeshKeys=new Set<string>();

  const makeMeshChildren=(
    parentId:string,
    nodeIndex:number,
    meshIndex:number,
    nodeName:string
  )=>{
    if(meshIndex<0||meshIndex>=meshDefs.length){
      throw new Error(`world_forge_gltf_mesh_index_invalid:${meshIndex}`);
    }
    const mesh=obj(meshDefs[meshIndex],`mesh_${meshIndex}`);
    const primitives=list(mesh.primitives,`mesh_${meshIndex}_primitives`);
    for(let primitiveIndex=0;primitiveIndex<primitives.length;primitiveIndex++){
      obj(primitives[primitiveIndex],`mesh_${meshIndex}_primitive_${primitiveIndex}`);
      const key=`${meshIndex}:${primitiveIndex}`;
      const assetId=geometryByKey.get(key);
      if(!assetId) throw new Error(`world_forge_gltf_geometry_missing:${key}`);
      const record=recordByKey.get(key);
      const materialIndex=record?.materialIndex??null;
      if(meshInstanceCount>=20000) throw new Error('world_forge_gltf_mesh_instance_count_exceeds_limit');
      const id=`gltf-s${sceneIndexSafe(parentId)}-n${nodeIndex}-p${primitiveIndex}`;
      const materialId=materialIndex===null?undefined:materialIds[materialIndex];
      if(materialIndex!==null&&!materialId){
        throw new Error(`world_forge_gltf_material_index_invalid:${materialIndex}`);
      }
      project.nodes.push({
        id,
        name:`${nodeName} / ${typeof mesh.name==='string'?mesh.name:`Mesh ${meshIndex+1}`} ${primitiveIndex+1}`,
        kind:'mesh',
        parentId,
        transform:identityWorldForgeTransform(),
        geometry:{kind:'asset',assetId},
        ...(materialId?{materialIds:[materialId]}:{}),
        sourceRefs:[options.sourceRef],
        tags:['gltf-import','interchange'],
        metadata:{
          gltfMeshIndex:meshIndex,
          gltfPrimitiveIndex:primitiveIndex,
          gltfSourceNodeIndex:nodeIndex,
          geometryDigest:record?.geometryDigest??null
        }
      });
      meshInstanceCount++;
      usedMeshKeys.add(key);
    }
  };

  const sceneNodeId=(sceneIndex:number,nodeIndex:number)=>`gltf-scene-${sceneIndex}-node-${nodeIndex}`;
  function sceneIndexSafe(parentId:string){
    const match=parentId.match(/^gltf-scene-(\d+)-node-/);
    if(match) return Number(match[1]);
    const root=parentId.match(/^gltf-scene-root-(\d+)$/);
    return root?Number(root[1]):0;
  }

  for(let sceneIndex=0;sceneIndex<scenes.length;sceneIndex++){
    const scene=scenes[sceneIndex];
    const rootId=`gltf-scene-root-${sceneIndex}`;
    project.nodes.push({
      id:rootId,
      name:scene.name,
      kind:'empty',
      transform:identityWorldForgeTransform(),
      sourceRefs:[options.sourceRef],
      tags:['gltf-import','scene-root'],
      metadata:{gltfSceneIndex:sceneIndex}
    });
    const visitedSceneNodes=new Set<number>();
    const stack:Array<{nodeIndex:number;parentId:string}>=scene.roots
      .slice()
      .reverse()
      .map(nodeIndex=>({nodeIndex,parentId:rootId}));
    while(stack.length){
      const {nodeIndex,parentId}=stack.pop()!;
      if(visitedSceneNodes.has(nodeIndex)){
        throw new Error(`world_forge_gltf_duplicate_scene_node_reference:${sceneIndex}:${nodeIndex}`);
      }
      visitedSceneNodes.add(nodeIndex);
      const sourceNode=nodes[nodeIndex];
      if(!sourceNode) throw new Error(`world_forge_gltf_scene_node_missing:${nodeIndex}`);
      const id=sceneNodeId(sceneIndex,nodeIndex);
      const name=typeof sourceNode.name==='string'&&sourceNode.name.trim()?sourceNode.name:`Node ${nodeIndex+1}`;
      project.nodes.push({
        id,
        name,
        kind:'empty',
        parentId,
        transform:nodeTransform(sourceNode),
        sourceRefs:[options.sourceRef],
        tags:['gltf-import','scene-node'],
        metadata:{
          gltfSceneIndex:sceneIndex,
          gltfNodeIndex:nodeIndex,
          ...(sourceNode.mesh!==undefined?{gltfMeshIndex:sourceNode.mesh}:{})
        }
      });
      sceneNodeCount++;
      if(sceneNodeCount>20000) throw new Error('world_forge_gltf_scene_instance_count_exceeds_limit');
      if(sourceNode.mesh!==undefined){
        if(!Number.isInteger(sourceNode.mesh)||sourceNode.mesh<0){
          throw new Error(`world_forge_gltf_node_mesh_invalid:${nodeIndex}`);
        }
        makeMeshChildren(id,nodeIndex,Number(sourceNode.mesh),name);
        if(meshInstanceCount>20000) throw new Error('world_forge_gltf_mesh_instance_count_exceeds_limit');
      }
      const children=sourceNode.children===undefined?[]:list(sourceNode.children,`node_${nodeIndex}_children`);
      for(let childIndex=children.length-1;childIndex>=0;childIndex--){
        stack.push({nodeIndex:Number(children[childIndex]),parentId:id});
      }
    }
  }
  if(nodes.length===0){
    for(let meshIndex=0;meshIndex<meshDefs.length;meshIndex++){
      const mesh=obj(meshDefs[meshIndex],`mesh_${meshIndex}`);
      const rootId=`gltf-uninstanced-mesh-${meshIndex}`;
      project.nodes.push({
        id:rootId,
        name:typeof mesh.name==='string'?mesh.name:`Mesh ${meshIndex+1}`,
        kind:'empty',
        transform:identityWorldForgeTransform(),
        sourceRefs:[options.sourceRef],
        tags:['gltf-import','uninstanced-mesh']
      });
      makeMeshChildren(rootId,meshIndex,meshIndex,typeof mesh.name==='string'?mesh.name:`Mesh ${meshIndex+1}`);
    }
  }

  const unsupportedFeatures:string[]=[];
  if(Array.isArray(document.animations)&&document.animations.length) unsupportedFeatures.push('animations_not_imported');
  if(Array.isArray(document.skins)&&document.skins.length) unsupportedFeatures.push('skins_not_imported');
  if(imageDefs.length&&textureDefs.length===0) unsupportedFeatures.push('unreferenced_images_not_imported');
  if(textureDefs.length&&usedTextureIndices.size<textureDefs.length) unsupportedFeatures.push('unreferenced_texture_definitions_not_imported');
  unsupportedFeatures.push(...[...textureUnsupportedFeatures]);
  if(Array.isArray(document.extensionsUsed)&&document.extensionsUsed.length){
    unsupportedFeatures.push(`extensions_not_applied:${document.extensionsUsed.map(String).sort().join(',')}`);
  }
  if(Array.isArray(document.cameras)&&document.cameras.length) unsupportedFeatures.push('gltf_cameras_not_imported');
  if(Array.isArray(document.meshes)){
    const unreferenced=meshDefs.map((_,index)=>index).filter(index=>
      ![...usedMeshKeys].some(key=>Number(key.split(':')[0])===index)
    );
    if(unreferenced.length&&nodes.length) unsupportedFeatures.push(`uninstanced_meshes_not_represented:${unreferenced.join(',')}`);
  }

  project.metadata={
    ...(project.metadata??{}),
    gltfImport:{
      schema:'evercraft.fallen.world-forge-gltf-import.v1',
      sourceRef:options.sourceRef,
      sourceFormat:decoded.sourceFormat,
      sourceDigest:decoded.sourceDigest,
      rightsState:options.rightsState,
      license:options.license,
      geometryReceiptDigest:geometryResult.receipt.digest
    }
  };

  const validation=validateWorldForgeProject(project);
  if(validation.status!=='accepted'){
    throw new Error(`world_forge_gltf_project_invalid:${validation.errors.join('|')}`);
  }
  const core:Omit<WorldForgeGltfImportReceipt,'digest'>={
    schema:'evercraft.fallen.world-forge-gltf-import.v1',
    sourceRef:options.sourceRef,
    sourceFormat:decoded.sourceFormat,
    sourceDigest:decoded.sourceDigest,
    rightsState:options.rightsState,
    license:options.license,
    attribution:options.attribution??null,
    geometryReceiptDigest:geometryResult.receipt.digest,
    projectDigest:worldForgeDigest(project),
    sceneCount:scenes.length,
    sceneNodeCount,
    meshInstanceCount,
    primitiveAssetCount:assetById.size,
    materialCount:project.materials.length,
    unsupportedFeatures:[...new Set(unsupportedFeatures)].sort()
  };
  const receipt={...core,digest:digest(core)};
  return {project,receipt,validation};
}
