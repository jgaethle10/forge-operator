import test from "node:test";
import {addressQuery,parseAddress,wildfireQuery,parseWildfire,researchYakima} from "./yakima-research.mjs";
function assert(ok){if(!ok)throw Error("assertion_failed");}
test("exact situs query limits fields",()=>{const q=decodeURIComponent(addressQuery({street:"100 Main St",city:"Granger"}));assert(q.includes("UPPER(SITUS_ADDR)='100 MAIN ST' AND UPPER(SITUS_CITY)='GRANGER'")&&!/OWNER|MAIL|\*/i.test(q));});
test("apostrophe escaped and invalid punctuation rejected",()=>{assert(decodeURIComponent(addressQuery({street:"100 O'Brien St",city:"Granger"})).includes("O''BRIEN"));let failed=false;try{addressQuery({street:"100 X; DROP",city:"Granger"})}catch{failed=true}assert(failed);});
test("duplicate parcels remain ambiguous",()=>{const a={street:"100 Main St",city:"Granger"},f={attributes:{ASSESSOR_N:"12345678901",SITUS_ADDR:"100 MAIN ST",SITUS_CITY:"GRANGER"}};assert(parseAddress(a,{features:[f,f]}).status==="ambiguous");});
test("exact match omits owner and does not verify building",()=>{const r=parseAddress({street:"100 Main St",city:"Granger"},{features:[{attributes:{ASSESSOR_N:"12345678901",SITUS_ADDR:"100 MAIN ST",SITUS_CITY:"GRANGER",FIRST_NAME:"discard"}}]});assert(r.status==="parcel_candidate"&&!r.building_point_verified&&!("FIRST_NAME" in r.parcel));});
test("wildfire rejects centroid and mismatched parcel",()=>{for(const point of [{latitude:46.3,longitude:-120.3,method:"address_centroid",source_ref:"fixture",parcel_number:"12345678901"},{latitude:46.3,longitude:-120.3,method:"building_rooftop",source_ref:"fixture",parcel_number:"00000000000"}]){let failed=false;try{wildfireQuery(point,"12345678901")}catch{failed=true}assert(failed);}});
test("neighborhood hazard never becomes property rating",()=>{const r=parseWildfire({features:[{attributes:{COUNTY_NM:"Yakima",GEOID:"fixture",HAZARD_RATING:"HIGH",APPROVEDBYSTATE:"Y"}}]});assert(r.status==="neighborhood_context"&&r.property_risk_rating===null&&r.carrier_eligibility===null&&r.neighborhood.county_approved===null);});
test("missing and overlapping neighborhoods stay unresolved",()=>{assert(parseWildfire({features:[]}).status==="not_found"&&parseWildfire({features:[{},{}]}).status==="ambiguous"&&parseWildfire({features:[],exceededTransferLimit:true}).status==="invalid_or_incomplete");});
test("unresolved address stops all downstream collection",async()=>{let n=0;const r=await researchYakima({address:{street:"100 Main St",city:"Granger"},fetchImpl:async()=>{n++;return {ok:true,text:async()=>JSON.stringify({features:[]})}}});assert(n===1&&r.blockers[0]==="resolve_exact_parcel"&&!r.quote_submission_authorized);});
test("parcel match collects tables but gates hazards",async()=>{let n=0;const r=await researchYakima({address:{street:"100 Main St",city:"Granger"},fetchImpl:async()=>{n++;return {ok:true,text:async()=>JSON.stringify({features:[{attributes:{ASSESSOR_N:"12345678901",SITUS_ADDR:"100 MAIN ST",SITUS_CITY:"GRANGER"}}]})}},dependencies:{parcelTableUrl:k=>"fixture:"+k,parseParcelTable:()=>({status:"single_record_candidate"})}});assert(n===6&&r.flood===null&&r.blockers.includes("confirm_building_point"));});
test("building point joins modules and preserves source failures",async()=>{let n=0;const r=await researchYakima({address:{street:"100 Main St",city:"Granger"},point:{latitude:46.3,longitude:-120.3,method:"building_rooftop",source_ref:"fixture",parcel_number:"12345678901"},fetchImpl:async()=>{n++;return {ok:true,text:async()=>JSON.stringify({features:[{attributes:{ASSESSOR_N:"12345678901",SITUS_ADDR:"100 MAIN ST",SITUS_CITY:"GRANGER",COUNTY_NM:"Yakima",GEOID:"fixture",HAZARD_RATING:"HIGH"}}]})}},dependencies:{parcelTableUrl:k=>"fixture:"+k,parseParcelTable:()=>({status:"single_record_candidate"}),fireDistrictUrl:()=>"fixture:district",parseFireDistrict:()=>({district:{name:"fixture"}}),lookupHydrants:async()=>({status:"mapped_candidate"}),prepareFloodWorksheet:async()=>{throw Error("offline")},stationCandidates:()=>[{id:"fixture"}]}});assert(n===8&&r.flood.status==="source_unavailable"&&r.wildfire.status==="neighborhood_context"&&r.station_candidates.length===1&&!r.quote_submission_authorized);});

