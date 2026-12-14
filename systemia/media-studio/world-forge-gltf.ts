import crypto from 'node:crypto';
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
  const metallic=pbr.metallicFactor===undefined?1:Number(pbr.metallicFactor);
  const roughness=pbr.roughnessFactor===undefined?1:Number(pbr.roughnessFactor);
  const emissive=value.emissiveFactor===undefined
    ? undefined
    : numberArray(value.emissiveFactor,3,`material_${index}_emissive`);
  if(!Number.isFinite(metallic)||metallic<0||metallic>1||
    !Number.isFinite(roughness)||roughness<0||roughness>1){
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
  const visiting=new Set<number>();
  const visited=new Set<number>();
  const visit=(index:number)=>{
    if(visiting.has(index)) throw new Error(`world_forge_gltf_node_cycle:${index}`);
    if(visited.has(index)) return;
    visiting.add(index);
    const children=nodes[index].children===undefined?[]:list(nodes[index].children,`node_${index}_children`);
    for(const child of children) visit(Number(child));
    visiting.delete(index);
    visited.add(index);
  };
  for(let index=0;index<nodes.length;index++) visit(index);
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

  const geometryResult=importGltfGeometry(source,options);
  const decoded=decodeGltfSource(source,{
    maxSourceBytes:options.maxSourceBytes,
    maxBufferBytes:options.maxBufferBytes
  });
  const document=decoded.document as JsonObject;
  const rawNodes=document.nodes===undefined?[]:list(document.nodes,'nodes');
  const nodes=rawNodes.map((value,index)=>obj(value,`node_${index}`));
  const parentByChild=validateNodeGraph(nodes);
  const scenes=sceneRoots(document,nodes,parentByChild);
  const meshDefs=document.meshes===undefined?[]:list(document.meshes,'meshes');
  const materialDefs=document.materials===undefined?[]:list(document.materials,'materials');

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
      const primitive=obj(primitives[primitiveIndex],`mesh_${meshIndex}_primitive_${primitiveIndex}`);
      const key=`${meshIndex}:${primitiveIndex}`;
      const assetId=geometryByKey.get(key);
      if(!assetId) throw new Error(`world_forge_gltf_geometry_missing:${key}`);
      const record=recordByKey.get(key);
      const materialIndex=record?.materialIndex??null;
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

  const visitNode=(
    sceneIndex:number,
    nodeIndex:number,
    parentId:string,
    visiting:Set<number>
  )=>{
    if(visiting.has(nodeIndex)) throw new Error(`world_forge_gltf_scene_cycle:${sceneIndex}:${nodeIndex}`);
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
    if(sourceNode.mesh!==undefined){
      if(!Number.isInteger(sourceNode.mesh)||sourceNode.mesh<0){
        throw new Error(`world_forge_gltf_node_mesh_invalid:${nodeIndex}`);
      }
      makeMeshChildren(id,nodeIndex,Number(sourceNode.mesh),name);
    }
    visiting.add(nodeIndex);
    const children=sourceNode.children===undefined?[]:list(sourceNode.children,`node_${nodeIndex}_children`);
    for(const child of children){
      visitNode(sceneIndex,Number(child),id,visiting);
    }
    visiting.delete(nodeIndex);
  };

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
    for(const nodeIndex of scene.roots){
      visitNode(sceneIndex,nodeIndex,rootId,new Set());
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
  if(Array.isArray(document.images)&&document.images.length) unsupportedFeatures.push('images_and_textures_not_decoded');
  if(Array.isArray(document.textures)&&document.textures.length) unsupportedFeatures.push('texture_bindings_not_materialized');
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
