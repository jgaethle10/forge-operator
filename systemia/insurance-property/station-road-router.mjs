// Local/injected road router only. Never send property coordinates to a public demo router.
import {stationCandidates,reviewStationRoutes} from "./yakima-stations.mjs";
function validPoint(p){return !!p&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&p.latitude>=45.8&&p.latitude<=47.2&&p.longitude>=-122&&p.longitude<=-119.5&&typeof p.source_ref==="string"&&p.source_ref.trim().length>0;}
function makeRouteRequest(station,property){
 if(!validPoint(station)||!validPoint(property))throw Error("verified_point_candidates_required");
 return "/route/v1/driving/"+station.longitude+","+station.latitude+";"+property.longitude+","+property.latitude+"?overview=false&steps=false&alternatives=false";
}
function parseRoute(payload,{station,property,stationId,sourceRef,retrievedAt}){
 if(!validPoint(station)||!validPoint(property)||typeof stationId!=="string"||!stationId||typeof sourceRef!=="string"||!sourceRef||!Number.isFinite(Date.parse(retrievedAt)))return null;
 if(payload?.code!=="Ok"||!Array.isArray(payload.routes)||payload.routes.length!==1||!Array.isArray(payload.waypoints)||payload.waypoints.length!==2)return null;
 const d=payload.routes[0]?.distance;
 if(!Number.isFinite(d)||d<=0)return null;
 // Bound snapping to 100m, and reject inconsistent endpoint/distance pairs.
 const inputs=[station,property];
 for(let i=0;i<2;i++){
  const w=payload.waypoints[i],p=inputs[i];
  if(!Number.isFinite(w?.distance)||w.distance<0||w.distance>100||!Array.isArray(w.location)||w.location.length!==2||!w.location.every(Number.isFinite))return null;
  if(distanceMeters(p,{longitude:w.location[0],latitude:w.location[1]})>100)return null;
 }
 if(d+200<distanceMeters(station,property))return null;
 return {station_id:stationId,property_point_ref:property.source_ref,station_point_ref:station.source_ref,method:"road_route",direction:"station_to_property",distance_meters:d,source_ref:sourceRef,retrieved_at:retrievedAt};
}
function distanceMeters(a,b){
 const rad=x=>x*Math.PI/180;const h=Math.sin(rad(b.latitude-a.latitude)/2)**2+Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(rad(b.longitude-a.longitude)/2)**2;
 return 6371000*2*Math.asin(Math.min(1,Math.sqrt(h)));
}
async function collectStationRoutes({department,property,stationPoints={},router,routerSourceRef,asOf=new Date().toISOString()}={}){
 if(!validPoint(property)||typeof router!=="function"||typeof routerSourceRef!=="string"||!routerSourceRef.trim()||!Number.isFinite(Date.parse(asOf)))throw Error("explicit_router_and_property_required");
 const receipts=[],failures=[];
 for(const candidate of stationCandidates(department)){
  const p=Object.hasOwn(stationPoints,candidate.id)?stationPoints[candidate.id]:null;
  if(!validPoint(p)||p.station_id!==candidate.id){failures.push({station_id:candidate.id,status:"station_point_missing_or_mismatched"});continue;}
  try{
   const receipt=parseRoute(await router(makeRouteRequest(p,property)),{station:p,property,stationId:candidate.id,sourceRef:routerSourceRef,retrievedAt:asOf});
   if(receipt)receipts.push(receipt);else failures.push({station_id:candidate.id,status:"route_unverified"});
  }catch{failures.push({station_id:candidate.id,status:"router_unavailable"});}
 }
 return {...reviewStationRoutes({department,property_point_ref:property.source_ref,receipts}),failures,receipts,route_provider:routerSourceRef};
}
export {makeRouteRequest,parseRoute,collectStationRoutes};
