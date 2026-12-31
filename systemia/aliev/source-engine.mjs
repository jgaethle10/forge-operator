import { queryAliEvDomain, queryAliEvLegacyEntityPage } from './domain-store.mjs';
import { inspectLegacyAliEvGlobalLayerRecovery, projectLegacyAliEvGlobalRecord } from '../migrations/base44-exit/aliev-domain-adapter.mjs';

const REQUIRED_DOMAINS=[
  'geocoding','charging_inventory','traffic','traffic_temporal','utility_service_area','utility_tariff','incentives',
  'parcel_planning','local_ev_stock','observed_sessions','freight','dwell_context','deep_market_evidence','provenance'
];
const clean=(v)=>String(v??'').trim();
const arr=(v)=>Array.isArray(v)?v:[];
const n=(v)=>{if(v===null||v===undefined||String(v).trim()==='')return null;const x=Number(v);return Number.isFinite(x)?x:null;};

function publicRecord(row){
  const { _meta, _distance_miles, ...record }=row||{};
  const distance=n(_distance_miles);
  if(distance!==null && record.distance_miles===undefined) record.distance_miles=Math.round(distance*100)/100;
  if(_meta?.source){
    if(!record.source_name&&_meta.source.name) record.source_name=_meta.source.name;
    if(!record.source_url&&_meta.source.url) record.source_url=_meta.source.url;
    if(!record.source_vintage&&_meta.source.vintage) record.source_vintage=_meta.source.vintage;
    if(!record.evidence_state&&_meta.source.evidence_state) record.evidence_state=_meta.source.evidence_state;
    if(!record.data_status&&_meta.source.data_status) record.data_status=_meta.source.data_status;
  }
  if(!record.source_retrieved_at&&_meta?.retrieved_at) record.source_retrieved_at=_meta.retrieved_at;
  return record;
}
function coverage(state,count,sourceStatus){
  return {state,record_count:count,source_status:sourceStatus||null};
}
function refs(rows){
  const out=new Set();
  for(const row of rows){
    const url=clean(row?.source_url||row?._meta?.source?.url);
    if(/^https?:\/\//i.test(url)) out.add(url);
  }
  return [...out];
}
function records(stateDir,domain,query){
  return queryAliEvDomain({stateDir,domain,...query}).map(publicRecord);
}
function parsedMs(value){
  const ms=Date.parse(clean(value));
  return Number.isFinite(ms)?ms:null;
}
function timestamp(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value))return null;
 const day=value.slice(0,10),d=Date.parse(day+'T00:00:00Z');
 if(!Number.isFinite(d)||new Date(d).toISOString().slice(0,10)!==day)return null;
 const t=Date.parse(value);return Number.isFinite(t)?t:null;
}
function boundary(value){
 if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)){
  const t=Date.parse(value+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===value?t:null;
 }
 return timestamp(value);
}
export function buildSessionFreshness(rows,collectedAt,{freshScanMinutes=90}={}){
 if(!Array.isArray(rows)||!Number.isFinite(freshScanMinutes)||freshScanMinutes<0)throw Error('session_freshness_inputs_invalid');
 const now=timestamp(collectedAt);if(now===null)throw Error('session_freshness_clock_invalid');
 let local=null,latest=null,periodEnd=null,periodStart=null,aggregateCount=0,eventCount=0,heldCount=0,futureRetrievalCount=0;
 const max=(a,b)=>a===null?b:b===null?a:Math.max(a,b);
 const iso=v=>v===null?null:new Date(v).toISOString();
 for(const row of rows){
  if(!row||typeof row!=='object'||Array.isArray(row)){heldCount++;continue;}
  // Local record timestamps are not authenticated publisher scans.
  const retrieved=timestamp(row.source_retrieved_at??row.retrieved_at);
  if(retrieved!==null){if(retrieved<=now)local=max(local,retrieved);else futureRetrievalCount++;}
  if(/^(?:estimated|modeled|retired)(?:_|$)/i.test(String(row.data_status??''))||/^(?:estimated|modeled)(?:_|$)/i.test(String(row.evidence_state??''))){heldCount++;continue;}
  if(row.aggregate_key!=null||row.period_granularity!=null||row.period_start!=null||row.period_end!=null){
   const start=boundary(row.period_start),end=boundary(row.period_end);
   if(start===null||start>now||(row.period_end!=null&&(end===null||end<=start))){heldCount++;continue;}
   aggregateCount++;periodStart=max(periodStart,start);periodEnd=max(periodEnd,end);continue;
  }
  // Only explicitly dated event evidence, not source_vintage, modification time, or an aggregate boundary.
  const start=timestamp(row.session_start),end=timestamp(row.session_end);
  if((row.session_start!=null&&start===null)||(row.session_end!=null&&end===null)||(start!==null&&end!==null&&end<start)||(start!==null&&start>now)||(end!==null&&end>now)||(start===null&&end===null)||!String(row.source_ref??row.source_url??'').trim()){heldCount++;continue;}
  const status=String(row.session_status??'').toUpperCase();
  if(!['PAID','ROAMING','DISCONNECTED'].includes(status)){heldCount++;continue;}
  latest=max(latest,max(start,end));eventCount++;
 }
 const age=local===null?null:Math.floor((now-local)/60000);
 return {
  schema:'evercraft.rivet.session-freshness.v1',
  refreshed_at:null,refresh_age_minutes:null,latest_observed_at:iso(latest),
  freshness_state:!rows.length?'NO_OBSERVED_ROWS':'UNKNOWN',
  fresh_scan_threshold_minutes:freshScanMinutes,observed_record_count:rows.length,
  last_local_retrieval_at:iso(local),local_retrieval_age_minutes:age,
  local_retrieval_state:local===null?'UNKNOWN':age<=freshScanMinutes?'RECENT_LOCAL_METADATA':'STALE_LOCAL_METADATA',
  source_scan_receipt_verified:false,current_coverage_verified:false,
  latest_aggregate_period_start:iso(periodStart),latest_aggregate_period_end:iso(periodEnd),
  aggregate_records:aggregateCount,explicit_event_timestamp_records:eventCount,held_timestamp_records:heldCount,future_retrieval_records:futureRetrievalCount,
  semantics:'Local retrieval metadata is not a verified source refresh. Aggregate period boundaries are not event timestamps, and may extend past the report date. Only explicit dated, source-linked valid-status event timestamps contribute to latest_observed_at. Missing is not zero.'
 };
}

