import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  collectWashingtonTraffic,
  collectWashingtonUtilityServiceArea,
  collectWashingtonFreight,
  refreshWashingtonSiteDomains,
  WSDOT_TRAFFIC_URL,
  WSDOT_TRAFFIC_ARCHIVE_REVIEW,
  reviewWashingtonTrafficArchive,
  WA_UTILITY_AREA_URL,
  WSDOT_FREIGHT_TRUCK_URL,
  WSDOT_FREIGHT_ECON_URL
} from './washington.mjs';
import { queryAliEvDomain, ingestAliEvDomainRecords } from '../domain-store.mjs';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'wa-owned-collector-proof-'));
const calls=[];
const fetchImpl=async(input)=>{
  const url=new URL(String(input));
  calls.push(url);
  if(url.origin+url.pathname===new URL(WSDOT_TRAFFIC_URL).origin+new URL(WSDOT_TRAFFIC_URL).pathname){
    assert.equal(url.searchParams.get('geometry'),'-122.2955,47.4239');
    assert.equal(url.searchParams.get('distance'),'10');
    assert.equal(url.searchParams.get('where'),'ReportingYear = 2025');
    return new Response(JSON.stringify({
      features:[
        {properties:{OBJECTID:101,RouteIdentifier:'SR 518',Location:'SeaTac',AADT:52000,ReportingYear:2025},geometry:{coordinates:[-122.296,47.424]}},
        {properties:{OBJECTID:102,RouteIdentifier:'I-5',Location:'SeaTac',AADT:null,ReportingYear:2025},geometry:{coordinates:[-122.30,47.42]}}
      ]
    }),{status:200,headers:{'content-type':'application/json'}});
  }
  if(url.origin+url.pathname===new URL(WA_UTILITY_AREA_URL).origin+new URL(WA_UTILITY_AREA_URL).pathname){
    assert.equal(url.searchParams.get('geometry'),'-122.2955,47.4239');
    return new Response(JSON.stringify({
      features:[{attributes:{OBJECTID:7,Name:'Seattle City Light'}}]
    }),{status:200,headers:{'content-type':'application/json'}});
  }
  if(url.origin+url.pathname===new URL(WSDOT_FREIGHT_TRUCK_URL).origin+new URL(WSDOT_FREIGHT_TRUCK_URL).pathname){
    assert.equal(url.searchParams.get('distance'),'15');
    return new Response(JSON.stringify({
      features:[{attributes:{OBJECTID:11,RouteIdentifier:'I-5',RoadName:'Interstate 5',RoadNumber:'5',FGTSClass:'T-1',TruckTonnage:123456,TruckAADT:9000,TruckPercentage:18.2,TruckVolumeDataYear:'2025',CityName:'SeaTac',CountyName:'King',PublishDate:1750000000000}}]
    }),{status:200,headers:{'content-type':'application/json'}});
  }
  if(url.origin+url.pathname===new URL(WSDOT_FREIGHT_ECON_URL).origin+new URL(WSDOT_FREIGHT_ECON_URL).pathname){
    return new Response(JSON.stringify({
      features:[{attributes:{OBJECTID:12,RouteIdentifier:'SR 518',RoadName:'SR 518',RoadNumber:'518',FGTSClass:'T-2',EconomicCorridorType:'High-volume corridor',Description:'Proof',CityName:'SeaTac',CountyName:'King',StartLocation:'A',EndLocation:'B',ConnectorID:'C1',PublishDate:1750000000000}}]
    }),{status:200,headers:{'content-type':'application/json'}});
  }
  return new Response('{}',{status:404});
};

