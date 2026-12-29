import { ingestAliEvDomainRecords, queryAliEvDomain } from '../domain-store.mjs';

export const WSDOT_TRAFFIC_URL='https://data.wsdot.wa.gov/arcgis/rest/services/Shared/TrafficData/FeatureServer/0/query';
export const WA_UTILITY_AREA_URL='https://gis.ecology.wa.gov/serverext/rest/services/CPR/CPR/FeatureServer/0/query';
export const WSDOT_FREIGHT_TRUCK_URL='https://data.wsdot.wa.gov/arcgis/rest/services/Shared/FreightSystemData/FeatureServer/0/query';
export const WSDOT_FREIGHT_ECON_URL='https://data.wsdot.wa.gov/arcgis/rest/services/Shared/FreightSystemData/FeatureServer/4/query';

const clean=(v)=>String(v??'').trim();
const num=(v)=>{if(v===null||v===undefined||String(v).trim()==='')return null;const x=Number(v);return Number.isFinite(x)?x:null;};

async function fetchJson(url,{fetchImpl=fetch,timeoutMs=8000,headers={}}={}){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
    const response=await fetchImpl(url,{
      headers:{accept:'application/json','user-agent':'Evercraft-AliEV/1.0',...headers},
      signal:controller.signal
    });
    if(!response.ok)throw new Error('http_'+response.status);
    return await response.json();
  }finally{
    clearTimeout(timer);
  }
}

// Pin the latest documented annual dataset until a newer official vintage is reviewed.
export const WSDOT_TRAFFIC_REPORTING_YEAR=2025;
export function inspectWashingtonTrafficResponse(body,{reportingYear=2025}={}){
 if(!body||body.error||!Array.isArray(body.features))throw Error('wsdot_traffic_response_invalid');
 if(body.exceededTransferLimit===true||body.properties?.exceededTransferLimit===true||body.features.length>=100)throw Error('wsdot_traffic_response_capped');
 const seen=new Set(),accepted=[],excluded=[];
 for(const feature of body.features){
  const p=feature?.properties,coords=feature?.geometry?.coordinates;
  if(!p||!Number.isSafeInteger(p.OBJECTID)||p.OBJECTID<=0||seen.has(p.OBJECTID))throw Error('wsdot_traffic_identity_invalid');
  seen.add(p.OBJECTID);
  if(p.ReportingYear!==reportingYear)throw Error('wsdot_traffic_reporting_year_mismatch');
  if(typeof p.RouteIdentifier!=='string'||!p.RouteIdentifier.trim()||typeof p.Location!=='string'||!p.Location.trim())throw Error('wsdot_traffic_location_unresolved');
  if(!Array.isArray(coords)||coords.length!==2||!coords.every(Number.isFinite)||Math.abs(coords[0])>180||Math.abs(coords[1])>90||(feature.geometry.type!=null&&feature.geometry.type!=='Point'))throw Error('wsdot_traffic_geometry_invalid');
  if(p.AADT==null){excluded.push({object_id:p.OBJECTID,reason:'aadt_missing'});continue;}
  if(!Number.isSafeInteger(p.AADT)||p.AADT<0)throw Error('wsdot_traffic_aadt_invalid');
  accepted.push({properties:p,coordinates:coords});
 }
 return {accepted,excluded};
}