export async function censusOnelineGeocode(address,{fetchImpl=fetch,endpoint='https://geocoding.geo.census.gov/geocoder/geographies/onelineaddress'}={}){
  const url=new URL(endpoint);
  url.searchParams.set('address',clean(address));
  url.searchParams.set('benchmark','Public_AR_Current');
  url.searchParams.set('vintage','Current_Current');
  url.searchParams.set('format','json');
  const response=await fetchImpl(url,{headers:{accept:'application/json','user-agent':'Evercraft-AliEV/1.0'}});
  if(!response.ok) throw new Error('geocoder_http_'+response.status);
  const body=await response.json();
  const match=body?.result?.addressMatches?.[0];
  if(!match) throw new Error('geocoder_no_match');
  const components=match.addressComponents||{};
  const lat=n(match.coordinates?.y),lon=n(match.coordinates?.x);
  if(lat===null||lon===null) throw new Error('geocoder_coordinates_missing');
  return {
    matched_address:clean(match.matchedAddress||address),
    latitude:lat,
    longitude:lon,
    state:clean(components.state),
    postal_code:clean(components.zip),
    city:clean(components.city),
    source_name:'US Census Geocoder',
    source_url:url.origin+url.pathname,
    evidence_state:'OFFICIAL_GEOCODE',
  };
}

// Candidate selection only; distinct stored records may represent overlapping source periods.
export function reviewMatchedUsage(spatial,linked){
 const matched=new Map();
 for(const [origin,rows] of [['spatial',spatial],['station_link',linked]]){
  rows.forEach((row,i)=>{
   // Store record identity, not a potentially shared publisher aggregate label.
   const key=typeof row.record_key==='string'&&row.record_key.trim()?`record:${row.record_key}`:`unresolved:${origin}:${i}`;
   if(!matched.has(key))matched.set(key,row);
  });
 }
 return {rows:[...matched.values()].slice(0,60),distinct_candidate_records:matched.size,response_capped:matched.size>60};
}