try{
  const traffic=await collectWashingtonTraffic({
    stateDir:root,latitude:47.4239,longitude:-122.2955,fetchImpl,retrievedAt:'2026-09-30T21:30:00Z'
  });
  assert.equal(traffic.source_status,'connected');
  assert.equal(traffic.records,1);
  const trafficRows=queryAliEvDomain({stateDir:root,domain:'traffic',latitude:47.4239,longitude:-122.2955,radiusMiles:10});
  assert.equal(trafficRows.length,1);
  assert.equal(trafficRows[0].aadt,52000);
  assert.equal(trafficRows[0].state,'WA');
  assert.match(trafficRows[0].semantics,/not live congestion/i);

  const utility=await collectWashingtonUtilityServiceArea({
    stateDir:root,latitude:47.4239,longitude:-122.2955,fetchImpl,retrievedAt:'2026-09-30T21:30:00Z'
  });
  assert.equal(utility.source_status,'screen_match');
  const utilityRows=queryAliEvDomain({stateDir:root,domain:'utility_service_area',latitude:47.4239,longitude:-122.2955,radiusMiles:0.5});
  assert.equal(utilityRows.length,1);
  assert.equal(utilityRows[0].utility_name,'Seattle City Light');
  assert.match(utilityRows[0].semantics,/confirm actual service/i);

  const freight=await collectWashingtonFreight({
    stateDir:root,latitude:47.4239,longitude:-122.2955,fetchImpl,retrievedAt:'2026-09-30T21:30:00Z'
  });
  assert.equal(freight.source_status,'connected');
  assert.equal(freight.records,2);
  const freightRows=queryAliEvDomain({stateDir:root,domain:'freight',latitude:47.4239,longitude:-122.2955,radiusMiles:1});
  assert.equal(freightRows.length,2);
  assert.ok(freightRows.some(x=>x.fgts_class==='T-1'&&x.truck_aadt===9000));
  assert.ok(freightRows.every(x=>/Query anchor only/.test(x.spatial_semantics)));

  const refreshed=await refreshWashingtonSiteDomains({
    stateDir:root,latitude:47.4239,longitude:-122.2955,fetchImpl,retrievedAt:'2026-09-30T21:31:00Z'
  });
  assert.equal(refreshed.collectors.traffic.source_status,'connected');
  assert.equal(refreshed.collectors.utility_service_area.source_status,'screen_match');
  assert.equal(refreshed.collectors.freight.source_status,'connected');
  assert.equal(calls.length,8);
  assert.equal(traffic.reporting_year,2025);
  assert.equal(traffic.returned_features,2);
  assert.equal(traffic.excluded_missing_aadt,1);
  assert.equal(traffic.complete_site_traffic_coverage_verified,false);
  const feature={properties:{OBJECTID:101,RouteIdentifier:'SR 518',Location:'SeaTac',AADT:52000,ReportingYear:2025},geometry:{type:'Point',coordinates:[-122.296,47.424]}};
  const collect=(stateDir,body)=>collectWashingtonTraffic({stateDir,latitude:47.4239,longitude:-122.2955,retrievedAt:'2026-09-30T22:00:00Z',fetchImpl:async()=>new Response(JSON.stringify(body),{status:200})});
  for(const [body,reason] of [
    [{error:{code:400}},'wsdot_traffic_response_invalid'],
    [{features:[feature],exceededTransferLimit:true},'wsdot_traffic_response_capped'],
    [{features:Array(100).fill(feature)},'wsdot_traffic_response_capped'],
    [{features:[feature,feature]},'wsdot_traffic_identity_invalid'],
    [{features:[{...feature,properties:{...feature.properties,ReportingYear:2023}}]},'wsdot_traffic_reporting_year_mismatch'],
    [{features:[{...feature,properties:{...feature.properties,ReportingYear:null}}]},'wsdot_traffic_reporting_year_mismatch'],
    [{features:[{...feature,properties:{...feature.properties,Location:''}}]},'wsdot_traffic_location_unresolved'],
    [{features:[{...feature,geometry:{coordinates:[-122.296,92]}}]},'wsdot_traffic_geometry_invalid'],
    [{features:[{...feature,properties:{...feature.properties,AADT:-1}}]},'wsdot_traffic_aadt_invalid']
  ]){
    const target=path.join(root,'held-'+reason);
    await assert.rejects(collect(target,body),new RegExp(reason));
    assert.equal(queryAliEvDomain({stateDir:target,domain:'traffic'}).length,0);
  }
  const priorRoot=path.join(root,'prior-vintage');
  ingestAliEvDomainRecords({stateDir:priorRoot,domain:'traffic',records:[{record_key:'wsdot:101',reporting_year:2023,route:'SR 518',location:'SeaTac',latitude:47.424,longitude:-122.296,aadt:41000}]});
  await assert.rejects(collect(priorRoot,{features:[feature]}),/wsdot_traffic_legacy_identity_reconciliation_required/);
  assert.equal(queryAliEvDomain({stateDir:priorRoot,domain:'traffic'})[0].aadt,41000);
  const missingRoot=path.join(root,'missing');
  const missing=await collect(missingRoot,{features:[{...feature,properties:{...feature.properties,AADT:null}}]});
  assert.equal(missing.source_status,'measurements_missing');assert.equal(missing.records,0);assert.equal(missing.excluded_missing_aadt,1);
  const zeroRoot=path.join(root,'zero');
  const zero=await collect(zeroRoot,{features:[{...feature,properties:{...feature.properties,AADT:0}}]});
  assert.equal(zero.records,1);assert.equal(queryAliEvDomain({stateDir:zeroRoot,domain:'traffic'})[0].aadt,0);
  const corrected=await collect(root,{features:[{...feature,properties:{...feature.properties,AADT:53000}}]});
  assert.equal(corrected.ingest.updated,1);assert.equal(queryAliEvDomain({stateDir:root,domain:'traffic'})[0].aadt,53000);


  console.log(JSON.stringify({
    ok:true,
    schema:'evercraft.aliev.washington-owned-collectors-proof.v1',
    wsdot_aadt_direct_to_evercraft:true,
    invalid_missing_aadt_not_ingested:true,
    wa_ecology_utility_screen_direct_to_evercraft:true,
    utility_screen_guardrail_preserved:true,
    freight_corridor_context_direct_to_evercraft:true,
    freight_query_anchor_not_fabricated_centroid:true,
    base44_runtime_required:false
  },null,2));
}finally{
  fs.rmSync(root,{recursive:true,force:true});
}

