import {createFleetController,makeDemoFleet} from './fleet-controller.mjs';
// One controller-backed load/haul/dump/return. No field commands or physical calibration.
export const ROUTES=Object.freeze({
 approach:[[3.6,4.8],[3.6,1.8],[1.65,1.8],[1.65,.15]],
 haul:[[1.65,.15],[1.65,1.8],[3.6,1.8],[3.6,4.8],[-2.9,4.8],[-2.9,2.6]],
 return:[[-2.9,2.6],[-4.1,3.1],[-4.1,6.2],[3.6,6.2],[3.6,4.8]]
});
export const CUT=[-.8,-1.2],DEPOSIT=[-2.9,1.6];
function routePoint(path,p){
 const lengths=path.slice(1).map((b,i)=>Math.hypot(b[0]-path[i][0],b[1]-path[i][1]));
 let d=Math.min(1,Math.max(0,p))*lengths.reduce((a,b)=>a+b,0);
 for(let i=0;i<lengths.length;i++){if(d<=lengths[i]||i===lengths.length-1){const a=path[i],b=path[i+1],u=Math.min(1,d/lengths[i]);return {x:a[0]+u*(b[0]-a[0]),z:a[1]+u*(b[1]-a[1]),heading:Math.atan2(b[0]-a[0],b[1]-a[1])};}d-=lengths[i];}
}
export function buildMaterialLoop(){
 const fleet=makeDemoFleet().filter(m=>m.id==='EX-01'||m.id==='HT-01');
 const controller=createFleetController({fleet});
 const frames=[];
 let seenDump=false;
 for(let i=0;i<=180;i++){
  const s=controller.snapshot(),truck=s.fleet.find(m=>m.id==='HT-01');
  const excavated=truck.payloadTons+s.tonsMoved,deposit=s.stockpileTons;
  if(Math.abs(excavated-truck.payloadTons-deposit)>1e-8||s.tonsProcessed!==0)throw Error('material ledger imbalance');
  const state=truck.state;
  const path=state==='loading'?ROUTES.approach:state==='dump'?ROUTES.haul:state==='queue'?ROUTES.approach:ROUTES[state];
  const p=state==='loading'||state==='dump'?1:state==='queue'?0:truck.progress;
  const position=routePoint(path,p);
  frames.push({time:s.simSeconds,state,position,excavatedTons:excavated,onTruckTons:truck.payloadTons,stockpileTons:deposit,cycles:s.cyclesCompleted});
  if(state==='dump')seenDump=true;
  if(seenDump&&state==='queue')break;
  controller.step(1);
 }
 if(frames.at(-1).cycles!==1||frames.at(-1).state!=='queue')throw Error('incomplete loop');
 return {schema:'evercraft.earthworks.material-loop.v1',controller:'earthworks-autonomy.v1',frames,duration:frames.at(-1).time,capacityTons:fleet.find(m=>m.id==='HT-01').capacityTons,synthetic:true,physicalAccuracyVerified:false};
}
export function sampleMaterialLoop(loop,time){
 if(!Number.isFinite(time))throw Error('invalid time');
 const t=Math.max(0,Math.min(loop.duration,time)),a=loop.frames[Math.floor(t)],b=loop.frames[Math.min(loop.duration,Math.floor(t)+1)],u=t-Math.floor(t);
 const lerp=(x,y)=>x+(y-x)*u;
 const position={x:lerp(a.position.x,b.position.x),z:lerp(a.position.z,b.position.z),heading:a.position.heading};
 return {...a,time:t,position,excavatedTons:lerp(a.excavatedTons,b.excavatedTons),onTruckTons:lerp(a.onTruckTons,b.onTruckTons),stockpileTons:lerp(a.stockpileTons,b.stockpileTons)};
}
// Both landforms have the same compact radial shape. Height per tonne is an illustrative scale, not cubic metres.
export function materialHeight(x,z,state){
 const bump=(c)=>Math.max(0,1-Math.hypot((x-c[0])/.88,(z-c[1])/.88))**1.4;
 return .026*(state.stockpileTons*bump(DEPOSIT)-state.excavatedTons*bump(CUT));
}