export async function buildOwnedAliEvSiteSnapshot({
  address,
  domainStateDir,
  geocode=censusOnelineGeocode,
  refreshDomains=async()=>null,
  now=()=>new Date().toISOString(),
}={}){
  if(!clean(address)) throw new Error('address_required');
  if(!domainStateDir) throw new Error('domainStateDir is required');
  const geo=await geocode(address);
  const latitude=n(geo?.latitude),longitude=n(geo?.longitude);
  if(latitude===null||longitude===null) throw new Error('geocoding_coordinates_required');
  const state=clean(geo?.state);
  const postal=clean(geo?.postal_code);
  const collectedAt=now();
  const liveRefresh=await refreshDomains({stateDir:domainStateDir,state,latitude,longitude,retrievedAt:collectedAt});
  const near=(domain,radiusMiles,limit=50)=>records(domainStateDir,domain,{latitude,longitude,radiusMiles,limit});
  const regional=(domain,limit=50)=>records(domainStateDir,domain,{state,limit});
  const postalRows=(domain,limit=50)=>{
    const exact=postal?records(domainStateDir,domain,{postalCode:postal,limit}):[];
    return exact.length?exact:regional(domain,limit);
  };

  const chargers=near('charging_inventory',15,80);
  const traffic=near('traffic',15,40);
  const trafficProfiles=near('traffic_temporal',20,40);
  const spatialObservedUsage=near('observed_sessions',20,60);
  const nearbyChargerIds=new Set(chargers.flatMap((row)=>[
    clean(row.external_id),clean(row.station_external_id),clean(row.source_id),clean(row.id)
  ]).filter(Boolean));
  const linkedObservedUsage=nearbyChargerIds.size
    ? records(domainStateDir,'observed_sessions',{
        limit:500,
        predicate:(row)=>nearbyChargerIds.has(clean(row.station_external_id||row.charger_external_id||row.source_id))
      })
    : [];
  const usageSelection=reviewMatchedUsage(spatialObservedUsage,linkedObservedUsage);
  const observedUsage=usageSelection.rows;
  const sessionFreshness=buildSessionFreshness(observedUsage,collectedAt);
  const nearbyUtilityAreas=near('utility_service_area',0.5,30);
  const utilityAreas=nearbyUtilityAreas.length?nearbyUtilityAreas:postalRows('utility_service_area',30);
  const tariffs=postalRows('utility_tariff',40);
  const incentives=regional('incentives',60);
  const parcel=near('parcel_planning',1.5,20);
  const stock=regional('local_ev_stock',20);
  const freight=near('freight',30,50);
  const dwell=near('dwell_context',15,50);
  const market=regional('deep_market_evidence',50);

  const allRows=[...chargers,...traffic,...trafficProfiles,...observedUsage,...utilityAreas,...tariffs,...incentives,...parcel,...stock,...freight,...dwell,...market];
  const sourceRefs=[clean(geo?.source_url),...refs(allRows)].filter(Boolean);
  const sourceRecordIds=allRows.map((row,i)=>clean(
    row.record_key||row.external_id||row.aggregate_key||row.profile_key||row.snapshot_key||row.evidence_key||row.id||('owned-domain-'+i)
  )).filter(Boolean);

  const domains={
    geocoding:coverage('CONNECTED',1,clean(geo?.source_name)||'owned_geocoder'),
    charging_inventory:coverage(chargers.length?'CONNECTED':'NOT_OBSERVABLE',chargers.length,chargers.length?'owned_domain_store':'no_records_in_radius'),
    traffic:coverage(traffic.length?'CONNECTED':'NOT_OBSERVABLE',traffic.length,traffic.length?'owned_domain_store':'no_records_in_radius'),
    traffic_temporal:coverage(trafficProfiles.length?'CONNECTED':'NOT_OBSERVABLE',trafficProfiles.length,trafficProfiles.length?'owned_domain_store':'no_records_in_radius'),
    utility_service_area:coverage(utilityAreas.length?'CANDIDATE_PRESENT_NOT_SERVICE_POINT_VERIFIED':'NOT_OBSERVABLE',utilityAreas.length,utilityAreas.length?'owned_domain_store':'no_matching_records'),
    utility_tariff:coverage(tariffs.length?'CONNECTED_CANDIDATE_NOT_SERVICE_POINT_VERIFIED':'NOT_OBSERVABLE',tariffs.length,tariffs.length?'owned_domain_store':'no_matching_records'),
    incentives:coverage(incentives.length?'CONNECTED_ELIGIBILITY_UNVERIFIED':'NOT_OBSERVABLE',incentives.length,incentives.length?'owned_domain_store':'no_matching_records'),
    parcel_planning:coverage(parcel.length?'CONNECTED':'NOT_OBSERVABLE',parcel.length,parcel.length?'owned_domain_store':'no_records_in_radius'),
    local_ev_stock:coverage(stock.length?'STATE_LEVEL_PROXY_ONLY':'NOT_OBSERVABLE',stock.length,stock.length?'owned_domain_store':'no_matching_records'),
    observed_sessions:coverage(observedUsage.length?'USAGE_RECORDS_PRESENT_REVIEW_REQUIRED':'NOT_OBSERVABLE',observedUsage.length,observedUsage.length?'owned_domain_store_candidates_not_source_verified':'no_matching_local_candidates'),
    freight:coverage(freight.length?'REGIONAL_EVIDENCE_PRESENT_ADDRESS_BINDING_UNVERIFIED':'NOT_OBSERVABLE',freight.length,freight.length?'owned_domain_store':'no_records_in_radius'),
    dwell_context:coverage(dwell.length?'CONTEXT_PRESENT':'NOT_OBSERVABLE',dwell.length,dwell.length?'owned_domain_store':'no_records_in_radius'),
    deep_market_evidence:coverage(market.length?'CONNECTED':'NOT_OBSERVABLE',market.length,market.length?'owned_domain_store':'no_matching_records'),
    provenance:coverage(sourceRefs.length?'CONNECTED':'PARTIAL',sourceRefs.length,sourceRefs.length?'owned_domain_provenance':'geocoder_only')
  };

  return {
    response_profile:'rivet_report_snapshot_v1',
    evidence_state:'SOURCE_BACKED_OWNED_DOMAIN_ENGINE',
    access_policy:{tier:'team',commercial_access:true,authority:'systemia_machine'},
    matched_address:clean(geo?.matched_address||address),
    requested_address:clean(address),
    latitude,longitude,state,postal_code:postal,city:clean(geo?.city),
    retrieved_at:collectedAt,
    source_coverage_manifest:{
      schema:'evercraft.rivet.source-coverage.v1',
      generated_at:collectedAt,
      domains,
      semantics:'Every report-relevant source domain is explicit. Missing is never zero; candidate utility, tariff and incentive records remain unverified until site-specific eligibility is confirmed.'
    },
    coverage_contract:{
      utility_service_area:{state:domains.utility_service_area.state},
      utility_tariff:{state:domains.utility_tariff.state},
      sessions_utilization:{state:domains.observed_sessions.state},
    },
    traffic,
    traffic_profiles:trafficProfiles,
    traffic_source_status:domains.traffic.state,
    traffic_source_name:clean(traffic[0]?.source_name)||null,
    traffic_source_url:clean(traffic[0]?.source_url)||null,
    chargers,
    site_screening_scope:{schema:'evercraft.aliev.site-screening-scope.v1',charging_inventory_radius_miles:15,charging_inventory_limit:80,complete_inventory_verified:false},
    charger_source_status:domains.charging_inventory.state,
    charger_source_name:clean(chargers[0]?.source_name)||null,
    nearby_observed_usage:observedUsage,
    session_freshness:sessionFreshness,
    observed_usage_join:{spatial_records:spatialObservedUsage.length,station_linked_records:linkedObservedUsage.length,nearby_charger_ids:nearbyChargerIds.size,distinct_candidate_records:usageSelection.distinct_candidate_records,response_capped:usageSelection.response_capped,upstream_query_limits: {spatial:60,station_linked:500},complete_source_coverage_verified:false},
    session_evidence_review:{
      schema:'evercraft.aliev.site-session-evidence-review.v1',
      state:domains.observed_sessions.state,
      returned_candidate_records:observedUsage.length,
      observed_session_total:null,
      source_authenticity_verified:false,
      cross_source_overlap_reconciled:false,
      commercial_rights_verified:false,
      current_coverage_verified:false,
      verified_diligence_signal:false,
      semantics:'Matched stored records are candidates, not verified site usage or independent sessions. Record identity deduplicates the join only; overlapping sources and periods may represent the same charging activity.'
    },
    utility_service_area_candidates:utilityAreas,
    utility_rate_candidates:tariffs,
    utility_rate_candidate_utilities:[...new Set(tariffs.map(x=>clean(x.utility_name)).filter(Boolean))],
    utility_rate_source_status:domains.utility_tariff.state,
    incentives,
    incentive_source_status:domains.incentives.state,
    parcel_planning:parcel,
    site_diligence:parcel.length?{records:parcel,evidence_state:'SOURCE_BACKED'}:null,
    local_ev_stock:stock[0]||null,
    local_ev_stock_status:domains.local_ev_stock.state,
    freight_context:freight,
    dwell_anchors:dwell,
    dwell_source_status:domains.dwell_context.state,
    deep_market_evidence:market,
    deep_evidence_semantics:'Owned domain records retain their source and evidence-state metadata; absence is not evidence of zero.',
    source_record_ids:sourceRecordIds,
    source_refs:[...new Set(sourceRefs)],
    owned_domain_engine:{
      schema:'evercraft.aliev.owned-domain-engine.v1',
      required_domains:REQUIRED_DOMAINS.length,
      queried_at:collectedAt,
      precomputed_snapshot_required:false,
      live_refresh:liveRefresh,
    }
  };
}

