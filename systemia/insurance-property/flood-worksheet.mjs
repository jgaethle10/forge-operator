import {preparePropertyWorksheet} from "./worksheet.mjs";

const ZONE_SOURCE="https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28";
const pointMethods=new Set(["building_rooftop","building_footprint","field_verified"]);
const validPoint=p=>p&&typeof p.latitude==="number"&&typeof p.longitude==="number"&&
 Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&p.latitude>=24&&p.latitude<=50&&p.longitude>=-125&&p.longitude<=-66&&
 pointMethods.has(p.method)&&typeof p.source_ref==="string"&&p.source_ref.trim().length>0;

export async function prepareFloodWorksheet({point,observations={},asOf=new Date().toISOString(),collect}={}){
  if(!Number.isFinite(Date.parse(asOf)))throw new TypeError("invalid_as_of");
  if(!observations||typeof observations!=="object"||Array.isArray(observations))throw new TypeError("invalid_observations");
  // A point reference is a caller-supplied assertion requiring independent agent review.
  // Never use an address centroid or invent a property coordinate.
  const finish=(status,rows=[],context=null)=>{
    const worksheet=preparePropertyWorksheet({observations:{...observations,flood_zone:[...(observations.flood_zone??[]),...rows]},asOf});
    if(status!=="mapped_single_zone"){
      worksheet.fields.flood_zone={...worksheet.fields.flood_zone,status:"needs_review",value:null};
      if(!worksheet.unresolved.includes("flood_zone"))worksheet.unresolved.push("flood_zone");
    }
    return {...worksheet,flood_lookup:{status,context,point_review_required:true,request_persisted:false}};
  };
  if(!validPoint(point))return finish("building_point_required");
  let r;
  try{
    const collector=collect??(await import("../faie/fema-flood-point.mjs")).collectFemaFloodAtPoint;
    r=await collector({latitude:point.latitude,longitude:point.longitude,retrievedAt:asOf});
  }catch{return finish("source_unavailable");}
  if(r?.schema!=="evercraft.faie.fema-flood-point.v1"||r.source_family!=="fema-effective-nfhl"||
    r.coordinates?.latitude!==point.latitude||r.coordinates?.longitude!==point.longitude||
    !Array.isArray(r.source_urls)||!r.source_urls.includes(ZONE_SOURCE)||
    !Array.isArray(r.hazard_polygons)||!Array.isArray(r.firm_panels)||
    r.retrieved_at!==new Date(asOf).toISOString())return finish("source_contract_invalid");
  const context={source_ref:ZONE_SOURCE,point_source_ref:point.source_ref,point_method:point.method,
    firm_panels:r.firm_panels,hazard_polygons:r.hazard_polygons,retrieved_at:r.retrieved_at};
  if(r.status!=="mapped_hazard_polygon_at_point"||r.hazard_polygons.length!==1)return finish("zone_missing_or_ambiguous",[],context);
  if(r.panel_lookup_status!=="returned"||r.firm_panels.length!==1||
    !r.firm_panels[0]?.firm_panel||!r.firm_panels[0]?.effective_date)return finish("panel_missing_or_ambiguous",[],context);
  const zone=r.hazard_polygons[0]?.flood_zone;
  if(typeof zone!=="string"||!zone.trim())return finish("zone_missing_or_ambiguous",[],context);
  return finish("mapped_single_zone",[{value:zone,kind:"official_record",source_ref:ZONE_SOURCE,
    retrieved_at:r.retrieved_at,method:"effective_nfhl_point_intersection"}],context);
}
