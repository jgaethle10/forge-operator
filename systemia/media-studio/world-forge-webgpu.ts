import crypto from 'node:crypto';
import { Buffer } from 'node:buffer';
import {
  compileVisualFrame,
  initializeCameraRuntime,
  validateVisualScene,
  type MaterialDefinition,
  type VisualSceneDefinition,
  type LightComponent,
} from '../world-engine/visual.js';
import type { WorldEntity, TransformComponent } from '../world-engine/engine.js';
import {
  compileWebGpuRenderPlan,
  type GeometryAsset,
  type WebGpuRenderPlan,
} from '../world-engine/webgpu.js';
import {
  normalizeTextureSampler,
  type TextureAsset,
  type TextureSamplerDefinition,
} from '../world-engine/texture.js';
import {
  validateWorldForgeProject,
  worldForgeDigest,
  type WorldForgeAssetRef,
  type WorldForgeMaterial,
  type WorldForgeNode,
  type WorldForgeProject,
} from './world-forge.js';
import { worldWorldForgeMatrix } from './world-forge-transform.js';

export interface WorldForgeWebGpuCompileReceipt {
  schema:'evercraft.fallen.world-forge-webgpu-compile-receipt.v1';
  projectId:string;
  projectVersion:number;
  projectDigest:string;
  visualFrameDigest:string;
  renderPlanDigest:string;
  meshInstanceCount:number;
  geometryCount:number;
  materialCount:number;
  textureCount:number;
  warnings:string[];
  boundaries:{
    productionRenderAuthorityGranted:false;
    publicationAuthorityGranted:false;
    paidGenerationAuthorityGranted:false;
  };
  digest:string;
}

export interface WorldForgeWebGpuCompileResult {
  schema:'evercraft.fallen.world-forge-webgpu-compile.v1';
  visualFrameDigest:string;
  renderPlan:WebGpuRenderPlan;
  geometries:GeometryAsset[];
  textures:TextureAsset[];
  receipt:WorldForgeWebGpuCompileReceipt;
}

type Vec3={x:number;y:number;z:number};
type Matrix4=ArrayLike<number>;
type Sampler=ReturnType<typeof normalizeTextureSampler>;
type SourceTexture={texture:TextureAsset;sampler:Sampler;colorSpace:'srgb'|'linear'};

function stable(value:unknown):unknown{
  if(Array.isArray(value)) return value.map(stable);
  if(value&&typeof value==='object'){
    return Object.fromEntries(Object.entries(value as Record<string,unknown>)
      .sort(([a],[b])=>a.localeCompare(b))
      .map(([key,item])=>[key,stable(item)]));
  }
  return value;
}

function digest(value:unknown){
  return crypto.createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
}

function clamp(value:number,min:number,max:number){
  return Math.max(min,Math.min(max,value));
}

function vectorLength(value:Vec3){
  return Math.hypot(value.x,value.y,value.z);
}

function dot(a:Vec3,b:Vec3){
  return a.x*b.x+a.y*b.y+a.z*b.z;
}

function cross(a:Vec3,b:Vec3):Vec3{
  return {
    x:a.y*b.z-a.z*b.y,
    y:a.z*b.x-a.x*b.z,
    z:a.x*b.y-a.y*b.x,
  };
}

function multiply(value:Vec3,scale:number):Vec3{
  return {x:value.x*scale,y:value.y*scale,z:value.z*scale};
}

function subtract(a:Vec3,b:Vec3):Vec3{
  return {x:a.x-b.x,y:a.y-b.y,z:a.z-b.z};
}

