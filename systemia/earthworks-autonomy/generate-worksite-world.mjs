#!/usr/bin/env node
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildMaterialLoop,ROUTES} from './material-loop.mjs';
import {buildWorksiteRecipe,routeToWorld,terrainAt} from './worksite-scene.mjs';
import {EvercraftWorldRuntime,replayWorld,worldDefinitionDigest} from '../world-engine/engine.ts';
import {compileVisualFrame} from '../world-engine/visual.ts';

const EXCAVATOR={id:'excavator',file:'excavator.glb',bytes:2690764,sha256:'069bbccfe0941d1b997bdd73711c8750d78efa61ab17c650f6f3dfe22fd889cd',sourceRef:'https://tevy.dev/models/excavator/v1/lod0.glb',declaredLicense:'CC0-1.0 publisher-declared; independent rights review pending'};
const TRUCK={id:'dump-truck',file:'material-loop-assets/dump-truck.glb',bytes:2753508,sha256:'6c9e14cda21fdc76bb42deda7d929736a814ec89bfb5cc2d07d2ea3edf8787d1',sourceRef:'https://tevy.dev/models/dump-truck/v1/lod0.glb',declaredLicense:'CC0-1.0 publisher-declared; independent rights review pending'};
const sha=b=>createHash('sha256').update(b).digest('hex');
function args(argv){
 const out={};for(let i=0;i<argv.length;i++){const k=argv[i];if(k==='--assets'||k==='--terrain-assets'||k==='--out'||k==='--seed'){if(!argv[i+1])throw Error('missing value for '+k);out[k==='--terrain-assets'?'terrainAssets':k.slice(2)]=argv[++i];}else throw Error('unknown argument '+k);}
 if(!out.assets||!out.out)throw Error('usage: --assets <machinery-preview-dir> [--terrain-assets <verified-material-dir>] --out <new-private-output-dir> [--seed integer]');
 out.seed=out.seed===undefined?20261213:Number(out.seed);if(!Number.isInteger(out.seed))throw Error('seed must be integer');return out;
}
async function verifyAsset(root,spec){
 const path=join(root,spec.file),bytes=await readFile(path);
 if(bytes.length!==spec.bytes||sha(bytes)!==spec.sha256)throw Error('asset_integrity_hold:'+spec.id);
 return {id:spec.id,file:spec.file,bytes:bytes.length,sha256:spec.sha256,sourceRef:spec.sourceRef,declaredLicense:spec.declaredLicense,rightsState:'unknown',rightsApproved:false,productionImportAuthorized:false};
}
async function verifyTerrainMaps(root){
 const receiptPath=join(root,'terrain-materials/receipt.json');
 let receipt;try{receipt=JSON.parse(await readFile(receiptPath,'utf8'));}catch(error){if(error.code==='ENOENT')return [];throw error;}
 if(receipt.schema!=='evercraft.earthworks.terrain-intake.v1'||!Array.isArray(receipt.files)||receipt.files.length!==6)throw Error('terrain_map_receipt_invalid');
 const required=['muddy_tracks-diff.jpg','muddy_tracks-nor_gl.jpg','muddy_tracks-rough.jpg','rock_ground-diff.jpg','rock_ground-nor_gl.jpg','rock_ground-rough.jpg'];
 const byName=new Map(receipt.files.map(x=>[x.file,x]));
 const verified=[];
 for(const file of required){
  const record=byName.get(file);if(!record||record.declared_license!=='CC0-1.0'||!Number.isSafeInteger(record.bytes)||record.bytes<=0||!/^[a-f0-9]{64}$/.test(record.sha256))throw Error('terrain_map_record_invalid:'+file);
  const bytes=await readFile(join(root,'terrain-materials',file));
  if(bytes.length!==record.bytes||sha(bytes)!==record.sha256)throw Error('terrain_map_integrity_hold:'+file);
  verified.push({file,bytes:bytes.length,sha256:record.sha256,source:record.source,assetPage:record.asset_page,declaredLicense:record.declared_license,rightsApproved:false});
 }
 return verified;
}
export function worldDefinition(recipe,assets){
 const cut=recipe.placements.excavator,truckStart=routeToWorld(ROUTES.return.at(-1));
 const truckY=terrainAt(truckStart.x,truckStart.z,recipe.seed);
 const initialRoute=ROUTES.approach,initialTruckHeading=Math.atan2(initialRoute[1][0]-initialRoute[0][0],initialRoute[1][1]-initialRoute[0][1]);
 const machineMat={id:'machinery',model:'pbr',baseColor:{r:.92,g:.62,b:.12,a:1},metallic:.12,roughness:.48};
 const world={
  schema:'evercraft.world-engine.world.v1',id:'earthworks-cinematic-quarry-001',version:1,tickRateHz:1,gravity:{x:0,y:-9.81,z:0},
  entities:[
   {id:'SITE-TERRAIN',name:'Procedural quarry terrain',transform:{position:{x:0,y:0,z:0}},renderable:{geometryRef:'generated:earthworks-heightfield-v1',materialId:'soil'},tags:['terrain','cinematic']},
   {id:'EX-01',name:'Excavator',transform:{position:{x:cut.x,y:cut.groundY,z:cut.z},rotationDeg:{x:0,y:cut.yawRad*180/Math.PI,z:0}},renderable:{geometryRef:'asset:excavator',materialId:'machinery'},assetRefs:[assets.excavator.sha256],properties:{machineKind:'excavator',state:'waiting-for-truck',assetRights:'review-required'}},
   {id:'HT-01',name:'Haul truck',transform:{position:{x:truckStart.x,y:truckY,z:truckStart.z},rotationDeg:{x:0,y:initialTruckHeading*180/Math.PI,z:0}},renderable:{geometryRef:'asset:dump-truck',materialId:'machinery'},assetRefs:[assets.truck.sha256],properties:{machineKind:'haul_truck',state:'queue',payloadTons:0,excavatedTons:0,stockpileTons:0,assetRights:'review-required'}},
   {id:'camera-aerial',name:'Aerial establishing camera',transform:{position:{x:recipe.camera.aerial[0],y:recipe.camera.aerial[1],z:recipe.camera.aerial[2]}},camera:{projection:{type:'perspective',fovYDeg:52},near:.1,far:500,exposure:1.05}},
   {id:'camera-follow',name:'Truck follow camera',transform:{position:{x:truckStart.x+17,y:truckY+11,z:truckStart.z+19}},camera:{projection:{type:'perspective',fovYDeg:48},near:.1,far:500,exposure:1.05}},
   {id:'sun-key',name:'Sun key light',transform:{position:{x:-25,y:48,z:-30},rotationDeg:{x:38,y:0,z:-24}},light:{type:'directional',color:{r:1,g:.88,b:.72},intensity:2.2,castsShadow:true}},
   {id:'sky-fill',name:'Sky fill',transform:{position:{x:0,y:10,z:0}},light:{type:'ambient',color:{r:.62,g:.73,b:.84},intensity:.55}}
  ],
  visualScene:{schema:'evercraft.world-engine.visual-scene.v1',materials:[
   {id:'soil',model:'pbr',baseColor:{r:.36,g:.25,b:.15,a:1},metallic:0,roughness:.96},
   machineMat
  ],initialCameraEntityId:'camera-aerial',cameraTransitions:[{id:'aerial-to-follow',fromCameraId:'camera-aerial',toCameraId:'camera-follow',durationSec:recipe.camera.transitionDurationSec,curve:'smoothstep'}],clearColor:{r:.52,g:.66,b:.76}},
  metadata:{product:'Evercraft EarthWorks',rendererAdapter:'blender-5.3-review',sceneRecipe:recipe.schema,units:'visual_meters_unverified',surveyed:false,sourceAssets:[assets.excavator.sha256,assets.truck.sha256,...assets.terrainMaps.map(a=>a.sha256)],physicalActuationAuthorized:false,publicationAuthorized:false}
 };
 return world;
}
function machinePosition(frame,recipe){
 const p=routeToWorld([frame.position.x,frame.position.z]);
 return {x:p.x,y:terrainAt(p.x,p.z,recipe.seed),z:p.z};
}
export function buildWorldTimeline(world,recipe,loop){
 const inputs=[];
 for(let i=1;i<loop.frames.length;i++){
  const frame=loop.frames[i],tick=i,pos=machinePosition(frame,recipe);
  inputs.push({id:'truck-position-'+tick,tick,entityId:'HT-01',kind:'teleport',value:pos});
  inputs.push({id:'truck-rotation-'+tick,tick,entityId:'HT-01',kind:'set_rotation_deg',value:{x:0,y:frame.position.heading*180/Math.PI,z:0}});
  inputs.push({id:'truck-heading-'+tick,tick,entityId:'HT-01',kind:'set_property',key:'headingRad',value:frame.position.heading});
  for(const [key,value] of Object.entries({state:frame.state,payloadTons:frame.onTruckTons,excavatedTons:frame.excavatedTons,stockpileTons:frame.stockpileTons,cycles:frame.cycles}))inputs.push({id:'truck-'+key+'-'+tick,tick,entityId:'HT-01',kind:'set_property',key,value});
  inputs.push({id:'excavator-state-'+tick,tick,entityId:'EX-01',kind:'set_property',key:'state',value:frame.state==='loading'?'loading':'waiting-for-truck'});
  const posForCamera={x:pos.x+recipe.camera.followOffset[0],y:pos.y+recipe.camera.followOffset[1],z:pos.z+recipe.camera.followOffset[2]};
  inputs.push({id:'camera-follow-'+tick,tick,entityId:'camera-follow',kind:'teleport',value:posForCamera});
  if(tick===recipe.camera.transitionAtTick)inputs.push({id:'activate-follow-camera',tick,kind:'activate_camera',cameraEntityId:'camera-follow',transitionId:'aerial-to-follow'});
 }
 const replay=replayWorld(world,loop.frames.length-1,inputs);
 if(!replay.deterministic)throw Error('world_engine_replay_not_deterministic');
 const runtime=new EvercraftWorldRuntime(world),timeline=[];
 let snap=runtime.snapshot();
 function record(frame){
  const visualFrame=compileVisualFrame(world.id,snap.tick,snap.timeSec,world.visualScene,snap.entities,snap.cameraRuntime,snap.activeEntityIds);
  timeline.push({simulationTimeSec:frame.time,tick:snap.tick,snapshotDigest:snap.digest,worldSnapshot:snap,visualFrame});
 }
 record(loop.frames[0]);
 for(let i=1;i<loop.frames.length;i++){snap=runtime.step(inputs.filter(x=>x.tick===i));record(loop.frames[i]);}
 if(timeline.length!==loop.frames.length||snap.digest!==replay.finalSnapshotDigest)throw Error('world_engine_timeline_receipt_mismatch');
 return {replay,timeline,finalSnapshot:snap};
}

