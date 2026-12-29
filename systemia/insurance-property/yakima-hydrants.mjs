// Mapped proximity only: not hose lay, operability, flow, or insurer rating.
export const HYDRANT_LAYERS=Object.freeze({
 county:"https://maps.yakimacounty.us/server/rest/services/PublicSafety/PublicSafetyLayers/FeatureServer/5",
 sunnyside:"https://maps.yakimacounty.us/server/rest/services/SunnysideWater/Sunnyside_Water_View/FeatureServer/1"
});
const R=6371008.8,FT=0.3048,rad=x=>x*Math.PI/180;
const valid=(p)=>p&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&p.latitude>=45.8&&p.latitude<=47.2&&p.longitude>=-122&&p.longitude<=-119.5;
const building=p=>valid(p)&&["building_rooftop","building_footprint","field_verified"].includes(p.method)&&typeof p.source_ref==="string"&&p.source_ref.trim();
function check(source,point,radiusFeet){
 if(!Object.hasOwn(HYDRANT_LAYERS,source))throw TypeError("unapproved_layer");
 if(!building(point))throw TypeError("building_point_required");
 if(!Number.isFinite(radiusFeet)||radiusFeet<=0||radiusFeet>2000)throw TypeError("invalid_search_radius");
}
export function distanceFeet(a,b){
 if(!valid(a)||!valid(b))throw TypeError("invalid_point");
 const h=Math.sin(rad(b.latitude-a.latitude)/2)**2+Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(rad(b.longitude-a.longitude)/2)**2;
 return 2*R*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))))/FT;
}
export function hydrantQuery(source,point,radiusFeet=1000){
 check(source,point,radiusFeet);
 const d=radiusFeet*FT/R*180/Math.PI*1.01, dx=d/Math.cos(rad(Math.abs(point.latitude)+d));
 return HYDRANT_LAYERS[source]+"/query?"+new URLSearchParams({f:"json",where:"1=1",geometry:[point.longitude-dx,point.latitude-d,point.longitude+dx,point.latitude+d].join(","),geometryType:"esriGeometryEnvelope",inSR:"4326",outSR:"4326",spatialRel:"esriSpatialRelIntersects",outFields:"OBJECTID",returnGeometry:"true",resultRecordCount:"500"});
}
export function parseHydrants(source,point,payload,radiusFeet=1000){
 check(source,point,radiusFeet);
 const result=(status,nearest=null)=>({status,source_ref:HYDRANT_LAYERS[source],point_source_ref:point.source_ref,search_radius_feet:radiusFeet,nearest_mapped_distance_feet:nearest,distance_method:"straight_line_geodesic_approximation",hydrant_feet:null,protection_class:null,human_review_required:true,request_persisted:false});
 if(!payload||payload.error||!Array.isArray(payload.features)||payload.exceededTransferLimit===true||payload.features.length>=500)return result("incomplete_or_invalid");
 if(payload.geometryType!=="esriGeometryPoint"||payload.spatialReference?.wkid!==4326)return result("coordinate_system_unverified");
 const distances=[];
 for(const f of payload.features){
  const g=f?.geometry, p={latitude:g?.y,longitude:g?.x};
  if(!valid(p)||(g.spatialReference&&g.spatialReference.wkid!==4326))return result("invalid_geometry");
  const d=distanceFeet(point,p);
  if(d<=radiusFeet)distances.push(d);
 }
 if(!distances.length)return result("no_mapped_hydrant_in_search");
 return result("mapped_candidate",Math.round(Math.min(...distances)));
}
export async function lookupHydrants(source,point,{radiusFeet=1000,fetchImpl=globalThis.fetch}={}){
 const url=hydrantQuery(source,point,radiusFeet);
 try{
  const r=await fetchImpl(url,{redirect:"error",signal:AbortSignal.timeout(12000),headers:{accept:"application/json"}});
  if(!r.ok)throw Error("source_http");
  const raw=await r.text();if(raw.length>1000000)throw Error("source_too_large");
  return parseHydrants(source,point,JSON.parse(raw),radiusFeet);
 }catch{return {...parseHydrants(source,point,null,radiusFeet),status:"source_unavailable"}}
}