function decomposeWorldMatrix(matrix:Matrix4,label:string):TransformComponent{
  if(matrix.length!==16||![...Array.from({length:16},(_,i)=>matrix[i])].every(Number.isFinite)){
    throw new Error(`world_forge_webgpu_transform_matrix_invalid:${label}`);
  }
  if(Math.abs(Number(matrix[3]))>1e-5||Math.abs(Number(matrix[7]))>1e-5||
    Math.abs(Number(matrix[11]))>1e-5||Math.abs(Number(matrix[15])-1)>1e-5){
    throw new Error(`world_forge_webgpu_transform_not_affine:${label}`);
  }

  const columns:Vec3[]=[
    {x:Number(matrix[0]),y:Number(matrix[1]),z:Number(matrix[2])},
    {x:Number(matrix[4]),y:Number(matrix[5]),z:Number(matrix[6])},
    {x:Number(matrix[8]),y:Number(matrix[9]),z:Number(matrix[10])},
  ];
  const scales=columns.map(vectorLength);
  if(scales.some(value=>!Number.isFinite(value)||value<=1e-9)){
    throw new Error(`world_forge_webgpu_transform_scale_invalid:${label}`);
  }
  let axes=columns.map((column,index)=>multiply(column,1/scales[index]));
  if(dot(axes[0],cross(axes[1],axes[2]))<0){
    scales[0]*=-1;
    axes[0]=multiply(axes[0],-1);
  }
  if(Math.abs(dot(axes[0],axes[1]))>1e-4||
    Math.abs(dot(axes[0],axes[2]))>1e-4||
    Math.abs(dot(axes[1],axes[2]))>1e-4){
    throw new Error(`world_forge_webgpu_transform_shear_unsupported:${label}`);
  }

  const m00=axes[0].x,m10=axes[0].y,m20=axes[0].z;
  const m11=axes[1].y,m21=axes[1].z;
  const m12=axes[2].y,m22=axes[2].z;
  const y=Math.asin(clamp(-m20,-1,1));
  const cosine=Math.cos(y);
  const x=Math.abs(cosine)>1e-6?Math.atan2(m21,m22):0;
  const z=Math.abs(cosine)>1e-6
    ? Math.atan2(m10,m00)
    : Math.atan2(-axes[1].x,m11);

  return {
    position:{x:Number(matrix[12]),y:Number(matrix[13]),z:Number(matrix[14])},
    rotationDeg:{x:x*180/Math.PI,y:y*180/Math.PI,z:z*180/Math.PI},
    scale:{x:scales[0],y:scales[1],z:scales[2]},
  };
}

function visibleInHierarchy(node:WorldForgeNode,byId:Map<string,WorldForgeNode>){
  const seen=new Set<string>();
  let current:WorldForgeNode|undefined=node;
  while(current){
    if(seen.has(current.id)) throw new Error(`world_forge_webgpu_hierarchy_cycle:${current.id}`);
    seen.add(current.id);
    if(current.visible===false) return false;
    current=current.parentId?byId.get(current.parentId):undefined;
  }
  return true;
}

function textureChannel(channel:WorldForgeMaterial['textureBindings'] extends Array<infer T>|undefined ? T extends {channel?:infer C}?C:never : never, fallback:'r'|'g'|'b'|'a'){
  const value=channel??fallback;
  const index:Record<string,number>={r:0,g:1,b:2,a:3};
  if(typeof value!=='string'||index[value]===undefined){
    throw new Error(`world_forge_webgpu_texture_channel_unsupported:${String(value)}`);
  }
  return index[value];
}

function samplerForAsset(asset:WorldForgeAssetRef):Sampler{
  const metadata=asset.metadata??{};
  const raw=metadata.sampler as Record<string,unknown>|undefined;
  if(!raw) return normalizeTextureSampler(undefined);
  if(raw.mipmapFilter!==undefined&&raw.mipmapFilter!=='none'){
    throw new Error(`world_forge_webgpu_mipmap_filter_unsupported:${asset.id}`);
  }
  const address=(value:unknown,label:string)=>{
    if(value==='repeat') return 'repeat' as const;
    if(value==='clamp-to-edge') return 'clamp-to-edge' as const;
    if(value==='mirrored-repeat') return 'mirror-repeat' as const;
    throw new Error(`world_forge_webgpu_sampler_address_invalid:${asset.id}:${label}`);
  };
  const filter=(value:unknown,label:string)=>{
    if(value==='nearest'||value==='linear') return value;
    throw new Error(`world_forge_webgpu_sampler_filter_invalid:${asset.id}:${label}`);
  };
  return normalizeTextureSampler({
    addressModeU:address(raw.wrapS??'repeat','wrapS'),
    addressModeV:address(raw.wrapT??'repeat','wrapT'),
    magFilter:filter(raw.magFilter??'linear','magFilter'),
    minFilter:filter(raw.minFilter??'linear','minFilter'),
  } satisfies TextureSamplerDefinition);
}