const archiveSpec=WSDOT_TRAFFIC_ARCHIVE_REVIEW;
const conversionReceipt={source_url:archiveSpec.archive_url,target_crs:'EPSG:4326',archive_sha256:'a'.repeat(64)};
const syntheticFeatures=Array.from({length:6615},(_,i)=>({type:'Feature',properties:{OBJECTID:i+1,ReportingYear:2025,RouteIdentifier:'097',Location:'Synthetic '+i,AccumulatedRouteMile:i/1000,DirectionOfTravel:'Both',AADT:i===0?null:i===1?0:100},geometry:{type:'Point',coordinates:[-120.5,46.6]}}));
const syntheticCollection={type:'FeatureCollection',features:syntheticFeatures};
const archiveReview=(collection,receipt=conversionReceipt)=>reviewWashingtonTrafficArchive({collection,conversionReceipt:receipt});
const reviewed=archiveReview(syntheticCollection);
assert.equal(reviewed.state,'STRUCTURAL_REVIEW_PASSED_ORIGINAL_BYTES_UNVERIFIED');
assert.equal(reviewed.returned_features,6615);
assert.equal(reviewed.valid_aadt_records,6614);
assert.equal(reviewed.missing_aadt_records,1);
assert.equal(reviewed.zero_aadt_records,1);
for(const k of ['original_archive_verified','coordinate_transformation_verified','commercial_rights_verified','ingestion_authorized','source_identity_reconciled'])assert.equal(reviewed[k],false);
assert.equal(reviewed.records_written,0);
const first=syntheticFeatures[0];
const replaceFirst=f=>({...syntheticCollection,features:[f,...syntheticFeatures.slice(1)]});
for(const [collection,receipt,reason] of [
 [{...syntheticCollection,features:syntheticFeatures.slice(1)},conversionReceipt,'publisher_feature_count_mismatch'],
 [syntheticCollection,{...conversionReceipt,archive_sha256:'invalid'},'conversion_lineage_missing'],
 [syntheticCollection,{...conversionReceipt,target_crs:'EPSG:2286'},'conversion_lineage_missing'],
 [{...syntheticCollection,crs:{name:'unknown'}},conversionReceipt,'explicit_crs_requires_independent_review'],
 [replaceFirst({...first,geometry:{type:'Point',coordinates:[1640416,40000]}}),conversionReceipt,'point_geometry_or_bounds_invalid'],
 [replaceFirst({...first,properties:{...first.properties,ReportingYear:2024}}),conversionReceipt,'archive_reporting_year_mismatch'],
 [replaceFirst(syntheticFeatures[1]),conversionReceipt,'archive_feature_identity_invalid'],
 [replaceFirst({...first,properties:{...first.properties,DirectionOfTravel:''}}),conversionReceipt,'route_event_fields_unresolved'],
 [replaceFirst({...first,properties:{...first.properties,AADT:-1}}),conversionReceipt,'archive_aadt_invalid']
]){
 const result=archiveReview(collection,receipt);
 assert.equal(result.state,'HELD_ARCHIVE_REVIEW');assert.equal(result.reason,reason);
 assert.equal(result.ingestion_authorized,false);assert.equal(result.records_written,0);
}
const overlapping=archiveReview(replaceFirst({...first,properties:{...first.properties,AccumulatedRouteMile:syntheticFeatures[1].properties.AccumulatedRouteMile}}));
assert.equal(overlapping.duplicate_route_event_candidates,1);
assert.equal(overlapping.source_identity_reconciled,false);
console.log('ALIEV_WSDOT_ARCHIVE_STRUCTURAL_REVIEW_PASS');
