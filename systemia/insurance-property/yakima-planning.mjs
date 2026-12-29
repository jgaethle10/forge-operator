// County planning context, not proof of occupancy, legal use, or construction completion.
const SOURCES={"zoning":"https://maps.yakimacounty.us/server/rest/services/Planning/CountyZoning/FeatureServer/0","planning_permits":"https://maps.yakimacounty.us/server/rest/services/Planning/Planning_Permit_View_Layer/FeatureServer/0"},ZFIELDS=["OBJECTID","ZONE","JURISDICT","STATUS","ZONE_HISTORIC"],PFIELDS=["OBJECTID","parc_numb","type","case_numb","casenumber","submitteddt","decisdate","decistype","year","active"];
function qs(o){return Object.entries(o).map(([k,v])=>encodeURIComponent(k)+"="+encodeURIComponent(v)).join("&");}

function validParcel(parcel){return typeof parcel==="string"&&/^\d{11}$/.test(parcel);}

function zoningUrl(point,parcel){
 if(!validParcel(parcel)||point?.parcel_number!==parcel||!Number.isFinite(point.latitude)||!Number.isFinite(point.longitude)||point.latitude<45.8||point.latitude>47.2||point.longitude< -122||point.longitude> -119.5||!["building_footprint","building_rooftop","field_verified"].includes(point.method)||typeof point.source_ref!=="string"||!point.source_ref.trim())throw Error("qualified_building_point_required");
 return SOURCES.zoning+"/query?"+qs({f:"json",where:"1=1",geometry:point.longitude+","+point.latitude,geometryType:"esriGeometryPoint",inSR:"4326",spatialRel:"esriSpatialRelIntersects",outFields:ZFIELDS.join(","),returnGeometry:"false",resultRecordCount:20});
}

function permitUrl(parcel){
 if(!validParcel(parcel))throw Error("exact_parcel_required");
 return SOURCES.planning_permits+"/query?"+qs({f:"json",where:"parc_numb='"+parcel+"'",outFields:PFIELDS.join(","),returnGeometry:"false",resultRecordCount:100});
}

function clean(v,max=150){return typeof v==="string"&&v.trim()&&v.length<=max?v.trim():null;}

function date(v){return typeof v==="number"&&Number.isFinite(v)?new Date(v).toJSON():null;}

function response(kind,status,records=[]){return {status,records,source_ref:SOURCES[kind],scope:kind==="zoning"?"county_zoning_at_candidate_point":"exact_parcel_planning_applications_only",human_review_required:true,complete_history:false,construction_completed:null,request_persisted:false};}

function parseZoning(payload){
 const done=(status,records=[])=>response("zoning",status,records);
 if(!payload||payload.error||!Array.isArray(payload.features)||payload.exceededTransferLimit===true||payload.features.length>=20)return done("invalid_or_incomplete");
 if(!payload.features.length)return done("no_mapped_candidate");
 const rows=[];
 for(const f of payload.features){const a=f?.attributes;if(!Number.isSafeInteger(a?.OBJECTID)||a.OBJECTID<=0||!clean(a.ZONE,6)||!clean(a.JURISDICT,25)||!clean(a.STATUS,8))return done("invalid_record");rows.push({object_id:a.OBJECTID,zone:clean(a.ZONE,6),jurisdiction:clean(a.JURISDICT,25),record_status:clean(a.STATUS,8),historic_zone:clean(a.ZONE_HISTORIC,10)});}
 if(new Set(rows.map(x=>x.object_id)).size!==rows.length)return done("duplicate_records_review",rows);
 return done(rows.length===1?"zoning_context_candidate":"multiple_zones_review",rows);
}

function parsePermits(parcel,payload){
 permitUrl(parcel);const done=(status,records=[])=>response("planning_permits",status,records);
 if(!payload||payload.error||!Array.isArray(payload.features)||payload.exceededTransferLimit===true||payload.features.length>=100)return done("invalid_or_incomplete");
 if(!payload.features.length)return done("no_exact_parcel_records");
 const rows=[];
 for(const f of payload.features){const a=f?.attributes;if(a?.parc_numb!==parcel||!Number.isSafeInteger(a.OBJECTID)||a.OBJECTID<=0||!clean(a.type,15))return done("identity_or_type_unverified");rows.push({object_id:a.OBJECTID,type:clean(a.type,15),case_number:clean(a.case_numb)??clean(a.casenumber),submitted_at:date(a.submitteddt),decision_at:date(a.decisdate),decision_type:clean(a.decistype,25),recorded_year:clean(a.year,10),active:clean(a.active,5)});}
 if(new Set(rows.map(x=>x.object_id)).size!==rows.length)return done("duplicate_records_review",rows);
 return done("planning_application_candidates",rows);
}

async function lookupPlanning({parcel,point,queryJson}){
 if(typeof queryJson!=="function")throw Error("query_transport_required");
 const result={permits:null,zoning:null};
 const jobs=[(async()=>{try{result.permits=parsePermits(parcel,await queryJson(permitUrl(parcel)));}catch{result.permits=response("planning_permits","source_unavailable");}})()];
 if(point)jobs.push((async()=>{try{result.zoning=parseZoning(await queryJson(zoningUrl(point,parcel)));}catch{result.zoning=response("zoning","source_unavailable_or_point_invalid");}})());
 else result.zoning=response("zoning","building_point_required");
 await Promise.all(jobs);return result;
}
export {zoningUrl,permitUrl,parseZoning,parsePermits,lookupPlanning};