/** Owner-local historical review library only. No network, route, live refresh or entitlement. */
export function inspectOwnedAliEvGlobalLayer({stateDir,entityName,limit=50,cursor=null}={}){
  if(typeof stateDir!=='string'||!stateDir.trim())throw Error('global_review_state_dir_required');
  if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('global_review_limit_invalid');
  const layer=inspectLegacyAliEvGlobalLayerRecovery().layers.find(x=>x.entity===entityName);
  if(!layer?.owned_adapter_domain)throw Error('global_review_entity_not_mapped');
  const base={schema:'evercraft.aliev.global-layer-review.v1',entity:entityName,kind:layer.kind,domain:layer.owned_adapter_domain,requested_limit:limit,order:'retrieval_desc_then_record_key_not_observation_date',source_total:null,latest_observed_at:null,current_coverage_verified:false,commercial_rights_verified:false,commercial_release_authorized:false,execution_authorized:false};
  try{
    const page=queryAliEvLegacyEntityPage({stateDir,domain:layer.owned_adapter_domain,entityName,limit,cursor});
    const rows=[];
    for(const record of page.rows){
      const projection=projectLegacyAliEvGlobalRecord(entityName,record);
      if(projection)rows.push(projection);
    }
    return {...base,state:rows.length?'HISTORICAL_REVIEW_ONLY':page.rows.length?'WITHHELD_STRUCTURAL_REVIEW':'NO_MATCHING_LOCAL_ROWS',response_capped:page.response_capped,next_cursor:page.next_cursor,examined_count:page.rows.length,returned_count:rows.length,withheld_count:page.rows.length-rows.length,read_metrics:{objects_read:page.objects_read,index_bytes:page.index_bytes},rows};
  }catch(e){
    const reason=e?.message;
    const state=reason==='global_review_cursor_stale'?'HELD_STALE_CURSOR':reason==='global_review_cursor_scope_mismatch'||reason==='global_review_cursor_invalid'?'HELD_INVALID_CURSOR':'HELD_LOCAL_READ_FAILED';
    return {...base,state,response_capped:null,next_cursor:null,examined_count:null,returned_count:null,withheld_count:null,read_metrics:null,rows:[]};
  }
}