// Official distribution metadata, not a downloaded or verified archive.
export const WSDOT_TRAFFIC_ARCHIVE_REVIEW=Object.freeze({
 year:2025,publication_date:'2026-07-08',published_feature_count:6615,
 archive_url:'https://data.wsdot.wa.gov/geospatial/DOT_TDO/TrafficGeoportal/2025_TrafficCounts.zip',
 metadata_url:'https://data.wsdot.wa.gov/geospatial/DOT_TDO/TrafficGeoportal/TrafficCounts2025_FGDC.htm',
 native_crs_description:'NAD 1983 HARN StatePlane Washington South FIPS 4602 Feet',
 target_crs:'EPSG:4326',
 // Publisher bounds rounded to six decimals; tolerate minor transformation/rounding differences only.
 bounds:[-124.673250,45.505057,-116.864661,49.042512]
});
/** Review a converted point collection; does not download, transform, verify original bytes, or ingest. */
export function reviewWashingtonTrafficArchive({collection,conversionReceipt}={}){
 const spec=WSDOT_TRAFFIC_ARCHIVE_REVIEW;
 const base={schema:'evercraft.aliev.wsdot-archive-review.v1',reporting_year:spec.year,publisher_declared_feature_count:spec.published_feature_count,archive_url:spec.archive_url,original_archive_verified:false,coordinate_transformation_verified:false,commercial_rights_verified:false,ingestion_authorized:false,records_written:0,source_identity_reconciled:false};
 const hold=reason=>({...base,state:'HELD_ARCHIVE_REVIEW',reason,returned_features:null,valid_aadt_records:null,missing_aadt_records:null});
 if(conversionReceipt?.source_url!==spec.archive_url||conversionReceipt?.target_crs!==spec.target_crs||typeof conversionReceipt?.archive_sha256!=='string'||!/^[a-f0-9]{64}$/.test(conversionReceipt.archive_sha256))return hold('conversion_lineage_missing');
 if(collection?.type!=='FeatureCollection'||!Array.isArray(collection.features)||collection.features.length!==spec.published_feature_count||collection.exceededTransferLimit===true||collection.properties?.exceededTransferLimit===true)return hold('publisher_feature_count_mismatch');
 if(collection.crs!=null)return hold('explicit_crs_requires_independent_review');
 const ids=new Set(),locations=new Set();let measured=0,missing=0,zeros=0,duplicateLocationCandidates=0;
 const [west,south,east,north]=spec.bounds;
 for(const feature of collection.features){
  const p=feature?.properties,c=feature?.geometry?.coordinates;
  if(feature?.type!=='Feature'||feature.geometry?.type!=='Point'||!Array.isArray(c)||c.length!==2||!c.every(Number.isFinite)||c[0]<west-0.001||c[0]>east+0.001||c[1]<south-0.001||c[1]>north+0.001)return hold('point_geometry_or_bounds_invalid');
  if(!p||!Number.isSafeInteger(p.OBJECTID)||p.OBJECTID<=0||ids.has(p.OBJECTID))return hold('archive_feature_identity_invalid');
  ids.add(p.OBJECTID);
  if(p.ReportingYear!==spec.year)return hold('archive_reporting_year_mismatch');
  if(typeof p.RouteIdentifier!=='string'||!p.RouteIdentifier.trim()||typeof p.Location!=='string'||!p.Location.trim()||typeof p.AccumulatedRouteMile!=='number'||!Number.isFinite(p.AccumulatedRouteMile)||p.AccumulatedRouteMile<0||typeof p.DirectionOfTravel!=='string'||!p.DirectionOfTravel.trim())return hold('route_event_fields_unresolved');
  const location=JSON.stringify([p.RouteIdentifier.trim(),p.AccumulatedRouteMile,p.DirectionOfTravel.trim()]);
  if(locations.has(location))duplicateLocationCandidates++;
  locations.add(location);
  if(p.AADT==null){missing++;continue;}
  if(!Number.isSafeInteger(p.AADT)||p.AADT<0)return hold('archive_aadt_invalid');
  measured++;if(p.AADT===0)zeros++;
 }
 return {...base,state:'STRUCTURAL_REVIEW_PASSED_ORIGINAL_BYTES_UNVERIFIED',reason:null,returned_features:collection.features.length,valid_aadt_records:measured,missing_aadt_records:missing,zero_aadt_records:zeros,duplicate_route_event_candidates:duplicateLocationCandidates,claimed_archive_sha256:conversionReceipt.archive_sha256,semantics:'Metadata count and structural coordinate checks only. OBJECTID is dataset-local; route event matches are candidates, not proven cross-year identity. No source or conversion authenticity inferred.'};
}

