import { createHash } from 'node:crypto';
import { normalizeUsState, inferUsAddressParts } from '../../aliev/geo-normalization.mjs';
export { normalizeUsState } from '../../aliev/geo-normalization.mjs';

const clean=(v)=>String(v??'').trim();
const lower=(v)=>clean(v).toLowerCase();
const clone=(v)=>structuredClone(v||{});

export const ALIEV_LEGACY_DOMAIN_MAP={
  EVNationalChargePoint:'charging_inventory',
  EVObservedUsageAggregate:'observed_sessions',
  EVTrafficProfile:'traffic_temporal',
  EVOpsTariff:'utility_tariff',
  EVStateStockApproxAggregate:'local_ev_stock',
  // Distinct scope inside the existing owned domain store; not a statewide proxy.
  EVStockGeoAggregate:'ev_stock_geography',
  EVStockHistoryAggregate:'ev_stock_geography',
  EVAdoptionAggregate:'ev_stock_geography',
  SingaporeEVStockMonthly:'ev_stock_geography',
  JapanEVStockAggregate:'ev_stock_geography',
  AustraliaEVStockAggregate:'ev_stock_geography',
  UKEVStockAggregate:'ev_stock_geography',
  NZLightEVStockAnnual:'ev_stock_geography',
  EurostatEVStockAggregate:'ev_stock_geography',
  TaipeiEVStockMonthly:'ev_stock_geography',
  KoreaEVIndicator:'ev_market_indicator',
  // Archived planning rollups never enter operating inventory.
  MalaysiaEVChargerStateSnapshot:'ev_infrastructure_planning',
  EVRegistrationAggregate:'ev_registration_flow',
  MalaysiaEVRegistrationMonthly:'ev_registration_flow',
  RivetMarketEvidence:'deep_market_evidence',
  RivetExternalEvidence:'deep_market_evidence',
  RivetSiteBenchmark:'deep_market_evidence',
  RivetUtilityProgramEvidence:'deep_market_evidence',
  WashingtonNEVIAwardSite:'deep_market_evidence',
  EVOpsSourceRecord:'provenance',
};

// Historical GlobalEVExplorer contract (verified archive member, not a source registry or an ingest allowlist).
// Limits describe legacy query caps; they are not source counts or completeness evidence.
const HISTORICAL_GLOBAL_LAYERS=[
  [
    "JapanEVStockAggregate",
    "stock",
    100
  ],
  [
    "SingaporeEVStockMonthly",
    "stock",
    500
  ],
  [
    "MalaysiaEVRegistrationMonthly",
    "registrations",
    500
  ],
  [
    "NZLightEVStockAnnual",
    "stock",
    100
  ],
  [
    "AustraliaEVStockAggregate",
    "stock",
    150
  ],
  [
    "EurostatEVStockAggregate",
    "stock",
    100
  ],
  [
    "UKEVStockAggregate",
    "stock",
    100
  ],
  [
    "KoreaEVIndicator",
    "indicator",
    100
  ],
  [
    "TaipeiEVStockMonthly",
    "stock",
    100
  ],
  [
    "EVRegistrationAggregate",
    "registrations",
    250
  ],
  [
    "EVAdoptionAggregate",
    "stock",
    250
  ],
  [
    "EVStockHistoryAggregate",
    "stock",
    100
  ],
  [
    "EVStockGeoAggregate",
    "stock",
    100
  ],
  [
    "EVObservedUsageAggregate",
    "usage",
    100
  ],
  [
    "MalaysiaEVChargerStateSnapshot",
    "infrastructure",
    100
  ]
];
function inspectGlobalLayerRecovery(layers,routes){
 const rows=layers.map(([entity,kind,legacy_read_limit])=>({entity,kind,legacy_read_limit,owned_adapter_domain:Object.prototype.hasOwnProperty.call(routes,entity)?routes[entity]:null,coverage_state:Object.prototype.hasOwnProperty.call(routes,entity)?'adapter_route_exists_review_required':'exact_adapter_route_unmapped',raw_rows_verified:false,commercial_rights_verified:false}));
 return {schema:'evercraft.aliev.global-layer-recovery.v1',historical_source_sha256:'b9ba833ae1b3063899a40d9a40670ed02bb2cde56e717ff9dffa802dc5d7f80b',historical_layer_count:rows.length,exact_adapter_route_count:rows.filter(x=>x.owned_adapter_domain!==null).length,unmapped_layer_count:rows.filter(x=>x.owned_adapter_domain===null).length,current_coverage_verified:false,execution_authorized:false,commercial_release_authorized:false,layers:rows};
}
export function inspectLegacyAliEvGlobalLayerRecovery(){return inspectGlobalLayerRecovery(HISTORICAL_GLOBAL_LAYERS,ALIEV_LEGACY_DOMAIN_MAP);}