function sourceTexture(
  asset:WorldForgeAssetRef,
  expectedColorSpace:'srgb'|'linear'
):SourceTexture{
  if(asset.kind!=='texture') throw new Error(`world_forge_webgpu_asset_not_texture:${asset.id}`);
  if(asset.rightsState==='restricted') throw new Error(`world_forge_webgpu_restricted_asset_blocked:${asset.id}`);
  const metadata=asset.metadata??{};
  const width=Number(metadata.width);
  const height=Number(metadata.height);
  const colorSpace=metadata.colorSpace;
  if(!Number.isInteger(width)||width<1||!Number.isInteger(height)||height<1||
    (colorSpace!=='srgb'&&colorSpace!=='linear')||colorSpace!==expectedColorSpace){
    throw new Error(`world_forge_webgpu_texture_metadata_invalid:${asset.id}`);
  }
  const encoded=metadata.rgba8Base64;
  if(typeof encoded!=='string'||encoded.length===0){
    throw new Error(`world_forge_webgpu_texture_pixels_missing:${asset.id}`);
  }
  const bytes=Buffer.from(encoded,'base64');
  if(bytes.byteLength!==width*height*4||bytes.toString('base64')!==encoded){
    throw new Error(`world_forge_webgpu_texture_pixels_invalid:${asset.id}`);
  }
  return {
    texture:{
      schema:'evercraft.world-engine.texture.v1',
      id:asset.id,
      width,
      height,
      format:colorSpace==='srgb'?'rgba8unorm-srgb':'rgba8unorm',
      data:Array.from(bytes),
    },
    sampler:samplerForAsset(asset),
    colorSpace,
  };
}

function sameSampler(a:Sampler,b:Sampler){
  return JSON.stringify(a)===JSON.stringify(b);
}

function uniqueBinding(material:WorldForgeMaterial,slot:NonNullable<WorldForgeMaterial['textureBindings']>[number]['slot']){
  const matches=(material.textureBindings??[]).filter(binding=>binding.slot===slot);
  if(matches.length>1) throw new Error(`world_forge_webgpu_duplicate_texture_binding:${material.id}:${slot}`);
  return matches[0];
}

function combineChannelTextures(input:{
  id:string;
  sources:Array<{source:SourceTexture;targetChannel:number;sourceChannel:number}>;
  defaultSampler?:Sampler;
}):{texture:TextureAsset;sampler:Sampler}|null{
  if(!input.sources.length) return null;
  const first=input.sources[0].source;
  for(const item of input.sources.slice(1)){
    if(item.source.texture.width!==first.texture.width||item.source.texture.height!==first.texture.height){
      throw new Error(`world_forge_webgpu_texture_dimensions_mismatch:${input.id}`);
    }
    if(!sameSampler(item.source.sampler,first.sampler)){
      throw new Error(`world_forge_webgpu_texture_sampler_mismatch:${input.id}`);
    }
  }
  const pixelCount=first.texture.width*first.texture.height;
  const data=new Array<number>(pixelCount*4).fill(255);
  for(const item of input.sources){
    for(let pixel=0;pixel<pixelCount;pixel++){
      data[pixel*4+item.targetChannel]=item.source.texture.data[pixel*4+item.sourceChannel];
    }
  }
  return {
    texture:{
      schema:'evercraft.world-engine.texture.v1',
      id:input.id,
      width:first.texture.width,
      height:first.texture.height,
      format:'rgba8unorm',
      data,
    },
    sampler:input.defaultSampler??first.sampler,
  };
}