export async function collectWashingtonTraffic({
  stateDir,latitude,longitude,fetchImpl=fetch,retrievedAt=new Date().toISOString()
}={}){
  const lat=num(latitude),lon=num(longitude);
  if(lat===null||lon===null)throw new Error('coordinates_required');
  const url=new URL(WSDOT_TRAFFIC_URL);
  const params={
    f:'geojson',where:'ReportingYear = '+WSDOT_TRAFFIC_REPORTING_YEAR,geometry:lon+','+lat,geometryType:'esriGeometryPoint',
    inSR:'4326',spatialRel:'esriSpatialRelIntersects',distance:'10',
    units:'esriSRUnit_StatuteMile',
    outFields:'OBJECTID,RouteIdentifier,Location,AADT,ReportingYear',
    returnGeometry:'true',outSR:'4326',resultRecordCount:'100'
  };
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
  const body=await fetchJson(url,{fetchImpl});
  const inspected=inspectWashingtonTrafficResponse(body,{reportingYear:WSDOT_TRAFFIC_REPORTING_YEAR});
  const records=inspected.accepted.map(({properties:p,coordinates:coords})=>({
      record_key:'wsdot:'+p.OBJECTID,
      source_id:'wsdot:'+p.OBJECTID,
      route:p.RouteIdentifier.trim(),
      location:p.Location.trim(),
      aadt:p.AADT,
      reporting_year:p.ReportingYear,
      latitude:coords[1],longitude:coords[0],state:'WA',
      source_name:'Washington State Department of Transportation · Traffic Counts',
      source_url:'https://data.wsdot.wa.gov/arcgis/rest/services/Shared/TrafficData/FeatureServer/0',
      source_retrieved_at:retrievedAt,
      evidence_state:'OBSERVED_VERIFIED',
      data_status:'verified',
      semantics:'WSDOT AADT is annualized traffic volume, not live congestion, footfall, or charging demand.'
  }));
  // Preserve existing stored keys; do not silently overwrite a different vintage or location.
  const candidates=new Map(records.map(r=>[r.record_key,r]));
  const existing=candidates.size?queryAliEvDomain({stateDir,domain:'traffic',limit:100,predicate:r=>candidates.has(r.record_key)}):[];
  for(const prior of existing){
    const next=candidates.get(prior.record_key);
    if(prior.reporting_year!==next.reporting_year||prior.route!==next.route||prior.location!==next.location||prior.latitude!==next.latitude||prior.longitude!==next.longitude)throw Error('wsdot_traffic_legacy_identity_reconciliation_required');
  }
  const receipt=ingestAliEvDomainRecords({
    stateDir,domain:'traffic',records,
    source:{name:'Washington State Department of Transportation · Traffic Counts',url:WSDOT_TRAFFIC_URL,retrieved_at:retrievedAt,evidence_state:'OBSERVED_VERIFIED',data_status:'verified'}
  });
  return {
    schema:'evercraft.aliev.collector-receipt.v1',
    collector:'washington_traffic_aadt',
    source_status:records.length?'connected':inspected.excluded.length?'measurements_missing':'empty',
    records:records.length,
    reporting_year:WSDOT_TRAFFIC_REPORTING_YEAR,
    returned_features:body.features.length,
    excluded_missing_aadt:inspected.excluded.length,
    complete_site_traffic_coverage_verified:false,
    ingest:receipt,
    retrieved_at:retrievedAt
  };
}