// Active AliEV review projection, not a legacy report replacement or a paid fulfillment path.
export function buildAliEvSiteEvidenceReview({snapshot,expectedAddress}={}){
 const addr=v=>typeof v==='string'&&v.trim().length>0&&v.length<=512?v.trim().replace(/\s+/g,' ').toLowerCase():null;
 const expected=addr(expectedAddress);
 if(!expected)throw Error('aliev_review_expected_address_required');
 const base={schema:'evercraft.aliev.single-site-evidence-review.v1',product_id:'aliev-site-opportunity-snapshot-v1',scope:'single_site_evidence_review',offer_binding_verified:false,commercial_rights_verified:false,source_authenticity_verified:false,delivery_authorized:false,complete_three_node_pilot:false,verified_diligence_signal:false};
 const matched=addr(snapshot?.matched_address),requested=addr(snapshot?.requested_address);
 if(!matched||!requested||matched!==expected||requested!==expected)return {...base,state:'HELD_ADDRESS_BINDING',address_review:'exact_text_match_required',sections:[]};
 const manifest=snapshot?.source_coverage_manifest;
 if(manifest?.schema!=='evercraft.rivet.source-coverage.v1'||!manifest.domains||!REQUIRED_DOMAINS.every(k=>typeof manifest.domains[k]?.state==='string'&&manifest.domains[k].state.trim()))return {...base,state:'HELD_SOURCE_MANIFEST',address_review:'text_match_only_not_parcel_identity',sections:[]};
 const review=snapshot?.session_evidence_review,fresh=snapshot?.session_freshness,usage=snapshot?.nearby_observed_usage;
 const expectedSessionState=Array.isArray(usage)&&usage.length?'USAGE_RECORDS_PRESENT_REVIEW_REQUIRED':'NOT_OBSERVABLE';
 const countOk=Array.isArray(usage)&&review?.returned_candidate_records===usage.length&&manifest.domains.observed_sessions.record_count===usage.length;
 if(!countOk||review?.schema!=='evercraft.aliev.site-session-evidence-review.v1'||review.state!==expectedSessionState||manifest.domains.observed_sessions.state!==expectedSessionState||snapshot.coverage_contract?.sessions_utilization?.state!==expectedSessionState||review.observed_session_total!==null||review.verified_diligence_signal!==false||fresh?.source_scan_receipt_verified!==false||fresh.refreshed_at!==null||fresh.refresh_age_minutes!==null||fresh.current_coverage_verified!==false)return {...base,state:'HELD_SESSION_CONTRACT',address_review:'text_match_only_not_parcel_identity',sections:[]};
 const iso=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v))return null;const n=Date.parse(v);return Number.isFinite(n)&&new Date(n).toISOString()===v?v:null;};
 let recomputed;
 try{recomputed=buildSessionFreshness(usage,snapshot.retrieved_at);}catch{return {...base,state:'HELD_SESSION_TIMESTAMP_MISMATCH',address_review:'text_match_only_not_parcel_identity',sections:[]};}
 const comparable=['refreshed_at','refresh_age_minutes','latest_observed_at','freshness_state','last_local_retrieval_at','latest_aggregate_period_start','latest_aggregate_period_end','observed_record_count'];
 if(comparable.some(k=>fresh[k]!==recomputed[k]))return {...base,state:'HELD_SESSION_TIMESTAMP_MISMATCH',address_review:'text_match_only_not_parcel_identity',sections:[]};
 const sections=REQUIRED_DOMAINS.map(domain=>{
  const d=manifest.domains[domain];
  const count=Number.isSafeInteger(d.record_count)&&d.record_count>=0?d.record_count:null;
  return {domain,state:domain==='observed_sessions'?expectedSessionState:count===null?'UNKNOWN_RECORD_COUNT':count===0?'NO_RETURNED_RECORDS':'RETURNED_RECORDS_REVIEW_REQUIRED',returned_record_count:count,source_claims_verified:false};
 });
 return {...base,state:'HUMAN_REVIEW_REQUIRED',address_review:'text_match_only_not_parcel_identity',site_address:snapshot.matched_address,sections,session_evidence:{state:expectedSessionState,returned_candidate_records:usage.length,observed_session_total:null,verified_source_refresh_at:null,local_retrieval_metadata_at:iso(recomputed.last_local_retrieval_at),latest_explicit_event_timestamp:iso(recomputed.latest_observed_at),aggregate_period_end:iso(recomputed.latest_aggregate_period_end),cross_source_overlap_reconciled:false,labels:{refresh:'Verified source refresh unavailable',observations:recomputed.latest_observed_at?'Explicit event timestamp in stored evidence; not verified live coverage':'Actual event timestamp unavailable',aggregate_period:'Aggregate coverage boundary, not a charging event'}},next_review:['Confirm exact parcel or host site identity','Verify source lineage, geographic scope and commercial rights','Resolve charging inventory, observation overlap and actual source freshness','Confirm utility, tariff, traffic and planning evidence for the exact site','Confirm purchased offer and human delivery review']};
}