function convertMaterial(
  material:WorldForgeMaterial,
  assetById:Map<string,WorldForgeAssetRef>,
  textureById:Map<string,TextureAsset>
):MaterialDefinition{
  const bindings=material.textureBindings??[];
  const unsupported=bindings.find(binding=>binding.slot==='opacity');
  if(unsupported) throw new Error(`world_forge_webgpu_opacity_binding_requires_material_merge:${material.id}`);

  const baseBinding=uniqueBinding(material,'base_color');
  const normalBinding=uniqueBinding(material,'normal');
  const emissiveBinding=uniqueBinding(material,'emissive');
  const roughnessBinding=uniqueBinding(material,'roughness');
  const metallicBinding=uniqueBinding(material,'metallic');
  const occlusionBinding=uniqueBinding(material,'occlusion');

  const samplers:Sampler[]=[];
  const load=(binding:typeof baseBinding,colorSpace:'srgb'|'linear')=>{
    if(!binding) return null;
    const asset=assetById.get(binding.assetId);
    if(!asset) throw new Error(`world_forge_webgpu_texture_asset_missing:${material.id}:${binding.assetId}`);
    const source=sourceTexture(asset,colorSpace);
    samplers.push(source.sampler);
    textureById.set(source.texture.id,source.texture);
    return source;
  };

  const baseSource=load(baseBinding,'srgb');
  const normalSource=load(normalBinding,'linear');
  const emissiveSource=load(emissiveBinding,'srgb');
  const ormSources:Array<{source:SourceTexture;targetChannel:number;sourceChannel:number}>=[];
  if(occlusionBinding){
    const source=load(occlusionBinding,'linear')!;
    ormSources.push({source,targetChannel:0,sourceChannel:textureChannel(occlusionBinding.channel,'r')});
  }
  if(roughnessBinding){
    const source=load(roughnessBinding,'linear')!;
    ormSources.push({source,targetChannel:1,sourceChannel:textureChannel(roughnessBinding.channel,'g')});
  }
  if(metallicBinding){
    const source=load(metallicBinding,'linear')!;
    ormSources.push({source,targetChannel:2,sourceChannel:textureChannel(metallicBinding.channel,'b')});
  }
  let ormId:string|undefined;
  if(ormSources.length){
    const id=`gltf-orm-${digest(ormSources.map(item=>({id:item.source.texture.id,target:item.targetChannel,source:item.sourceChannel})).sort((a,b)=>a.target-b.target)).slice(0,24)}`;
    const combined=combineChannelTextures({id,sources:ormSources});
    if(!combined) throw new Error('world_forge_webgpu_orm_combine_failed');
    textureById.set(id,combined.texture);
    ormId=id;
    samplers.push(combined.sampler);
  }

  if(samplers.some(sampler=>!sameSampler(sampler,samplers[0]))){
    throw new Error(`world_forge_webgpu_material_sampler_mismatch:${material.id}`);
  }
  const sampler=samplers[0];

  return {
    id:material.id,
    model:'pbr',
    baseColor:{r:material.baseColor[0],g:material.baseColor[1],b:material.baseColor[2],a:material.baseColor[3]},
    metallic:material.metallic,
    roughness:material.roughness,
    ...(material.emissive?{emissive:{r:material.emissive[0],g:material.emissive[1],b:material.emissive[2]}}:{}),
    emissiveIntensity:material.emissive?1:0,
    alphaMode:(material.alphaMode??'OPAQUE').toLowerCase() as 'opaque'|'mask'|'blend',
    alphaCutoff:material.alphaCutoff,
    doubleSided:material.doubleSided,
    ...(sampler?{sampler}:{}),
    textureRefs:{
      ...(baseSource?{baseColor:baseSource.texture.id}:{}),
      ...(normalSource?{normal:normalSource.texture.id}:{}),
      ...(emissiveSource?{emissive:emissiveSource.texture.id}:{}),
      ...(ormId?{orm:ormId}:{}),
    },
  };
}