export async function collectWashingtonUtilityServiceArea({
  stateDir,latitude,longitude,fetchImpl=fetch,retrievedAt=new Date().toISOString()
}={}){
  const lat=num(latitude),lon=num(longitude);
  if(lat===null||lon===null)throw new Error('coordinates_required');
  const url=new URL(WA_UTILITY_AREA_URL);
  const params={
    f:'json',where:'1=1',geometry:lon+','+lat,geometryType:'esriGeometryPoint',
    inSR:'4326',spatialRel:'esriSpatialRelIntersects',
    outFields:'OBJECTID,Name',returnGeometry:'false',resultRecordCount:'10'
  };
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
  const body=await fetchJson(url,{fetchImpl});
  const records=(body?.features||[]).map((feature)=>{
    const a=feature?.attributes||{},name=clean(a.Name);
    if(!name)return null;
    return {
      record_key:'wa-ecology-electric-utility:'+clean(a.OBJECTID)+':'+lat.toFixed(5)+':'+lon.toFixed(5),
      source_id:'wa-ecology-electric-utility:'+clean(a.OBJECTID),
      utility_name:name,
      latitude:lat,longitude:lon,state:'WA',
      source_name:'Washington State Department of Ecology · Electric Utility Service Areas',
      source_url:'https://gis.ecology.wa.gov/serverext/rest/services/CPR/CPR/FeatureServer/0',
      source_vintage:'2024-05-31',
      source_retrieved_at:retrievedAt,
      evidence_state:'PUBLIC_SERVICE_AREA_SCREEN',
      data_status:'verified',
      semantics:'Screening boundary compiled from Washington UTC and utility-provided territory data. Washington Ecology states boundaries should not be viewed as official; confirm actual service with the utility.'
    };
  }).filter(Boolean);
  const receipt=ingestAliEvDomainRecords({
    stateDir,domain:'utility_service_area',records,
    source:{name:'Washington State Department of Ecology · Electric Utility Service Areas',url:WA_UTILITY_AREA_URL,retrieved_at:retrievedAt,evidence_state:'PUBLIC_SERVICE_AREA_SCREEN',data_status:'verified'}
  });
  return {
    schema:'evercraft.aliev.collector-receipt.v1',
    collector:'washington_utility_service_area',
    source_status:records.length?'screen_match':'no_polygon_match',
    records:records.length,
    ingest:receipt,
    retrieved_at:retrievedAt
  };
}

export async function collectWashingtonFreight({
  stateDir,latitude,longitude,fetchImpl=fetch,retrievedAt=new Date().toISOString()
}={}){
  const lat=num(latitude),lon=num(longitude);
  if(lat===null||lon===null)throw new Error('coordinates_required');
  const base={
    f:'json',where:'1=1',geometry:lon+','+lat,geometryType:'esriGeometryPoint',
    inSR:'4326',spatialRel:'esriSpatialRelIntersects',distance:'15',
    units:'esriSRUnit_StatuteMile',returnGeometry:'false',resultRecordCount:'100'
  };
  const sources=[
    {
      kind:'truck_corridor',
      url:WSDOT_FREIGHT_TRUCK_URL,
      fields:'OBJECTID,RouteIdentifier,RoadName,RoadNumber,FGTSClass,TruckTonnage,TruckAADT,TruckPercentage,TruckVolumeDataYear,CityName,CountyName,PublishDate'
    },
    {
      kind:'economic_corridor',
      url:WSDOT_FREIGHT_ECON_URL,
      fields:'OBJECTID,RouteIdentifier,RoadName,RoadNumber,FGTSClass,EconomicCorridorType,Description,CityName,CountyName,StartLocation,EndLocation,ConnectorID,PublishDate'
    }
  ];
  const records=[];
  const sourceStates={};
  for(const source of sources){
    try{
      const url=new URL(source.url);
      for(const [k,v] of Object.entries({...base,outFields:source.fields}))url.searchParams.set(k,v);
      const body=await fetchJson(url,{fetchImpl});
      const rows=(body?.features||[]).map((feature)=>{
        const a=feature?.attributes||{};
        const objectId=clean(a.OBJECTID);
        if(!objectId)return null;
        const pub=num(a.PublishDate);
        return {
          record_key:'wsdot-freight:'+source.kind+':'+objectId+':'+lat.toFixed(5)+':'+lon.toFixed(5),
          source_id:(source.kind==='truck_corridor'?'wsdot-fgts:':'wsdot-freight-econ:')+objectId,
          freight_record_type:source.kind,
          route:clean(a.RouteIdentifier)||null,
          road_name:clean(a.RoadName)||null,
          road_number:clean(a.RoadNumber)||null,
          fgts_class:clean(a.FGTSClass)||null,
          truck_tonnage:num(a.TruckTonnage),
          truck_aadt:num(a.TruckAADT),
          truck_percentage:num(a.TruckPercentage),
          truck_volume_data_year:clean(a.TruckVolumeDataYear)||null,
          economic_corridor_type:clean(a.EconomicCorridorType)||null,
          description:clean(a.Description)||null,
          city:clean(a.CityName)||null,
          county:clean(a.CountyName)||null,
          start_location:clean(a.StartLocation)||null,
          end_location:clean(a.EndLocation)||null,
          connector_id:clean(a.ConnectorID)||null,
          publish_date:pub===null?null:new Date(pub).toISOString(),
          latitude:lat,longitude:lon,state:'WA',
          spatial_semantics:'Query anchor only. WSDOT returned this corridor segment within the 15-mile point screen; latitude/longitude are the screened site coordinate, not a fabricated corridor centroid.',
          source_name:source.kind==='truck_corridor'
            ?'WSDOT 2025 Freight and Goods Transportation System Truck Corridors'
            :'WSDOT Truck Freight Economic Corridors',
          source_url:source.kind==='truck_corridor'
            ?'https://data.wsdot.wa.gov/arcgis/rest/services/Shared/FreightSystemData/FeatureServer/0'
            :'https://data.wsdot.wa.gov/arcgis/rest/services/Shared/FreightSystemData/FeatureServer/4',
          source_retrieved_at:retrievedAt,
          evidence_state:'OBSERVED_VERIFIED_PLANNING_CONTEXT',
          data_status:'verified',
          semantics:'Official WSDOT freight-planning context. Corridor class, tonnage and truck AADT retain source semantics and are not observed EV charging demand or utilization.'
        };
      }).filter(Boolean);
      records.push(...rows);
      sourceStates[source.kind]=rows.length?'connected':'empty';
    }catch(error){
      sourceStates[source.kind]='unavailable';
    }
  }
  const receipt=ingestAliEvDomainRecords({
    stateDir,domain:'freight',records,
    source:{name:'Washington State Department of Transportation · Freight System Data',url:'https://data.wsdot.wa.gov/arcgis/rest/services/Shared/FreightSystemData/FeatureServer',retrieved_at:retrievedAt,evidence_state:'OBSERVED_VERIFIED_PLANNING_CONTEXT',data_status:'verified'}
  });
  return {
    schema:'evercraft.aliev.collector-receipt.v1',
    collector:'washington_freight_context',
    source_status:Object.values(sourceStates).every(x=>x==='unavailable')?'unavailable':records.length?'connected':'empty',
    source_states:sourceStates,
    records:records.length,
    query_anchor:{latitude:lat,longitude:lon,radius_miles:15},
    ingest:receipt,
    retrieved_at:retrievedAt
  };
}