// Review-only publisher claims; never merge planned projects into operating inventory.
export function reviewAliEvProjectLifecycleClaims(claims){
 const base={schema:'evercraft.aliev.project-lifecycle-review.v1',source_claims_verified:false,commissioned_capacity_verified:false,operating_port_total:null,planned_port_total:null,complete_inventory_verified:false,commercial_release_authorized:false};
 if(claims===undefined)return {...base,state:'NOT_PROVIDED',projects:[]};
 if(!Array.isArray(claims)||claims.length>100)return {...base,state:'HELD_INVALID_CLAIMS',projects:[]};
 const statuses=new Set(['WITHDRAWN','AWARDED_NOT_COMMISSIONED','PROCEEDING_CONSTRUCTION','COMPONENT_COMPLETE_CHARGING_UNVERIFIED','OPERATOR_LISTED','PLANNED_NOT_COMMISSIONED','COMMISSIONING_REPORTED','UNKNOWN']);
 const kinds=new Set(['DC_FAST','LEVEL_2','OTHER','UNKNOWN']);
 const groups=new Map();
 for(const c of claims){
  if(!c||typeof c.project_id!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,95}$/.test(c.project_id)||!statuses.has(c.lifecycle_claim)||!kinds.has(c.charging_class)||typeof c.source_date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(c.source_date)||!Number.isFinite(Date.parse(c.source_date))||new Date(c.source_date).toISOString().slice(0,10)!==c.source_date||!(c.reported_ports===null||Number.isSafeInteger(c.reported_ports)&&c.reported_ports>=0&&c.reported_ports<=100000)||typeof c.source_url!=='string'||c.source_url.length>2048)return {...base,state:'HELD_INVALID_CLAIMS',projects:[]};
  // Intentionally admit only simple HTTPS DNS origins; no credential, port, whitespace or backslash.
  const match=/^https:\/\/((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:[/?#][^\s\\]*)?$/i.exec(c.source_url);
  if(!match||match[1].length>253)return {...base,state:'HELD_INVALID_CLAIMS',projects:[]};
  const key=c.project_id.toLowerCase();
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push({lifecycle_claim:c.lifecycle_claim,charging_class:c.charging_class,reported_ports:c.reported_ports,source_date:c.source_date,source_origin:'https://'+match[1].toLowerCase()});
 }
 const projects=[...groups].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([project_id,rows])=>{
  const claims=[...new Map(rows.map(r=>[JSON.stringify(r),r])).values()].sort((a,b)=>JSON.stringify(a)<JSON.stringify(b)?-1:JSON.stringify(a)>JSON.stringify(b)?1:0);
  const distinct=new Set(claims.map(r=>JSON.stringify([r.lifecycle_claim,r.charging_class,r.reported_ports])));
  return {project_id,state:distinct.size>1?'REVIEW_MULTIPLE_CLAIMS':'SINGLE_CLAIM_REVIEW_REQUIRED',claims,source_identity_verified:false,operating_ports_verified:null};
 });
 return {...base,state:projects.length?'HUMAN_REVIEW_REQUIRED':'NO_CLAIMS_RETURNED',projects};
}

// Existing $250 three-node pilot: internal review only, never payment or fulfillment authority.
export function buildAliEvOpportunityPackReview({market,nodes}={}){
 const base={schema:'evercraft.aliev.opportunity-pack-review.v1',product_id:'aliev-site-opportunity-snapshot-v1',intended_offer:'opportunity_pack_250',scope:'three_node_research_review',offer_binding_verified:false,market_membership_verified:false,exact_site_identities_verified:false,source_rights_verified:false,independent_evidence_review_verified:false,comparable_complete_inventory_verified:false,observed_session_total:null,opportunity_ranking:null,delivery_authorized:false,complete_three_node_pilot:false};
 const cleanText=v=>typeof v==='string'&&v.trim()&&v.length<=512?v.trim():null;
 const normalized=v=>cleanText(v)?.replace(/\s+/g,' ').toLowerCase()??null;
 const held=state=>({...base,state,nodes:[],comparison:[]});
 if(!cleanText(market)||!Array.isArray(nodes)||nodes.length!==3)return held('HELD_THREE_NODE_SCOPE');
 const ids=nodes.map(n=>normalized(n?.node_id)),addresses=nodes.map(n=>normalized(n?.expectedAddress));
 if(ids.some(v=>!v)||addresses.some(v=>!v)||new Set(ids).size!==3||new Set(addresses).size!==3)return held('HELD_DISTINCT_NODE_BINDING');
 const reviews=[],centers=[],times=[],originSets=[],keys=[];
 for(const node of nodes){
  const snap=node.snapshot;
  const review=buildAliEvSiteEvidenceReview({snapshot:snap,expectedAddress:node.expectedAddress});
  if(review.state!=='HUMAN_REVIEW_REQUIRED')return held('HELD_NODE_EVIDENCE');
  const lat=snap.latitude,lon=snap.longitude;
  if(typeof lat!=='number'||typeof lon!=='number'||!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return held('HELD_NODE_LOCATION');
  centers.push(lat.toFixed(6)+','+lon.toFixed(6));
  const clock=Date.parse(snap.retrieved_at);
  if(!Number.isFinite(clock))return held('HELD_NODE_CAPTURE_TIME');
  times.push(clock);
  const scope=snap.site_screening_scope;
  if(scope?.schema!=='evercraft.aliev.site-screening-scope.v1'||scope.charging_inventory_radius_miles!==15||scope.charging_inventory_limit!==80||scope.complete_inventory_verified!==false||!Array.isArray(snap.chargers)||snap.chargers.length>80||snap.source_coverage_manifest.domains.charging_inventory.record_count!==snap.chargers.length)return held('HELD_INVENTORY_SCOPE');
  const keySet=rows=>new Set(rows.map(x=>typeof x?.record_key==='string'&&x.record_key.trim()?x.record_key:null).filter(Boolean));
  keys.push({chargers:keySet(snap.chargers),usage:keySet(snap.nearby_observed_usage)});
  const origins=new Set();
  // Origins only: never expose raw source references, credential-bearing URLs, query strings or raw records.
  for(const url of Array.isArray(snap.source_refs)?snap.source_refs.slice(0,500):[]){
   if(typeof url!=='string'||url.length>2048)continue;
   try{const u=new URL(url);if(u.protocol==='https:'&&!u.username&&!u.password)origins.add(u.origin);}catch{}
  }
  originSets.push(origins);
  reviews.push({node_id:cleanText(node.node_id),site_address:review.site_address,local_snapshot_captured_at:new Date(clock).toISOString(),sections:review.sections,session_evidence:review.session_evidence,source_origins:[...origins].sort(),source_register_complete:false,inventory_candidate_count:snap.chargers.length,inventory_count_semantics:'Returned records in a 15 mile radius, not verified operating stations or complete inventory',inventory_limit_reached:snap.chargers.length===80,project_lifecycle_review:reviewAliEvProjectLifecycleClaims(node.projectLifecycleClaims)});
 }
 if(new Set(centers).size!==3)return held('HELD_DISTINCT_NODE_LOCATION');
 // A common capture window is a review policy, not evidence that source vintages align.
 const skew=Math.max(...times)-Math.min(...times);
 if(skew>24*60*60*1000)return held('HELD_CAPTURE_WINDOW');
 const intersection=(a,b)=>[...a].filter(k=>b.has(k)).length;
 const comparison=[];
 for(let i=0;i<3;i++)for(let j=i+1;j<3;j++){
  comparison.push({node_ids:[reviews[i].node_id,reviews[j].node_id],shared_inventory_record_keys:intersection(keys[i].chargers,keys[j].chargers),shared_usage_record_keys:intersection(keys[i].usage,keys[j].usage),shared_project_claim_ids:intersection(new Set(reviews[i].project_lifecycle_review.projects.map(p=>p.project_id)),new Set(reviews[j].project_lifecycle_review.projects.map(p=>p.project_id))),project_identity_reconciled:false,overlap_reconciled:false,semantics:'Shared stored keys are a lower-bound overlap signal, not a complete cross-source reconciliation; do not add node totals.'});
 }
 return {...base,state:'HUMAN_REVIEW_REQUIRED',market:cleanText(market),nodes:reviews,comparison,local_capture_span_minutes:skew/60000,common_capture_window_hours:24,source_origins:[...new Set(originSets.flatMap(s=>[...s]))].sort(),source_register_complete:false,source_vintages_aligned:false,inventory_and_session_totals_additive:false,next_review:['Confirm the three agreed nodes belong to one market or corridor and resolve exact site identities','Independently verify current inventory, corridor eligibility, source vintages and rights','Reconcile shared stations, charging observations and coverage gaps before any comparison of demand','Verify utility, tariff, traffic and zoning context; document reversal conditions','Bind the purchased offer, complete buyer-specific review and confirm delivery capacity']};
}
