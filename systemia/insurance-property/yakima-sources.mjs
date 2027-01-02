// Official public source contracts, verified against Yakima County REST metadata.
// No owner records, customer data, or bulk collection.
const BASE="https://maps.yakimacounty.us/server/rest/services/";
const TAX=BASE+"Assessor/Taxlots/FeatureServer/";
export const YAKIMA_SOURCES=Object.freeze({
 property:TAX+"10", characteristics:TAX+"50", sales:TAX+"60", footprints:TAX+"5",
 building_addresses:BASE+"Addressing/BuildingAddresses/FeatureServer/0",
 fire_district:BASE+"Boundaries/Fire_Districts/MapServer/0",
 hydrant_services:Object.freeze({
  toppenish:BASE+"Cities/Water_Hydrants_Toppenish/FeatureServer",
  granger:BASE+"Cities/City_of_Granger_Water_Hydrants/FeatureServer",
  wapato:BASE+"Cities/City_of_Wapato_Fire_Hydrants/FeatureServer",
  zillah:BASE+"Cities/City_of_Zillah_Hydrants/FeatureServer",
  sunnyside:BASE+"SunnysideWater/Sunnyside_Water_View/FeatureServer",
  grandview:BASE+"Cities/City_of_Grandview_Hydrants/FeatureServer",
  mabton:BASE+"Cities/City_of_Mabton_Hydrants/FeatureServer",
  harrah:BASE+"Cities/City_of_Harrah_Water_Hydrants/FeatureServer",
  union_gap:BASE+"Cities/City_of_Union_Gap_Hydrants/FeatureServer"
 })
});
const columns=Object.freeze({
 property:"ASSESSOR_N,SITUS_ADDR,SITUS_CITY,SITUS_ZIP,USE_CODE,TAX_YEAR,SIZE,MEASURE",
 characteristics:"ASSESSOR_N,YEAR_BLT,EFF_YEAR,QUALITY,STORIES,MAIN_SQFT,UPPR_SQFT,BSMT_SQFT,FN_BSMT_SQ,BEDROOMS,FULL_BATH,HALF_BATH,ATT_GAR,BLT_GAR,BLD_STYLE,CONDITION",
 sales:"ASSESSOR_N,DOCUMENT_D,PORTION_IN,QUALITY,QUALITY_DE"
});
function checkParcel(id){if(typeof id!=="string"||!/^\d{11}$/.test(id))throw new TypeError("yakima_11_digit_parcel_required")}
export function parcelTableUrl(kind,id){
 checkParcel(id);
 if(!Object.hasOwn(columns,kind))throw new TypeError("table_not_allowed");
 return YAKIMA_SOURCES[kind]+"/query?"+new URLSearchParams({f:"json",where:"ASSESSOR_N='"+id+"'",outFields:columns[kind],returnGeometry:"false",resultRecordCount:"50"});
}
export function parseParcelTable(kind,id,payload){
 parcelTableUrl(kind,id);
 const result=(status,records=[])=>({status,records,source_ref:YAKIMA_SOURCES[kind],human_review_required:true});
 if(!payload||payload.error||!Array.isArray(payload.features)||payload.exceededTransferLimit===true||payload.features.length>50)return result("incomplete_or_invalid");
 if(!payload.features.length)return result("not_found");
 if(payload.features.some(f=>f?.attributes?.ASSESSOR_N!==id))return result("identity_mismatch");
 const records=payload.features.map(f=>Object.fromEntries(columns[kind].split(",").map(k=>[k,typeof f.attributes[k]==="string"||typeof f.attributes[k]==="number"?f.attributes[k]:null])));
 return result(kind==="sales"?"recorded_transfer_candidates":records.length===1?"single_record_candidate":"multiple_records_review",records);
}
export function fireDistrictUrl({latitude,longitude}={}){
 if(typeof latitude!=="number"||typeof longitude!=="number"||!Number.isFinite(latitude)||!Number.isFinite(longitude)||latitude<45.8||latitude>47.2||longitude< -122.0||longitude> -119.5)throw new TypeError("regional_point_required");
 return YAKIMA_SOURCES.fire_district+"/query?"+new URLSearchParams({f:"json",where:"1=1",geometry:longitude+","+latitude,geometryType:"esriGeometryPoint",inSR:"4326",spatialRel:"esriSpatialRelIntersects",outFields:"DIST,FIRE",returnGeometry:"false",resultRecordCount:"5"});
}
export function parseFireDistrict(payload){
 const result=(status,district=null)=>({status,district,source_ref:YAKIMA_SOURCES.fire_district,responding_department:null,protection_class:null,human_review_required:true});
 if(!payload||payload.error||!Array.isArray(payload.features)||payload.exceededTransferLimit===true)return result("incomplete_or_invalid");
 if(!payload.features.length)return result("not_found");
 if(payload.features.length!==1)return result("ambiguous");
 const a=payload.features[0]?.attributes;
 if(typeof a?.FIRE!=="string"||!a.FIRE.trim())return result("name_missing");
 return result("district_candidate",{name:a.FIRE.trim(),number:Number.isInteger(a.DIST)?a.DIST:null});
}