test("address-only lookup joins exact county point and footprint before hazard requests",async()=>{
 const address={street:"100 Main St",city:"Granger"},id="12345678901",seen=[];
 const parcel={features:[{attributes:{ASSESSOR_N:id,SITUS_ADDR:"100 MAIN ST",SITUS_CITY:"GRANGER"}}]};
 const point={geometryType:"esriGeometryPoint",spatialReference:{wkid:4326},features:[{attributes:{OBJECTID:5,ASSESSOR_N:id,Address:"100 MAIN ST",City:"GRANGER",State:"WA",County:"YAKIMA",UNIT:null},geometry:{x:-120.3,y:46.3}}]};
 const run=async(ids,footprintParcel=id)=>researchYakima({address,fetchImpl:async url=>{seen.push(url);const body=url.includes("/BuildingAddresses/")?point:url.includes("/Taxlots/MapServer/5")?{features:ids.map(OBJECTID=>({attributes:{OBJECTID,Parcels_Di:footprintParcel}}))}:parcel;return {ok:true,text:async()=>JSON.stringify(body)};},dependencies:{parcelTableUrl:k=>"fixture:"+k,parseParcelTable:()=>({status:"single_record_candidate"}),fireDistrictUrl:p=>{assert(p.method==="building_footprint");return "fixture:district";},parseFireDistrict:()=>({status:"district_candidate"}),lookupHydrants:async()=>({status:"mapped_candidate"}),prepareFloodWorksheet:async()=>({status:"fixture"}),stationCandidates:()=>[]}});
 const r=await run([7]);assert(r.building_point.status==="footprint_point_candidate"&&r.building_point.building_point_verified===false&&r.hydrants.status==="mapped_candidate"&&r.blockers.includes("independently_review_building_point"));
 seen.length=0;const blocked=await run([]);assert(blocked.building_point.status==="no_footprint_intersection"&&blocked.hydrants===null&&blocked.flood===null&&!seen.includes("fixture:district"));
 seen.length=0;const mismatch=await run([7],"99999999999");assert(mismatch.building_point.status==="footprint_parcel_mismatch"&&mismatch.hydrants===null&&mismatch.flood===null&&!seen.includes("fixture:district"));
});

test("planning permit evidence survives unresolved building point without implying completion",async()=>{const id="12345678901";const r=await researchYakima({address:{street:"100 Main St",city:"Granger"},fetchImpl:async url=>({ok:true,text:async()=>JSON.stringify(url.includes("Planning_Permit_View_Layer")?{features:[{attributes:{OBJECTID:3,parc_numb:id,type:"ADU",case_numb:"SYNTHETIC"}}]}:{features:[{attributes:{ASSESSOR_N:id,SITUS_ADDR:"100 MAIN ST",SITUS_CITY:"GRANGER"}}]})}),dependencies:{parcelTableUrl:k=>"fixture:"+k,parseParcelTable:()=>({status:"single_record_candidate"})}});assert(r.planning.permits.status==="planning_application_candidates"&&r.planning.permits.construction_completed===null&&r.planning.zoning.status==="building_point_required"&&r.flood===null);});

test("unavailable or unreadable address response is distinct from verified empty result",async()=>{
 const address={street:"100 Main St",city:"Granger"};
 for(const transport of [
  async()=>{throw Error("synthetic transport failure")},
  async()=>({ok:false,text:async()=>{throw Error("must not read failed response")}}),
  async()=>({ok:true,text:async()=>"<html>synthetic error</html>"}),
  async()=>({ok:true,text:async()=>"null"})
 ]){
  let calls=0;
  const r=await researchYakima({address,fetchImpl:async(...args)=>{calls++;return transport(...args)}});
  assert(calls===1&&r.identity.status==="source_response_unavailable_or_unreadable"&&r.identity.parcel===null&&r.identity.human_review_required===true&&r.building_point===null&&r.flood===null&&r.quote_submission_authorized===false);
 }
 for(const [body,status] of [[{features:[]},"not_found"],[{features:[],exceededTransferLimit:true},"invalid_or_incomplete"]]){
  const r=await researchYakima({address,fetchImpl:async()=>({ok:true,text:async()=>JSON.stringify(body)})});
  assert(r.identity.status===status&&r.identity.parcel===null&&r.flood===null);
 }
});
