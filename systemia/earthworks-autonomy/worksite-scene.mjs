import {ROUTES,CUT,DEPOSIT} from './material-loop.mjs';

export const SITE=Object.freeze({width:120,depth:96,nx:121,nz:97,routeScale:3,routeOffsetX:-4,routeOffsetZ:-6});
const smooth=t=>{const x=Math.max(0,Math.min(1,t));return x*x*(3-2*x);};
function hash01(x,z,seed){
 let h=(Math.imul(x|0,374761393)+Math.imul(z|0,668265263)+Math.imul(seed|0,1442695041))>>>0;
 h=Math.imul(h^(h>>>13),1274126177)>>>0;h=(h^(h>>>16))>>>0;
 return h/4294967295;
}
function valueNoise(x,z,seed){
 const ix=Math.floor(x),iz=Math.floor(z),fx=smooth(x-ix),fz=smooth(z-iz);
 const a=hash01(ix,iz,seed),b=hash01(ix+1,iz,seed),c=hash01(ix,iz+1,seed),d=hash01(ix+1,iz+1,seed);
 const top=a+(b-a)*fx,bottom=c+(d-c)*fx;return top+(bottom-top)*fz;
}
function fbm(x,z,seed){
 let sum=0,amp=.58,norm=0,freq=1;
 for(let i=0;i<4;i++){sum+=(valueNoise(x*freq,z*freq,seed+i*101)-.5)*2*amp;norm+=amp;amp*=.5;freq*=2.07;}
 return sum/norm;
}
function bump(x,z,cx,cz,radius){
 const q=Math.hypot((x-cx)/radius,(z-cz)/radius);
 return q>=1?0:(1-q*q)**2;
}
export function routeToWorld(point){
 return {x:point[0]*SITE.routeScale+SITE.routeOffsetX,z:point[1]*SITE.routeScale+SITE.routeOffsetZ};
}
export function terrainAt(x,z,seed=20261213){
 return 1.25*fbm(x*.021,z*.021,seed)+.34*fbm(x*.085,z*.085,seed+9001)+.014*x-.009*z;
}
export function buildTerrain(seed=20261213){
 if(!Number.isInteger(seed)||seed<0||seed>0x7fffffff)throw Error('invalid terrain seed');
 const cut=routeToWorld(CUT),stock=routeToWorld(DEPOSIT),{width,depth,nx,nz}=SITE;
 const baseHeights=[],excavationDelta=[],stockpileDelta=[];
 for(let iz=0;iz<nz;iz++){
  const z=-depth/2+depth*iz/(nz-1);
  for(let ix=0;ix<nx;ix++){
   const x=-width/2+width*ix/(nx-1),base=terrainAt(x,z,seed);
   baseHeights.push(Number(base.toFixed(5)));
   excavationDelta.push(Number((-2.15*bump(x,z,cut.x,cut.z,13)).toFixed(5)));
   stockpileDelta.push(Number((1.65*bump(x,z,stock.x,stock.z,8.5)).toFixed(5)));
  }
 }
 return {schema:'evercraft.earthworks.heightfield.v1',coordinateSystem:'right_handed_y_up',units:'visual_meters_unverified',width,depth,nx,nz,origin:{x:-width/2,z:-depth/2},baseHeights,excavationDelta,stockpileDelta,visualExaggeration:true,physicalVolumeCalibrated:false};
}
function random(seed,index,channel=0){return hash01(index*17+channel*7919,index*31-channel*1049,seed);}
export function buildVegetation(seed=20261213,count=34){
 const trees=[];let attempts=0;
 while(trees.length<count&&attempts<count*60){
  const i=attempts++,x=(random(seed,i,1)-.5)*108,z=(random(seed,i,2)-.5)*84;
  if(Math.abs(x)<27&&Math.abs(z)<20)continue;
  const cut=routeToWorld(CUT),stock=routeToWorld(DEPOSIT);
  if(Math.hypot(x-cut.x,z-cut.z)<20||Math.hypot(x-stock.x,z-stock.z)<14)continue;
  const nearRoad=Object.values(ROUTES).some(path=>path.some((p,j)=>{if(j===0)return false;const a=routeToWorld(path[j-1]),b=routeToWorld(p);const dx=b.x-a.x,dz=b.z-a.z,t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz||1)));return Math.hypot(x-a.x-t*dx,z-a.z-t*dz)<7;}));
  if(nearRoad)continue;
  trees.push({id:'tree-'+String(trees.length+1).padStart(3,'0'),x:Number(x.toFixed(3)),z:Number(z.toFixed(3)),height:Number((5+random(seed,i,3)*5).toFixed(3)),crown:Number((1.5+random(seed,i,4)*1.4).toFixed(3)),species:random(seed,i,5)>.55?'conifer':'broadleaf'});
 }
 return trees;
}
export function buildWorksiteRecipe(seed=20261213){
 const terrain=buildTerrain(seed),cut=routeToWorld(CUT),stock=routeToWorld(DEPOSIT);
 const routes=Object.fromEntries(Object.entries(ROUTES).map(([name,points])=>[name,points.map(routeToWorld)]));
 const load=routeToWorld(ROUTES.approach.at(-1)),queue=routeToWorld(ROUTES.return.at(-1)),dump=routeToWorld(ROUTES.haul.at(-1));
 const excavatorYaw=Math.atan2(load.x-cut.x,load.z-cut.z);
 return {
  schema:'evercraft.earthworks.cinematic-worksite.v1',version:1,seed,site:{id:'evercraft-quarry-demo-001',name:'EarthWorks Quarry Demonstrator',width:SITE.width,depth:SITE.depth,units:'visual_meters_unverified',surveyed:false},
  terrain,routes,roadWidth:8,roadShoulderWidth:2,
  workZones:{digFace:{center:cut,radius:13},loadPad:{center:load,radius:8},dumpPad:{center:dump,radius:9},stockpile:{center:stock,radius:8.5},staging:{center:queue,radius:11}},
  placements:{excavator:{x:cut.x,z:cut.z,groundY:terrainAt(cut.x,cut.z,seed),yawRad:excavatorYaw,targetHorizontalSpan:10,forwardAxis:'assumed_glTF_plusZ'},truck:{x:queue.x,z:queue.z,groundY:terrainAt(queue.x,queue.z,seed),yawRad:0,targetHorizontalSpan:12,forwardAxis:'assumed_glTF_plusZ'}},
  features:[
   {id:'site-office',kind:'container',position:{x:31,z:17},dimensions:{x:7.2,y:2.5,z:2.8}},
   {id:'fuel-tank',kind:'fuel-tank',position:{x:27,z:11},dimensions:{x:4.5,y:1.6,z:1.8}},
   {id:'maintenance-shed',kind:'shed',position:{x:37,z:20},dimensions:{x:9,y:5,z:4}},
   {id:'settling-pond',kind:'pond',position:{x:37,z:-25},dimensions:{x:15,y:0.25,z:9}},
   {id:'retaining-bench',kind:'retaining-wall',position:{x:-37,z:-12},dimensions:{x:2,y:5,z:27}}
  ],
  vegetation:buildVegetation(seed),camera:{aerial:[0,43,56],followOffset:[17,11,19],transitionAtTick:28,transitionDurationSec:8},
  render:{width:960,height:540,fps:24,previewSeconds:5,frameCount:120,enginePreference:'BLENDER_EEVEE_NEXT',fallbackEngine:'CYCLES_CPU'},
  limitations:{physicalSiteSurvey:false,terrainSurveyed:false,assetRightsApproved:false,hydraulicRigCalibrated:false,materialVolumeCalibrated:false,actualFootage:false,customerDeliveryAuthorized:false,publicationAuthorized:false}
 };
}