function migrationKey(entity,row,index){
  if(Object.hasOwn(INTERNATIONAL_LAYER_CONTRACTS,entity)){
    const c=INTERNATIONAL_LAYER_CONTRACTS[entity];
    const identity=[entity,row.country_code??null,c.scope,row[c.date||c.year||'reference_period'],...c.labels.map(k=>row[k]),...((c.optionalLabels||[]).filter(k=>!k.endsWith('_status_flag')).map(k=>row[k]??null)),row.source_name,row.source_url,row[c.indicator?'indicator_key':'aggregate_key']];
    return 'legacy:'+entity+':'+createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  }
  if(HISTORICAL_STOCK_ENTITIES.has(entity)){
    const us=entity==='EVStockHistoryAggregate',on=entity==='EVAdoptionAggregate';
    const identity=[entity,row.country_code,us?row.state_code:on?'Ontario':'national',us?row.county_name:on?row.geography_code:null,us?'county':on?'fsa':'national',on?row.period_end:row.reference_date,us?row.vehicle_class:on?null:row.vehicle_category,us||on?null:row.source_fuel_type,row.source_name,row.source_dataset_id??row.source_resource_id??row.source_document_code??null,row.aggregate_key];
    return 'legacy:'+entity+':'+createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  }
  if(entity==='EVRegistrationAggregate'||entity==='MalaysiaEVRegistrationMonthly'){
    const my=entity==='MalaysiaEVRegistrationMonthly';
    const period=my?row.reference_month.slice(0,7):row.reference_period.replace('-','');
    const identity=[entity,row.country_code,period,my?'national':row.geography_name,my?null:row.geography_dguid??null,my?null:row.geography_type??null,row.vehicle_type,my?row.source_fuel_type:row.fuel_type,row.source_name,my?row.source_dataset_id:row.source_table,my?null:row.source_vector??null,my?null:row.source_coordinate??null,my?null:row.statistic_name??null];
    return 'legacy:'+entity+':'+createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  }
  if(entity==='MalaysiaEVChargerStateSnapshot'){
    const identity=[row.country_code,row.state_name,row.source_name,row.source_url,row.dedup_slice_buffer_km,row.source_vintage_min,row.source_vintage_max,row.aggregate_key];
    return 'legacy:MalaysiaEVChargerStateSnapshot:'+createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  }
  if(entity==='EVStockGeoAggregate'){
    const identity=[row.country_code,row.region_code,row.geography_type,row.geography_code,row.reference_date,row.vehicle_class,row.source_name,row.source_dataset_id??null,row.source_resource_id,row.aggregate_key];
    return 'legacy:EVStockGeoAggregate:'+createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  }
  const candidates=[
    row?.external_id,row?.aggregate_key,row?.profile_key,row?.snapshot_key,
    row?.evidence_key,row?.benchmark_key,row?.station_external_id,row?.source_station_id,row?.id
  ].map(clean).filter(Boolean);
  return 'legacy:'+entity+':'+(candidates[0]||String(index));
}
function common(entity,row,index){
  const out=clone(row);
  const sourceRowSha256=clean(out._migration_row_sha256);
  delete out._migration_row_sha256;
  const inferred=inferUsAddressParts(out.address);
  const normalized=normalizeUsState(out.state||out.state_code||out.state_name||out.region_code);
  if(normalized)out.state=normalized;
  else if(inferred.state&&!out.state)out.state=inferred.state;
  if(!clean(out.postal_code)&&inferred.postal_code)out.postal_code=inferred.postal_code;
  out.record_key=migrationKey(entity,row,index);
  out.migration_lineage={
    schema:'evercraft.aliev.legacy-lineage.v1',
    source_platform:'base44',
    source_entity:entity,
    source_record_id:clean(row?.id)||null,
    migrated_record_key:out.record_key,
    source_row_sha256:sourceRowSha256||null,
  };
  return out;
}
function transform(entity,row,index){
  const out=common(entity,row,index);
  if(Object.hasOwn(INTERNATIONAL_LAYER_CONTRACTS,entity)){
    const c=INTERNATIONAL_LAYER_CONTRACTS[entity];
    delete out.state;delete out.postal_code;
    if(entity!=='AustraliaEVStockAggregate')delete out.state_code;
    out.evidence_state=c.indicator?'HISTORICAL_INDICATOR_SOURCE_REVIEW_REQUIRED':'HISTORICAL_STOCK_SOURCE_REVIEW_REQUIRED';
    out.commercial_rights_verified=false;out.current_coverage_verified=false;
    if(c.indicator){out.indicator_semantics='Source-native indicator, unit and denominator scope; not a vehicle count or inferred stock.';}
    else{
      out.stock_scope=c.scope;out.stock_reference_date=c.date?row[c.date]:null;out.stock_reference_year=c.year?row[c.year]:null;
      out.stock_semantics='Source-native dated registered stock. Preserve categories, flags, geography and vintage; missing is not zero, no cross-scope totals or inferred demand.';
      for(const k of c.counts)out[k]=row[k]??null;
    }
  }
  if(HISTORICAL_STOCK_ENTITIES.has(entity)){
    const us=entity==='EVStockHistoryAggregate',on=entity==='EVAdoptionAggregate';
    delete out.state;delete out.state_code;delete out.postal_code;
    if(us){out.state=row.state_code;out.state_code=row.state_code;}
    out.stock_scope=us?'county':on?'fsa':'national';
    out.stock_reference_date=on?row.period_end:row.reference_date;
    out.stock_semantics='Dated source-reported registered stock, not new registration flow, utilization or adoption percentage. Preserve scope, vehicle class and source fuel labels; no cross-scope summation.';
    out.evidence_state='HISTORICAL_STOCK_SOURCE_REVIEW_REQUIRED';
    out.commercial_rights_verified=false;out.current_coverage_verified=false;
    for(const key of us?['bev_count','phev_count','total_ev_count','non_ev_count','total_vehicle_count']:on?['bev_count','phev_count','total_ev_count']:['observed_count'])out[key]=row[key]??null;
  }
  if(entity==='EVRegistrationAggregate'||entity==='MalaysiaEVRegistrationMonthly'){
    const my=entity==='MalaysiaEVRegistrationMonthly';
    delete out.state;delete out.state_code;delete out.postal_code;
    out.evidence_state='HISTORICAL_REGISTRATION_FLOW_SOURCE_REVIEW_REQUIRED';
    out.registration_flow_count=my?row.registrations:row.registration_count;
    out.registration_flow_period=my?row.reference_month.slice(0,7):row.reference_period.replace('-','');
    out.registration_flow_granularity=my?'month':'quarter';
    out.registration_flow_semantics='Source-reported new registrations during a period; not registered stock, unique drivers, charging demand or adoption share. Source fuel labels remain unmodified.';
    out.commercial_rights_verified=false;out.current_coverage_verified=false;
  }
  if(entity==='MalaysiaEVChargerStateSnapshot'){
    // Remove accidental US normalization performed by common() on historical foreign state names.
    delete out.state;delete out.state_code;delete out.postal_code;
    out.evidence_state='HISTORICAL_PLANNING_SOURCE_REVIEW_REQUIRED';
    out.operational_status='not_asserted_operational';
    out.planning_semantics='Source-reported 2023–2024 existing/proposed charger counts, based on the 5 km representation slice; not current operating inventory, availability, or observed sessions.';
    out.commercial_rights_verified=false;out.current_coverage_verified=false;
    for(const key of ['ac_chargers','dc_chargers','source_layer_feature_count'])out[key]=row[key]??null;
  }
  if(entity==='EVStockGeoAggregate'){
    out.state='CA';out.postal_code=row.geography_code;
    out.stock_semantics='Dated registered vehicle stock for the exact ZIP and vehicle class; not registration flow, adoption share, charging demand or statewide stock.';
    out.evidence_state='HISTORICAL_STOCK_SOURCE_REVIEW_REQUIRED';
    out.commercial_rights_verified=false;
    out.current_coverage_verified=false;
    for(const key of ['bev_count','phev_count','total_ev_count'])out[key]=row[key]??null;
  }
  if(entity==='EVStateStockApproxAggregate'){
    out.state_name=clean(row?.state_name);
    out.state=normalizeUsState(row?.state_name||row?.state);
    out.bev_count=row?.bev_count_rounded??row?.bev_count??null;
    out.phev_count=row?.phev_count_rounded??row?.phev_count??null;
    out.total_light_duty_vehicles=row?.total_light_duty_vehicles_rounded??row?.total_light_duty_vehicles??null;
    out.evidence_state=clean(row?.evidence_state)||'STATE_LEVEL_PROXY_ONLY';
  }
  if(entity==='WashingtonNEVIAwardSite'){
    out.state='WA';
    out.evidence_state=clean(row?.evidence_state)||'AWARDED_PIPELINE_NOT_OPERATIONAL';
    out.operational_status='not_asserted_operational';
    out.guardrail='Award/funding evidence must not be promoted to operating charging inventory without separate energized-site verification.';
  }
  if(entity==='RivetUtilityProgramEvidence'){
    out.guardrail=clean(row?.eligibility_guardrail)||'Program/rate evidence is not site eligibility, tariff assignment, funding award, or observed utilization.';
  }
  if(entity==='EVOpsTariff'){
    out.tariff_assignment_status=clean(row?.tariff_assignment_status)||'UNCONFIRMED';
    out.guardrail=clean(row?.guardrail)||'Tariff record is candidate context until the exact serving utility, service class, voltage and applicability are verified.';
  }
  if(entity==='EVObservedUsageAggregate'){
    out.evidence_state=clean(row?.evidence_state)||'OBSERVED_AGGREGATE';
    out.session_semantics='Observed aggregate sessions are not unique vehicles and missing periods are not zero.';
  }
  if(entity==='EVNationalChargePoint'){
    out.evidence_state=clean(row?.evidence_state)||'PUBLIC_INVENTORY';
  }
  if(entity==='EVOpsSourceRecord'){
    out.evidence_state=clean(row?.evidence_state)||clean(row?.data_status)||'SOURCE_RECORD';
  }
  return out;
}