export async function refreshWashingtonSiteDomains({
  stateDir,latitude,longitude,fetchImpl=fetch,retrievedAt=new Date().toISOString()
}={}){
  const results={};
  for(const [key,fn] of [
    ['traffic',collectWashingtonTraffic],
    ['utility_service_area',collectWashingtonUtilityServiceArea],
    ['freight',collectWashingtonFreight]
  ]){
    try{
      results[key]=await fn({stateDir,latitude,longitude,fetchImpl,retrievedAt});
    }catch(error){
      results[key]={
        schema:'evercraft.aliev.collector-receipt.v1',
        collector:key==='traffic'?'washington_traffic_aadt':key==='freight'?'washington_freight_context':'washington_utility_service_area',
        source_status:'unavailable',
        records:0,
        error:error instanceof Error?error.message:String(error),
        retrieved_at:retrievedAt
      };
    }
  }
  return {
    schema:'evercraft.aliev.site-refresh-receipt.v1',
    state:'WA',
    collectors:results,
    refreshed_at:retrievedAt
  };
}

export async function refreshOwnedAliEvSiteDomains({
  stateDir,state,latitude,longitude,fetchImpl=fetch,retrievedAt=new Date().toISOString()
}={}){
  const region=clean(state).toUpperCase();
  if(region==='WA')return await refreshWashingtonSiteDomains({stateDir,latitude,longitude,fetchImpl,retrievedAt});
  return {
    schema:'evercraft.aliev.site-refresh-receipt.v1',
    state:region,
    collectors:{},
    refreshed_at:retrievedAt,
    semantics:'No owned live collector is connected for this geography yet; stored domain evidence remains available and missing live layers remain explicit.'
  };
}