function convertLight(node:WorldForgeNode):LightComponent{
  const light=node.light;
  if(!light) throw new Error(`world_forge_webgpu_light_missing:${node.id}`);
  if(light.type==='area') throw new Error(`world_forge_webgpu_area_light_unsupported:${node.id}`);
  const color={r:light.color[0],g:light.color[1],b:light.color[2]};
  if(light.type==='sun'){
    return {type:'directional',color,intensity:light.intensity,castsShadow:light.castShadows};
  }
  if(light.type==='point'){
    return {type:'point',color,intensity:light.intensity,range:light.range??10,castsShadow:light.castShadows};
  }
  return {
    type:'spot',
    color,
    intensity:light.intensity,
    range:light.range??10,
    innerConeDeg:(light.coneDeg??30)*.8,
    outerConeDeg:light.coneDeg??30,
    castsShadow:light.castShadows,
  };
}

function cameraEntity(node:WorldForgeNode,project:WorldForgeProject,viewport:{width:number;height:number}):WorldEntity{
  if(!node.camera) throw new Error(`world_forge_webgpu_camera_missing:${node.id}`);
  const camera=node.camera;
  const sensorWidth=camera.sensorWidthMm??36;
  const focalLength=camera.focalLengthMm??50;
  const sensorHeight=sensorWidth*viewport.height/viewport.width;
  const projection=camera.projection==='orthographic'
    ? {type:'orthographic' as const,orthoHeight:camera.orthoScale??10}
    : {type:'perspective' as const,fovYDeg:2*Math.atan(sensorHeight/(2*focalLength))*180/Math.PI};
  return {
    id:node.id,
    name:node.name,
    transform:decomposeWorldMatrix(worldWorldForgeMatrix(project.nodes,node.id),node.id),
    camera:{
      projection,
      near:camera.near??.01,
      far:camera.far??10000,
      exposure:1,
    },
  };
}

function compileReceipt(core:Omit<WorldForgeWebGpuCompileReceipt,'digest'>):WorldForgeWebGpuCompileReceipt{
  return {...core,digest:digest(core)};
}