// Admission of observed aggregates only; excluded originals remain in archival custody.
function observedAggregateHold(row){
  if(/^RETIRED_DUPLICATE/i.test(clean(row.created_from_schema_version))||lower(row.data_status)==='retired')return 'retired_observed_aggregate';
  // Imported partial observations are not estimates; keep their original status.
  if(lower(row.data_status)==='estimated'||/^(?:MODELED|ESTIMATED)(?:_|$)/i.test(clean(row.evidence_state)))return 'estimated_usage_not_observed';
  if(row.confidence_pct!==undefined&&row.confidence_pct!==null&&(typeof row.confidence_pct!=='number'||!Number.isFinite(row.confidence_pct)||row.confidence_pct<=0||row.confidence_pct>100))return 'observed_confidence_invalid_or_nonpositive';
  if(!clean(row.source_ref)&&!clean(row.source_url))return 'observed_source_reference_missing';
  if(lower(row.period_granularity)==='custom'&&(!Number.isFinite(Date.parse(clean(row.period_end)))||Date.parse(clean(row.period_end))<=Date.parse(clean(row.period_start))))return 'custom_observed_period_unresolved';
  const key=clean(row.aggregate_key);
  if(!key)return 'observed_aggregate_key_missing';
  // Do not silently change an existing identity or let the store truncate/sanitize it.
  if(clean(row.external_id)&&clean(row.external_id)!==key)return 'observed_aggregate_identity_ambiguous';
  const storedKey='legacy:EVObservedUsageAggregate:'+key;
  if(!/^[a-zA-Z0-9._:-]{1,160}$/.test(storedKey))return 'observed_aggregate_key_requires_reconciliation';
  if(!Number.isSafeInteger(row.charging_sessions_count)||row.charging_sessions_count<0)return 'observed_session_count_unknown_or_invalid';
  if(!clean(row.station_external_id)||!clean(row.period_granularity)||!Number.isFinite(Date.parse(clean(row.period_start))))return 'observed_station_period_unresolved';
  return null;
}
// Narrow California ZIP recovery contract from archived EVStockGeoAggregate schema.
function geoStockHold(row){
 const key=clean(row.aggregate_key);
 if(!key||key.length>512)return 'geo_stock_aggregate_key_unresolved';
 if(row.country_code!=='US'||row.region_code!=='CA'||row.geography_type!=='zip'||typeof row.geography_code!=='string'||!/^\d{5}$/.test(row.geography_code))return 'geo_stock_scope_not_supported';
 if(typeof row.reference_date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(row.reference_date)||!Number.isFinite(Date.parse(row.reference_date))||new Date(row.reference_date).toISOString().slice(0,10)!==row.reference_date)return 'geo_stock_reference_date_invalid';
 if(!['verified','imported'].includes(lower(row.data_status))||/^RETIRED_DUPLICATE/i.test(clean(row.created_from_schema_version))||/^(?:ESTIMATED|MODELED)(?:_|$)/i.test(clean(row.evidence_state)))return 'geo_stock_not_observed';
 if(![row.vehicle_class,row.source_name,row.source_resource_id,row.source_url].every(x=>typeof x==='string'&&x.trim()&&x.length<=2048))return 'geo_stock_source_or_class_missing';
 if(!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::443)?(?:[/?#][^\s]*)?$/i.test(row.source_url))return 'geo_stock_source_url_invalid';
 if(row.confidence_pct!=null&&(typeof row.confidence_pct!=='number'||!Number.isFinite(row.confidence_pct)||row.confidence_pct<=0||row.confidence_pct>100))return 'geo_stock_confidence_invalid';
 const values=[row.bev_count,row.phev_count,row.total_ev_count];
 if(values.every(x=>x==null)||values.some(x=>x!=null&&(!Number.isSafeInteger(x)||x<0)))return 'geo_stock_counts_unknown_or_invalid';
 if(row.total_ev_count!=null&&(row.bev_count??0)+(row.phev_count??0)>row.total_ev_count)return 'geo_stock_counts_conflict';
 return null;
}
// Original PLANMalaysia state snapshot schema, increment 10. Structural gate only.
function malaysiaPlanningHold(row){
 if(typeof row.aggregate_key!=='string'||!row.aggregate_key.trim()||row.aggregate_key.length>512||row.aggregate_key!==row.aggregate_key.trim())return 'planning_identity_unresolved';
 if(row.country_code!=='MY'||typeof row.state_name!=='string'||!row.state_name.trim()||row.state_name.length>120||row.state_name!==row.state_name.trim())return 'planning_scope_unresolved';
 if(!['verified','imported'].includes(lower(row.data_status))||/^RETIRED_DUPLICATE/i.test(clean(row.created_from_schema_version))||/^(?:ESTIMATED|MODELED)(?:_|$)/i.test(clean(row.evidence_state)))return 'planning_source_status_held';
 if(row.dedup_slice_buffer_km!==5)return 'planning_dedup_slice_unverified';
 // The archived layer is a 2023–24 vintage, not a 2026 operating inventory.
 const vintage=v=>{
   if(typeof v!=='string'||!/^202[34](?:-\d{2}-\d{2})?$/.test(v))return null;
   if(v.length===4)return Number(v)*10000;
   const ms=Date.parse(v);
   return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===v?Number(v.replace(/-/g,'')):null;
 };
 const start=vintage(row.source_vintage_min),end=vintage(row.source_vintage_max);
 if(start===null||end===null||start>end)return 'planning_vintage_unresolved';
 if(typeof row.source_name!=='string'||!row.source_name.trim()||row.source_name.length>2048||typeof row.source_url!=='string'||row.source_url.length>2048||!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::443)?(?:[/?#][^\s]*)?$/i.test(row.source_url))return 'planning_source_reference_missing_or_invalid';
 if(row.confidence_pct!=null&&(typeof row.confidence_pct!=='number'||!Number.isFinite(row.confidence_pct)||row.confidence_pct<=0||row.confidence_pct>100))return 'planning_confidence_invalid';
 const count=v=>Number.isSafeInteger(v)&&v>=0;
 if(![row.location_rows,row.existing_chargers,row.proposed_chargers].every(count)||[row.ac_chargers,row.dc_chargers,row.source_layer_feature_count].some(v=>v!=null&&!count(v)))return 'planning_counts_missing_or_invalid';
 if(row.source_layer_feature_count!=null&&row.location_rows>row.source_layer_feature_count)return 'planning_feature_counts_conflict';
 return null;
}
// Recovered structural metadata and historical source-ledger scope; not a source authenticity check.
function registrationFlowHold(row,entity){
 const bounded=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=512;
 if(!bounded(row.aggregate_key))return 'registration_identity_unresolved';
 const my=entity==='MalaysiaEVRegistrationMonthly';
 if(row.country_code!==(my?'MY':'CA'))return 'registration_country_unresolved';
 if(!['verified','imported'].includes(lower(row.data_status))||/^(?:ESTIMATED|MODELED)(?:_|$)/i.test(clean(row.evidence_state))||/^RETIRED_DUPLICATE/i.test(clean(row.created_from_schema_version)))return 'registration_source_status_held';
 const period=my?row.reference_month:row.reference_period;
 const month=v=>typeof v==='string'&&/^\d{4}-(?:0[1-9]|1[0-2])(?:-01)?$/.test(v);
 if(my?!month(period):typeof period!=='string'||!/^\d{4}-?Q[1-4]$/.test(period))return 'registration_period_unresolved';
 if(![row.source_name,my?row.source_dataset_id:row.source_table,row.vehicle_type,my?row.source_fuel_type:row.fuel_type].every(bounded))return 'registration_source_or_category_missing';
 if(!my&&(!bounded(row.geography_name)||row.source_table!=='20-10-0025-01'||(row.period_granularity!=null&&row.period_granularity!=='quarter')))return 'registration_scope_not_supported';
 if(typeof row.source_url!=='string'||row.source_url.length>2048||!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::443)?(?:[/?#][^\s]*)?$/i.test(row.source_url))return 'registration_source_url_invalid';
 if(row.confidence_pct!=null&&(typeof row.confidence_pct!=='number'||!Number.isFinite(row.confidence_pct)||row.confidence_pct<=0||row.confidence_pct>100))return 'registration_confidence_invalid';
 const value=my?row.registrations:row.registration_count;
 if(!Number.isSafeInteger(value)||value<0)return 'registration_count_unknown_or_invalid';
 return null;
}
// Narrow historical stock scopes from verified schema metadata and source ledger.
const HISTORICAL_STOCK_ENTITIES=new Set(['EVStockHistoryAggregate','EVAdoptionAggregate','SingaporeEVStockMonthly']);
function historicalStockHold(row,entity){
 const bounded=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=512;
 const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
 const us=entity==='EVStockHistoryAggregate',on=entity==='EVAdoptionAggregate';
 if(!bounded(row.aggregate_key))return 'stock_identity_unresolved';
 if(row.country_code!==(us?'US':on?'CA':'SG'))return 'stock_country_unresolved';
 if(!['verified','imported'].includes(lower(row.data_status))||/^RETIRED_DUPLICATE/i.test(clean(row.created_from_schema_version))||/^(?:ESTIMATED|MODELED)(?:_|$)/i.test(clean(row.evidence_state)))return 'stock_source_status_held';
 if(!date(on?row.period_end:row.reference_date)||on&&row.period_start!=null&&(!date(row.period_start)||row.period_start>row.period_end))return 'stock_reference_date_invalid';
 if(!bounded(row.source_name)||typeof row.source_url!=='string'||row.source_url.length>2048||!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::443)?(?:[/?#][^\s]*)?$/i.test(row.source_url))return 'stock_source_reference_invalid';
 if(us&&(!['WA','MD'].includes(row.state_code)||!bounded(row.county_name)||row.geography_type!=='county'||!bounded(row.vehicle_class)))return 'stock_scope_not_supported';
 if(on&&(!['Ontario','ON'].includes(row.jurisdiction)||lower(row.geography_type)!=='fsa'||typeof row.geography_code!=='string'||! /^[A-Z]\d[A-Z]$/.test(row.geography_code)))return 'stock_scope_not_supported';
 if(!us&&!on&&(!bounded(row.vehicle_category)||!bounded(row.source_fuel_type)||row.source_document_code!=='M09'))return 'stock_scope_not_supported';
 if(row.confidence_pct!=null&&(typeof row.confidence_pct!=='number'||!Number.isFinite(row.confidence_pct)||row.confidence_pct<=0||row.confidence_pct>100))return 'stock_confidence_invalid';
 const values=us||on?[row.bev_count,row.phev_count,row.total_ev_count]:[row.observed_count];
 const count=x=>Number.isSafeInteger(x)&&x>=0;
 if(values.every(x=>x==null)||values.some(x=>x!=null&&!count(x)))return 'stock_counts_unknown_or_invalid';
 if((us||on)&&row.total_ev_count!=null&&(row.bev_count??0)+(row.phev_count??0)>row.total_ev_count)return 'stock_counts_conflict';
 if(us&&([row.non_ev_count,row.total_vehicle_count].some(x=>x!=null&&!count(x))||row.total_vehicle_count!=null&&(row.total_ev_count??0)+(row.non_ev_count??0)>row.total_vehicle_count))return 'stock_counts_conflict';
 return null;
}
// Scope-preserving contracts recovered from the verified 96-entity metadata inventory.
const INTERNATIONAL_LAYER_CONTRACTS={
  "JapanEVStockAggregate": {
    "countries": [
      "JP"
    ],
    "scope": "source_geography",
    "labels": [
      "geography_code",
      "source_category"
    ],
    "optionalLabels": [
      "geography_name"
    ],
    "date": "reference_date",
    "counts": [
      "observed_count"
    ]
  },
  "AustraliaEVStockAggregate": {
    "countries": [
      "AU"
    ],
    "scope": "source_state_or_total",
    "labels": [
      "state_code",
      "vehicle_type",
      "source_motive_power",
      "source_dataset_id"
    ],
    "optionalLabels": [
      "source_resource_id"
    ],
    "date": "reference_date",
    "counts": [
      "observed_count"
    ]
  },
  "UKEVStockAggregate": {
    "countries": [
      "GB",
      "UK"
    ],
    "scope": "source_geography",
    "labels": [
      "geography_name",
      "reference_period",
      "body_type",
      "source_table_id"
    ],
    "date": "reference_date",
    "counts": [
      "bev_count",
      "phev_petrol_count",
      "phev_diesel_count",
      "range_extended_count",
      "source_total_count"
    ],
    "sourceConstraint": [
      "source_table_id",
      "VEH0141"
    ]
  },
  "NZLightEVStockAnnual": {
    "countries": [
      "NZ"
    ],
    "scope": "national_light_fleet",
    "labels": [
      "source_table_id"
    ],
    "year": "reference_year",
    "counts": [
      "bev_count",
      "electric_petrol_extended_count",
      "plugin_petrol_hybrid_count",
      "plugin_diesel_hybrid_count",
      "electric_plugin_total_count",
      "total_light_fleet_count"
    ]
  },
  "EurostatEVStockAggregate": {
    "scope": "source_geo_code",
    "labels": [
      "geo_code",
      "geo_name",
      "source_dataset_id"
    ],
    "year": "reference_year",
    "counts": [
      "total_passenger_cars",
      "bev_count",
      "phev_petrol_count",
      "phev_diesel_count"
    ],
    "optionalLabels": [
      "total_status_flag",
      "bev_status_flag",
      "phev_petrol_status_flag",
      "phev_diesel_status_flag"
    ],
    "sourceConstraint": [
      "source_dataset_id",
      "road_eqs_carpda"
    ]
  },
  "TaipeiEVStockMonthly": {
    "countries": [
      "TW"
    ],
    "scope": "source_city",
    "labels": [
      "geography_name",
      "reference_period_source",
      "source_dataset_id"
    ],
    "date": "reference_date",
    "counts": [
      "electric_car_count",
      "electric_motorcycle_count",
      "total_car_count",
      "total_motor_vehicle_count"
    ]
  },
  "KoreaEVIndicator": {
    "countries": [
      "KR"
    ],
    "scope": "source_indicator",
    "labels": [
      "reference_period",
      "indicator_name",
      "unit"
    ],
    "optionalLabels": [
      "scope"
    ],
    "indicator": true
  }
};
function internationalLayerHold(row,c){
 const str=v=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=512;
 const key=c.indicator?'indicator_key':'aggregate_key';
 if(!str(row[key]))return 'international_identity_unresolved';
 if(c.countries&&!c.countries.includes(row.country_code))return 'international_country_unresolved';
 if(!['verified','imported'].includes(lower(row.data_status))||/^RETIRED_DUPLICATE/i.test(clean(row.created_from_schema_version))||/^(?:ESTIMATED|MODELED)(?:_|$)/i.test(clean(row.evidence_state)))return 'international_source_status_held';
 if(!str(row.source_name)||typeof row.source_url!=='string'||row.source_url.length>2048||!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::443)?(?:[/?#][^\s]*)?$/i.test(row.source_url))return 'international_source_reference_invalid';
 if(!c.labels.every(k=>str(row[k]))||(c.optionalLabels||[]).some(k=>row[k]!=null&&row[k]!==''&&!str(row[k])))return 'international_scope_unresolved';
 if(c.sourceConstraint&&row[c.sourceConstraint[0]]!==c.sourceConstraint[1])return 'international_source_scope_not_supported';
 if(c.date){const v=row[c.date];if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)return 'international_reference_date_invalid';}
 if(c.year&&(!Number.isSafeInteger(row[c.year])||row[c.year]<1900||row[c.year]>2100))return 'international_reference_year_invalid';
 if(row.confidence_pct!=null&&(typeof row.confidence_pct!=='number'||!Number.isFinite(row.confidence_pct)||row.confidence_pct<=0||row.confidence_pct>100))return 'international_confidence_invalid';
 if(c.indicator){if(typeof row.value!=='number'||!Number.isFinite(row.value))return 'international_indicator_value_invalid';}
 else{const vals=c.counts.map(k=>row[k]);if(vals.every(v=>v==null)||vals.some(v=>v!=null&&(!Number.isSafeInteger(v)||v<0)))return 'international_stock_counts_invalid';}
 return null;
}
export function adaptLegacyAliEvEntity({entityName,rows=[]}={}){
  const domain=Object.hasOwn(ALIEV_LEGACY_DOMAIN_MAP,entityName)?ALIEV_LEGACY_DOMAIN_MAP[entityName]:null;
  if(!domain)throw new Error('unsupported_legacy_entity:'+entityName);
  if(!Array.isArray(rows))throw new Error('rows_must_be_array');
  const accepted=[],excluded=[];
  rows.forEach((row,index)=>{
    if(!row||typeof row!=='object'){
      excluded.push({index,reason:'invalid_row'});
      return;
    }
    if(entityName==='EVNationalChargePoint'&&lower(row.data_status)==='retired'){
      excluded.push({id:clean(row.id)||null,reason:'retired_charging_inventory'});
      return;
    }
    if(entityName==='EVObservedUsageAggregate'){
      const reason=observedAggregateHold(row);
      if(reason){excluded.push({id:clean(row.id)||null,reason});return;}
    }
    if(entityName==='EVStockGeoAggregate'){
      const reason=geoStockHold(row);
      if(reason){excluded.push({id:clean(row.id)||null,reason});return;}
    }
    if(entityName==='MalaysiaEVChargerStateSnapshot'){
      const reason=malaysiaPlanningHold(row);
      if(reason){excluded.push({id:clean(row.id)||null,reason});return;}
    }
    if(entityName==='EVRegistrationAggregate'||entityName==='MalaysiaEVRegistrationMonthly'){
      const reason=registrationFlowHold(row,entityName);
      if(reason){excluded.push({id:clean(row.id)||null,reason});return;}
    }
    if(HISTORICAL_STOCK_ENTITIES.has(entityName)){
      const reason=historicalStockHold(row,entityName);
      if(reason){excluded.push({id:clean(row.id)||null,reason});return;}
    }
    if(Object.hasOwn(INTERNATIONAL_LAYER_CONTRACTS,entityName)){
      const reason=internationalLayerHold(row,INTERNATIONAL_LAYER_CONTRACTS[entityName]);
      if(reason){excluded.push({id:clean(row.id)||null,reason});return;}
    }
    const record=transform(entityName,row,index);
    if(entityName==='EVStateStockApproxAggregate'&&!clean(record.state)){
      excluded.push({id:clean(row.id)||null,reason:'us_state_normalization_failed'});
      return;
    }
    accepted.push(record);
  });
  return {
    schema:'evercraft.aliev.legacy-domain-adapter.v1',
    source_entity:entityName,
    domain,
    submitted:rows.length,
    accepted:accepted.length,
    excluded:excluded.length,
    records:accepted,
    exclusions:excluded,
    semantics:'Migration adapter preserves evidence state and source provenance. Exclusion is explicit; missing is never zero.',
  };
}

/** Internal historical evidence projection. Never a commercial entitlement or a data-rights decision. */
export function projectLegacyAliEvGlobalRecord(entity,row){
  const layer=inspectLegacyAliEvGlobalLayerRecovery().layers.find(x=>x.entity===entity);
  if(!layer||row?.migration_lineage?.source_entity!==entity||row?.migration_lineage?.source_platform!=='base44')return null;
  const hash=row?._meta?.sha256;
  if(typeof hash!=='string'||!/^[a-f0-9]{64}$/.test(hash))return null;
  const checked=adaptLegacyAliEvEntity({entityName:entity,rows:[row]});
  if(checked.accepted!==1||checked.records[0].record_key!==row.record_key||row.migration_lineage.migrated_record_key!==row.record_key)return null;
  const c=Object.hasOwn(INTERNATIONAL_LAYER_CONTRACTS,entity)?INTERNATIONAL_LAYER_CONTRACTS[entity]:null;
  const stockCounts=['bev_count','phev_count','total_ev_count'];
  const fields=c?[...c.labels,...(c.optionalLabels||[]),...(c.date?[c.date]:[]),...(c.year?[c.year]:[]),...(c.indicator?['value']:c.counts)]:
    ({
      EVStockGeoAggregate:['region_code','geography_type','geography_code','reference_date','vehicle_class',...stockCounts],
      EVStockHistoryAggregate:['state_code','county_name','geography_type','reference_date','vehicle_class',...stockCounts,'non_ev_count','total_vehicle_count'],
      EVAdoptionAggregate:['jurisdiction','geography_type','geography_code','period_start','period_end',...stockCounts],
      SingaporeEVStockMonthly:['reference_date','vehicle_category','source_fuel_type','observed_count','source_document_code'],
      EVRegistrationAggregate:['geography_name','geography_dguid','geography_type','reference_period','vehicle_type','fuel_type','registration_count','source_table','statistic_name'],
      MalaysiaEVRegistrationMonthly:['reference_month','vehicle_type','source_fuel_type','registrations','source_dataset_id'],
      EVObservedUsageAggregate:['jurisdiction','period_start','period_end','period_granularity','charging_sessions_count','energy_kwh','connected_hours','connector_count'],
      MalaysiaEVChargerStateSnapshot:['state_name','source_vintage_min','source_vintage_max','dedup_slice_buffer_km','location_rows','existing_chargers','proposed_chargers','ac_chargers','dc_chargers','source_layer_feature_count']
    })[entity];
  if(!fields)return null;
  // Projection exposes only named scalar evidence fields, not raw rows, notes, identifiers, coordinates or URL tokens.
  const scalar=v=>typeof v==='string'&&v.length<=512?v:typeof v==='number'&&Number.isFinite(v)?v:null;
  const values=Object.fromEntries(fields.map(k=>[k,scalar(row[k])]));
  let origin=null;
  try{const u=new URL(row.source_url);if(u.protocol==='https:'&&!u.username&&!u.password)origin=u.origin;}catch{}
  return {
    entity,kind:layer.kind,country_code:scalar(row.country_code),fields:values,
    evidence_state:'HISTORICAL_REVIEW_ONLY',
    provenance:{object_sha256:hash,source_name:scalar(row.source_name),source_origin:origin,source_status:scalar(row.data_status),confidence_pct:typeof row.confidence_pct==='number'&&Number.isFinite(row.confidence_pct)?row.confidence_pct:null},
    commercial_rights_verified:false,current_coverage_verified:false
  };
}
