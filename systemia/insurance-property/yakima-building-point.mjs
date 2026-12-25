// County address/parcel and footprint intersection, candidate only; no property risk assertion.
const ADDRESS="https://maps.yakimacounty.us/server/rest/services/Addressing/BuildingAddresses/FeatureServer/0",FOOTPRINT="https://maps.yakimacounty.us/server/rest/services/Assessor/Taxlots/MapServer/5";
function normalized(s){return typeof s==="string"?s.trim().replace(/\s+/g," ").toUpperCase():"";}

function encode(o){return Object.entries(o).map(([k,v])=>encodeURIComponent(k)+"="+encodeURIComponent(v)).join("&");}

function buildingAddressQuery(address,parcel){
 const a=normalized(address?.street),c=normalized(address?.city);
 if(!/^\d{11}$/.test(parcel??"")||!a||a.length>50||!c||c.length>40||!/^\d+\s[A-Z0-9 .#'/-]+$/.test(a)||!/^[A-Z .'-]+$/.test(c))throw Error("invalid_building_address");
 const sql=s=>s.replace(/'/g,"''");
 return ADDRESS+"/query?"+encode({f:"json",where:"ASSESSOR_N='"+parcel+"' AND UPPER(Address)='"+sql(a)+"' AND UPPER(City)='"+sql(c)+"'",outFields:"OBJECTID,ASSESSOR_N,Address,City,State,County,UNIT",returnGeometry:"true",outSR:"4326",resultRecordCount:"10"});
}

function validCoords(p){return Number.isFinite(p?.latitude)&&Number.isFinite(p?.longitude)&&p.latitude>=45.8&&p.latitude<=47.2&&p.longitude>=-122&&p.longitude<=-119.5;}

function result(status,point=null){return {status,point,source_ref:ADDRESS,footprint_source_ref:FOOTPRINT,human_review_required:true,building_point_verified:false,request_persisted:false};}

function parseBuildingAddress(address,parcel,payload){
 buildingAddressQuery(address,parcel);
 if(!payload||payload.error||!Array.isArray(payload.features)||payload.exceededTransferLimit===true||payload.features.length>=10)return result("invalid_or_incomplete");
 if(!payload.features.length)return result("address_point_missing");
 if(payload.features.length!==1)return result("address_point_ambiguous");
 if(payload.geometryType!=="esriGeometryPoint"||payload.spatialReference?.wkid!==4326)return result("coordinate_system_unverified");
 const f=payload.features[0],a=f?.attributes,g=f?.geometry;
 if(!a||a.ASSESSOR_N!==parcel||normalized(a.Address)!==normalized(address.street)||normalized(a.City)!==normalized(address.city)||normalized(a.State)!=="WA"||normalized(a.County)!=="YAKIMA"||!Number.isSafeInteger(a.OBJECTID)||a.OBJECTID<=0)return result("address_identity_mismatch");
 if(!Object.hasOwn(a,"UNIT")||(a.UNIT!==null&&(typeof a.UNIT!=="string"||a.UNIT.trim())))return result("unit_requires_review");
 const point={latitude:g?.y,longitude:g?.x,parcel_number:parcel,address_object_id:a.OBJECTID};
 if(!validCoords(point)||(g.spatialReference&&g.spatialReference.wkid!==4326))return result("invalid_geometry");
 return result("address_point_candidate",point);
}

function footprintQuery(point){
 if(!validCoords(point))throw Error("invalid_point");
 return FOOTPRINT+"/query?"+encode({f:"json",where:"1=1",geometry:point.longitude+","+point.latitude,geometryType:"esriGeometryPoint",inSR:"4326",spatialRel:"esriSpatialRelIntersects",outFields:"OBJECTID,Parcels_Di",returnGeometry:"false",resultRecordCount:"2"});
}

function confirmFootprint(candidate,payload){
 if(candidate?.status!=="address_point_candidate"||!validCoords(candidate.point))return result("address_point_required");
 if(!payload||payload.error||!Array.isArray(payload.features))return result("footprint_source_unavailable");
 if(payload.exceededTransferLimit===true||payload.features.length>1)return result("footprint_ambiguous");
 if(!payload.features.length)return result("no_footprint_intersection");
 const p=candidate.point,a=payload.features[0]?.attributes;
 if(!a||!Number.isSafeInteger(a.OBJECTID)||a.OBJECTID<=0)return result("footprint_source_unavailable");
 if(!/^\d{11}$/.test(p.parcel_number??"")||typeof a.Parcels_Di!=="string"||a.Parcels_Di!==p.parcel_number)return result("footprint_parcel_mismatch");
 return result("footprint_point_candidate",{...p,method:"building_footprint",footprint_object_id:a.OBJECTID,source_ref:ADDRESS+"#objectid="+p.address_object_id+"; "+FOOTPRINT+"#objectid="+a.OBJECTID});
}

async function lookupBuildingPoint(address,parcel,{queryJson}={}){
 if(typeof queryJson!=="function")throw Error("query_transport_required");
 const a=parseBuildingAddress(address,parcel,await queryJson(buildingAddressQuery(address,parcel)));
 if(a.status!=="address_point_candidate")return a;
 return confirmFootprint(a,await queryJson(footprintQuery(a.point)));
}
export {buildingAddressQuery,parseBuildingAddress,footprintQuery,confirmFootprint,lookupBuildingPoint};