async function main(){
 const opt=args(process.argv.slice(2)),assetRoot=resolve(opt.assets),terrainRoot=resolve(opt.terrainAssets??opt.assets),out=resolve(opt.out);
 await mkdir(out,{recursive:false,mode:0o700});
 const truckReceipt=JSON.parse(await readFile(join(assetRoot,'material-loop-assets/manifest.json'),'utf8'));
 const truckEntry=truckReceipt.assets?.find(a=>a.id==='dump-truck');
 if(truckReceipt.schema!=='evercraft.earthworks.cinematic-fleet-intake.v1'||!truckEntry||truckEntry.sha256!==TRUCK.sha256||truckEntry.bytes!==TRUCK.bytes||truckEntry.rightsApproved!==undefined&&truckEntry.rightsApproved!==false)throw Error('dump_truck_intake_receipt_mismatch');
 const [excavator,truck]=await Promise.all([verifyAsset(assetRoot,EXCAVATOR),verifyAsset(assetRoot,TRUCK)]);
 const terrainMaps=await verifyTerrainMaps(terrainRoot);
 const recipe=buildWorksiteRecipe(opt.seed),loop=buildMaterialLoop();
 const assets={excavator,truck,terrainMaps};
 const world=worldDefinition(recipe,assets),definitionDigest=worldDefinitionDigest(world);
 const {replay,timeline}=buildWorldTimeline(world,recipe,loop);
 const manifest={
  schema:'evercraft.earthworks.blender-bridge-manifest.v1',createdAt:new Date().toISOString(),seed:opt.seed,
  worldDefinition:world,worldDefinitionDigest:definitionDigest,replayReceipt:replay,recipe,assets,timeline,
  adapter:{name:'Evercraft Blender cinematic renderer',coordinateMap:'World Engine right-handed Y-up -> Blender Z-up: (x,y,z) -> (x,-z,y)',sourceOfSimulationTruth:'EarthWorks Fleet Controller material loop, canonicalized into Evercraft World Engine snapshots and visual frames',terrainRenderer:'deterministic heightfield plus World Engine material ledger',assetImport:'glTF 2.0 with EXT_meshopt_compression and KHR_texture_basisu'},
  authority:{assetRightsApproved:false,physicalSiteSurvey:false,hydraulicRigCalibrated:false,physicalVolumeCalibrated:false,actualFootage:false,customerDeliveryAuthorized:false,publicationAuthorized:false}
 };
 const core=JSON.stringify(manifest);manifest.manifestSha256=sha(Buffer.from(core));
 await writeFile(join(out,'worksite-world.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
 await writeFile(join(out,'asset-receipt.json'),JSON.stringify({schema:'evercraft.earthworks.private-asset-review.v1',assets,rightsApproved:false,productionImportAuthorized:false},null,2)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify({schema:manifest.schema,out,seed:opt.seed,terrainVertices:recipe.terrain.nx*recipe.terrain.nz,vegetation:recipe.vegetation.length,timelineFrames:timeline.length,worldDefinitionDigest,replayReceipt:replay,assets:{excavator:{id:excavator.id,bytes:excavator.bytes,sha256:excavator.sha256,rightsApproved:excavator.rightsApproved},truck:{id:truck.id,bytes:truck.bytes,sha256:truck.sha256,rightsApproved:truck.rightsApproved},terrainMaps:{count:terrainMaps.length,files:terrainMaps.map(a=>({file:a.file,bytes:a.bytes,sha256:a.sha256,declaredLicense:a.declaredLicense,rightsApproved:a.rightsApproved}))}},manifestSha256:manifest.manifestSha256,customerDeliveryAuthorized:false,publicationAuthorized:false},null,2));
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 main().catch(error=>{console.error('WORKSITE_BUILD_HOLD:',error.message);process.exitCode=1;});
}