export function compileWorldForgeWebGpuRenderPlan(input:{
  project:WorldForgeProject;
  viewport:{width:number;height:number};
}):WorldForgeWebGpuCompileResult{
  const {project,viewport}=input;
  if(!Number.isInteger(viewport.width)||viewport.width<1||viewport.width>8192||
    !Number.isInteger(viewport.height)||viewport.height<1||viewport.height>8192){
    throw new Error('world_forge_webgpu_viewport_invalid');
  }
  const validation=validateWorldForgeProject(project);
  if(validation.status!=='accepted'){
    throw new Error(`world_forge_webgpu_project_invalid:${validation.errors.join('|')}`);
  }
  const byId=new Map(project.nodes.map(node=>[node.id,node]));
  const cameraId=project.activeCameraNodeId??project.renderIntents[0]?.cameraNodeId;
  const camera= cameraId?byId.get(cameraId):undefined;
  if(!camera||camera.kind!=='camera'){
    throw new Error('world_forge_webgpu_active_camera_missing');
  }

  const assetById=new Map(project.assets.map(asset=>[asset.id,asset]));
  const textureById=new Map<string,TextureAsset>();
  const materialById=new Map(project.materials.map(material=>[material.id,material]));
  const worldMaterials=new Map<string,MaterialDefinition>();
  const geometries=new Map<string,GeometryAsset>();
  const entities:WorldEntity[]=[cameraEntity(camera,project,viewport)];
  const warnings:string[]=[];
  const defaultMaterial:MaterialDefinition={
    id:'worldforge-default-pbr',
    model:'pbr',
    baseColor:{r:.72,g:.74,b:.78,a:1},
    metallic:0,
    roughness:.82,
  };
  let meshInstanceCount=0;

  for(const node of project.nodes){
    if(node.kind==='camera') continue;
    if(node.kind==='light'){
      if(!node.visible||!visibleInHierarchy(node,byId)) continue;
      entities.push({
        id:node.id,
        name:node.name,
        transform:decomposeWorldMatrix(worldWorldForgeMatrix(project.nodes,node.id),node.id),
        light:convertLight(node),
      });
      continue;
    }
    if(node.kind!=='mesh'||!node.geometry||!visibleInHierarchy(node,byId)) continue;
    if(node.geometry.kind!=='asset'){
      throw new Error(`world_forge_webgpu_geometry_kind_unsupported:${node.id}:${node.geometry.kind}`);
    }
    const asset=assetById.get(node.geometry.assetId);
    if(!asset||asset.kind!=='mesh') throw new Error(`world_forge_webgpu_geometry_asset_missing:${node.id}`);
    if(asset.rightsState==='restricted') throw new Error(`world_forge_webgpu_restricted_asset_blocked:${asset.id}`);
    const raw=asset.metadata?.worldEngineGeometry as GeometryAsset|undefined;
    if(!raw||raw.schema!=='evercraft.world-engine.geometry.v1'){
      throw new Error(`world_forge_webgpu_geometry_payload_missing:${asset.id}`);
    }
    geometries.set(raw.id,raw);

    const materialIds=node.materialIds??[];
    if(materialIds.length>1) throw new Error(`world_forge_webgpu_multi_material_node_unsupported:${node.id}`);
    const materialId=materialIds[0];
    const sourceMaterial=materialId?materialById.get(materialId):undefined;
    if(materialId&&!sourceMaterial) throw new Error(`world_forge_webgpu_material_missing:${node.id}:${materialId}`);
    const converted=sourceMaterial
      ? (worldMaterials.get(sourceMaterial.id)??convertMaterial(sourceMaterial,assetById,textureById))
      : defaultMaterial;
    worldMaterials.set(converted.id,converted);
    entities.push({
      id:node.id,
      name:node.name,
      transform:decomposeWorldMatrix(worldWorldForgeMatrix(project.nodes,node.id),node.id),
      renderable:{
        geometryRef:raw.id,
        materialId:converted.id,
        visible:true,
      },
    });
    meshInstanceCount++;
  }

  const materials=[...worldMaterials.values()].sort((a,b)=>a.id.localeCompare(b.id));
  const scene:VisualSceneDefinition={
    schema:'evercraft.world-engine.visual-scene.v1',
    materials,
    initialCameraEntityId:camera.id,
    clearColor:{r:.018,g:.024,b:.04},
  };
  validateVisualScene(scene,entities);
  const visualFrame=compileVisualFrame(
    project.id,
    0,
    0,
    scene,
    entities,
    initializeCameraRuntime(scene),
    entities.map(entity=>entity.id),
  );
  const renderPlan=compileWebGpuRenderPlan(
    visualFrame,
    [...geometries.values()].sort((a,b)=>a.id.localeCompare(b.id)),
    viewport,
    [...textureById.values()].sort((a,b)=>a.id.localeCompare(b.id)),
  );

  for(const asset of project.assets){
    if(asset.rightsState==='unknown'&&asset.kind==='mesh') warnings.push(`mesh_rights_unknown:${asset.id}`);
    if(asset.rightsState==='unknown'&&asset.kind==='texture') warnings.push(`texture_rights_unknown:${asset.id}`);
  }
  if(project.animations.length) warnings.push('world_forge_animations_not_evaluated');
  if(project.simulations.length) warnings.push('world_forge_simulations_not_evaluated');

  const receipt=compileReceipt({
    schema:'evercraft.fallen.world-forge-webgpu-compile-receipt.v1',
    projectId:project.id,
    projectVersion:project.version,
    projectDigest:worldForgeDigest(project),
    visualFrameDigest:visualFrame.digest,
    renderPlanDigest:renderPlan.digest,
    meshInstanceCount,
    geometryCount:geometries.size,
    materialCount:materials.length,
    textureCount:textureById.size,
    warnings:[...new Set(warnings)].sort(),
    boundaries:{
      productionRenderAuthorityGranted:false,
      publicationAuthorityGranted:false,
      paidGenerationAuthorityGranted:false,
    },
  });
  return {
    schema:'evercraft.fallen.world-forge-webgpu-compile.v1',
    visualFrameDigest:visualFrame.digest,
    renderPlan,
    geometries:[...geometries.values()].sort((a,b)=>a.id.localeCompare(b.id)),
    textures:[...textureById.values()].sort((a,b)=>a.id.localeCompare(b.id)),
    receipt,
  };
}
