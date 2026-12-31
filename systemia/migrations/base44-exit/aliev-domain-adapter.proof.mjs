import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ingestAliEvDomainRecords, queryAliEvDomain } from '../../aliev/domain-store.mjs';
import { inspectOwnedAliEvGlobalLayer, buildSessionFreshness, buildOwnedAliEvSiteSnapshot, reviewMatchedUsage, buildAliEvSiteEvidenceReview, buildAliEvOpportunityPackReview } from '../../aliev/source-engine.mjs';
import { adaptLegacyAliEvEntity, normalizeUsState, inspectLegacyAliEvGlobalLayerRecovery } from './aliev-domain-adapter.mjs';

assert.equal(normalizeUsState('Washington'),'WA');
assert.equal(normalizeUsState('wa'),'WA');
assert.equal(normalizeUsState('New York'),'NY');
assert.equal(normalizeUsState(''),'');

const chargers=adaptLegacyAliEvEntity({
  entityName:'EVNationalChargePoint',
  rows:[
    {id:'old',external_id:'portseattle:old',station_name:'Old',address:'17801 International Blvd, SeaTac, WA 98188',data_status:'retired'},
    {id:'live',external_id:'PORT-OF-SEATTLE:SEA-GARAGE:L2:94',station_name:'SEA Airport Parking Garage Level 2 EV Charging',address:'17801 International Blvd, SeaTac, WA 98188',latitude:47.4475,longitude:-122.3080,ports:94,data_status:'verified',source_url:'https://example.test/sea'}
  ]
});
assert.equal(chargers.domain,'charging_inventory');
assert.equal(chargers.accepted,1);
assert.equal(chargers.excluded,1);
assert.equal(chargers.records[0].state,'WA');
assert.equal(chargers.records[0].postal_code,'98188');
assert.equal(chargers.exclusions[0].reason,'retired_charging_inventory');

const usage=adaptLegacyAliEvEntity({
  entityName:'EVObservedUsageAggregate',
  rows:[{
    id:'usage-1',aggregate_key:'site:2026-08',station_external_id:'PORT-OF-SEATTLE:SEA-GARAGE:L2:94',
    charging_sessions_count:88,period_start:'2026-08-01',period_granularity:'month',
    data_status:'verified',source_url:'https://example.test/sessions'
  }]
});
assert.equal(usage.domain,'observed_sessions');
assert.equal(usage.records[0].station_external_id,'PORT-OF-SEATTLE:SEA-GARAGE:L2:94');
assert.equal(usage.records[0].charging_sessions_count,88);
assert.match(usage.records[0].session_semantics,/not unique vehicles/i);

const stock=adaptLegacyAliEvEntity({
  entityName:'EVStateStockApproxAggregate',
  rows:[{
    id:'wa-stock',aggregate_key:'us:WA:2025:afdc',state_name:'Washington',reference_year:2025,
    bev_count_rounded:236400,phev_count_rounded:57100,total_light_duty_vehicles_rounded:6876900,
    source_name:'AFDC',source_url:'https://example.test/stock'
  }]
});
assert.equal(stock.domain,'local_ev_stock');
assert.equal(stock.records[0].state,'WA');
assert.equal(stock.records[0].bev_count,236400);
assert.equal(stock.records[0].phev_count,57100);

const nevi=adaptLegacyAliEvEntity({
  entityName:'WashingtonNEVIAwardSite',
  rows:[{id:'nevi-1',city:'Toppenish',corridor:'US-97',awardee:'Example',status:'awarded_pipeline',minimum_ports:4}]
});
assert.equal(nevi.domain,'deep_market_evidence');
assert.equal(nevi.records[0].state,'WA');
assert.equal(nevi.records[0].operational_status,'not_asserted_operational');
assert.match(nevi.records[0].guardrail,/must not be promoted/i);

const tariff=adaptLegacyAliEvEntity({
  entityName:'EVOpsTariff',
  rows:[{id:'rate-1',state:'WA',utility_name:'Example Utility',rate_name:'EV-1',energy_rate_per_kwh:null,demand_charge_per_kw:7}]
});
assert.equal(tariff.domain,'utility_tariff');
assert.equal(tariff.records[0].energy_rate_per_kwh,null);
assert.equal(tariff.records[0].tariff_assignment_status,'UNCONFIRMED');

for(const result of [chargers,usage,stock,nevi,tariff]){
  for(const row of result.records){
    assert.equal(row.migration_lineage.source_platform,'base44');
    assert.equal(row.migration_lineage.source_entity,result.source_entity);
    assert.ok(row.record_key.startsWith('legacy:'));
  }
}

console.log(JSON.stringify({
  ok:true,
  schema:'evercraft.aliev.legacy-domain-adapter-proof.v1',
  retired_chargers_excluded:true,
  station_linkage_preserved:true,
  state_names_normalized:true,
  nevi_pipeline_not_promoted_to_operating:true,
  tariff_null_not_zero:true,
  migration_lineage_preserved:true
},null,2));

const month={id:'proof',aggregate_key:'station:2026-08',station_external_id:'station',period_start:'2026-08-01',period_granularity:'month',charging_sessions_count:0,source_ref:'synthetic-source',data_status:'verified'};
const validPeriods=adaptLegacyAliEvEntity({entityName:'EVObservedUsageAggregate',rows:[month,{...month,id:'proof2',aggregate_key:'station:2026-09',period_start:'2026-09-01',charging_sessions_count:8}]});
assert.equal(validPeriods.accepted,2);
assert.equal(validPeriods.records[0].charging_sessions_count,0);
assert.notEqual(validPeriods.records[0].record_key,validPeriods.records[1].record_key);
assert.equal(validPeriods.records[0].record_key,'legacy:EVObservedUsageAggregate:station:2026-08');
const badCases=[
 [{data_status:'estimated'},'estimated_usage_not_observed'],
 [{evidence_state:'MODELED'},'estimated_usage_not_observed'],
 [{evidence_state:'ESTIMATED_USAGE'},'estimated_usage_not_observed'],
 [{confidence_pct:0},'observed_confidence_invalid_or_nonpositive'],
 [{confidence_pct:-1},'observed_confidence_invalid_or_nonpositive'],
 [{confidence_pct:101},'observed_confidence_invalid_or_nonpositive'],
 [{confidence_pct:'100'},'observed_confidence_invalid_or_nonpositive'],
 [{confidence_pct:NaN},'observed_confidence_invalid_or_nonpositive'],
 [{source_ref:null},'observed_source_reference_missing'],
 [{period_granularity:'custom'},'custom_observed_period_unresolved'],
 [{period_granularity:'custom',period_end:'2026-07-31'},'custom_observed_period_unresolved'],
 [{charging_sessions_count:null},'observed_session_count_unknown_or_invalid'],
 [{charging_sessions_count:undefined},'observed_session_count_unknown_or_invalid'],
 [{charging_sessions_count:-1},'observed_session_count_unknown_or_invalid'],
 [{charging_sessions_count:1.5},'observed_session_count_unknown_or_invalid'],
 [{charging_sessions_count:'8'},'observed_session_count_unknown_or_invalid'],
 [{aggregate_key:''},'observed_aggregate_key_missing'],
 [{external_id:'station'},'observed_aggregate_identity_ambiguous'],
 [{aggregate_key:'x/y'},'observed_aggregate_key_requires_reconciliation'],
 [{aggregate_key:'x'.repeat(160)},'observed_aggregate_key_requires_reconciliation'],
 [{created_from_schema_version:'RETIRED_DUPLICATE_v1'},'retired_observed_aggregate'],
 [{data_status:'retired'},'retired_observed_aggregate'],
 [{station_external_id:''},'observed_station_period_unresolved'],
 [{period_start:'not-a-date'},'observed_station_period_unresolved'],
 [{period_granularity:''},'observed_station_period_unresolved']
];
for(const [patch,reason] of badCases){
 const held=adaptLegacyAliEvEntity({entityName:'EVObservedUsageAggregate',rows:[{...month,...patch}]});
 assert.equal(held.accepted,0);assert.equal(held.excluded,1);
 assert.equal(held.exclusions[0].reason,reason);
}
console.log('ALIEV_OBSERVED_AGGREGATE_ADMISSION_REGRESSION_PASS');

const partial=adaptLegacyAliEvEntity({entityName:'EVObservedUsageAggregate',rows:[{...month,data_status:'imported',confidence_pct:100,period_granularity:'custom',period_end:'2026-08-12'}]});
assert.equal(partial.accepted,1);
assert.equal(partial.records[0].data_status,'imported');
assert.equal(partial.records[0].period_end,'2026-08-12');
assert.equal(partial.records[0].charging_sessions_count,0);
const global=inspectLegacyAliEvGlobalLayerRecovery();
assert.equal(global.historical_layer_count,15);
assert.equal(new Set(global.layers.map(x=>x.entity)).size,15);
assert.equal(global.exact_adapter_route_count,15);
assert.equal(global.unmapped_layer_count,0);
assert.deepEqual(Object.fromEntries(['stock','registrations','usage','infrastructure','indicator'].map(kind=>[kind,global.layers.filter(x=>x.kind===kind).length])),{stock:10,registrations:2,usage:1,infrastructure:1,indicator:1});
assert.equal(global.layers.find(x=>x.entity==='EVObservedUsageAggregate').owned_adapter_domain,'observed_sessions');
assert.equal(global.layers.find(x=>x.entity==='MalaysiaEVRegistrationMonthly').owned_adapter_domain,'ev_registration_flow');
assert.equal(global.layers.find(x=>x.entity==='MalaysiaEVChargerStateSnapshot').kind,'infrastructure');
assert.ok(global.layers.every(x=>!x.raw_rows_verified&&!x.commercial_rights_verified));
assert.equal(global.current_coverage_verified,false);
assert.equal(global.execution_authorized,false);
assert.equal(global.commercial_release_authorized,false);
assert.equal(global.layers.find(x=>x.entity==='EVStockGeoAggregate').owned_adapter_domain,'ev_stock_geography');
console.log('ALIEV_GLOBAL_LAYER_RECOVERY_PARITY_PASS');

const zipStock={id:'synthetic-zip',aggregate_key:'CA:90210:2025',country_code:'US',region_code:'CA',geography_type:'zip',geography_code:'90210',reference_date:'2025-12-31',vehicle_class:'light duty',bev_count:0,phev_count:null,total_ev_count:null,source_name:'Synthetic',source_resource_id:'example',source_url:'https://example.test/stock',data_status:'verified',source_retrieved_at:'2026-12-29T20:00:00Z'};
const geoAdapt=rows=>adaptLegacyAliEvEntity({entityName:'EVStockGeoAggregate',rows});
const geo=geoAdapt([zipStock,{...zipStock,id:'other-date',reference_date:'2024-12-31'},{...zipStock,id:'other-class',vehicle_class:'motorcycle'},{...zipStock,id:'other-resource',source_resource_id:'other'},{...zipStock,id:'other-zip',geography_code:'90211'}]);
assert.equal(geo.domain,'ev_stock_geography');assert.equal(geo.accepted,5);
assert.equal(new Set(geo.records.map(r=>r.record_key)).size,5);
const first=geo.records[0];
assert.equal(first.postal_code,'90210');assert.equal(first.state,'CA');
assert.equal(first.bev_count,0);assert.equal(first.phev_count,null);assert.equal(first.total_ev_count,null);
assert.equal(first.commercial_rights_verified,false);assert.equal(first.current_coverage_verified,false);
assert.equal(first.evidence_state,'HISTORICAL_STOCK_SOURCE_REVIEW_REQUIRED');
assert.equal(first.record_key,geoAdapt([{...zipStock,bev_count:3}]).records[0].record_key);
assert.equal(geoAdapt([{...zipStock,data_status:'imported'}]).accepted,1);
for(const [delta,reason] of [
 [{data_status:'estimated'},'geo_stock_not_observed'],
 [{geography_type:'county'},'geo_stock_scope_not_supported'],
 [{geography_code:90210},'geo_stock_scope_not_supported'],
 [{region_code:'WA'},'geo_stock_scope_not_supported'],
 [{reference_date:'2025-02-30'},'geo_stock_reference_date_invalid'],
 [{source_resource_id:''},'geo_stock_source_or_class_missing'],
 [{source_url:'http://example.test'},'geo_stock_source_url_invalid'],
 [{confidence_pct:0},'geo_stock_confidence_invalid'],
 [{bev_count:null},'geo_stock_counts_unknown_or_invalid'],
 [{bev_count:'0'},'geo_stock_counts_unknown_or_invalid'],
 [{bev_count:10,phev_count:5,total_ev_count:12},'geo_stock_counts_conflict'],
 [{aggregate_key:''},'geo_stock_aggregate_key_unresolved'],
 [{evidence_state:'MODELED'},'geo_stock_not_observed'],
 [{source_url:'https://example.test@other.test'},'geo_stock_source_url_invalid']
]){
 const r=geoAdapt([{...zipStock,...delta}]);assert.equal(r.accepted,0);assert.equal(r.exclusions[0].reason,reason);
}
const geoRoot=fs.mkdtempSync(path.join(os.tmpdir(),'aliev-zip-stock-proof-'));
try{
 const receipt=ingestAliEvDomainRecords({stateDir:geoRoot,domain:geo.domain,records:geo.records});
 assert.equal(receipt.inserted,5);
 assert.equal(queryAliEvDomain({stateDir:geoRoot,domain:geo.domain,state:'CA',postalCode:'90210'}).length,4);
 assert.equal(queryAliEvDomain({stateDir:geoRoot,domain:geo.domain,state:'CA',postalCode:'90211'}).length,1);
 assert.equal(queryAliEvDomain({stateDir:geoRoot,domain:geo.domain,state:'WA'}).length,0);
 assert.equal(queryAliEvDomain({stateDir:geoRoot,domain:'local_ev_stock'}).length,0);
 assert.equal(queryAliEvDomain({stateDir:geoRoot,domain:'observed_sessions'}).length,0);
 const correction=geoAdapt([{...zipStock,bev_count:3,source_retrieved_at:'2026-12-29T21:00:00Z'}]);
 assert.equal(ingestAliEvDomainRecords({stateDir:geoRoot,domain:geo.domain,records:correction.records}).updated,1);
 const rows=queryAliEvDomain({stateDir:geoRoot,domain:geo.domain,state:'CA',postalCode:'90210'});
 assert.equal(rows.length,4);assert.equal(rows.find(r=>r.record_key===first.record_key).bev_count,3);
 assert.equal(rows.find(r=>r.record_key===first.record_key).phev_count,null);
}finally{fs.rmSync(geoRoot,{recursive:true,force:true});}
console.log('ALIEV_SCOPED_ZIP_STOCK_ADAPTER_AND_DOMAIN_PROOF_PASS');

const myPlanning={id:'synthetic-planning',aggregate_key:'MY:Johor:2024',country_code:'MY',state_name:'Johor',location_rows:8,existing_chargers:0,proposed_chargers:9,ac_chargers:null,dc_chargers:2,source_layer_feature_count:40,dedup_slice_buffer_km:5,source_vintage_min:'2023',source_vintage_max:'2024',source_name:'Synthetic',source_url:'https://example.test/planning',data_status:'verified',source_retrieved_at:'2026-12-29T20:00:00Z'};
const planningAdapt=rows=>adaptLegacyAliEvEntity({entityName:'MalaysiaEVChargerStateSnapshot',rows});
const plan=planningAdapt([myPlanning,{...myPlanning,state_name:'Melaka',id:'other-state'},{...myPlanning,source_url:'https://example.test/other',id:'other-source'},{...myPlanning,source_vintage_min:'2024',id:'other-vintage'}]);
assert.equal(plan.domain,'ev_infrastructure_planning');assert.equal(plan.accepted,4);
assert.equal(new Set(plan.records.map(r=>r.record_key)).size,4);
const originalPlan=plan.records[0];
assert.equal(originalPlan.country_code,'MY');assert.equal(originalPlan.state_name,'Johor');
assert.equal(originalPlan.existing_chargers,0);assert.equal(originalPlan.proposed_chargers,9);assert.equal(originalPlan.ac_chargers,null);
assert.equal(originalPlan.operational_status,'not_asserted_operational');
assert.equal(originalPlan.current_coverage_verified,false);assert.equal(originalPlan.commercial_rights_verified,false);
assert.equal(originalPlan.evidence_state,'HISTORICAL_PLANNING_SOURCE_REVIEW_REQUIRED');
assert.equal(originalPlan.record_key,planningAdapt([{...myPlanning,existing_chargers:2}]).records[0].record_key);
assert.equal(planningAdapt([{...myPlanning,data_status:'imported'}]).accepted,1);
assert.equal(planningAdapt([{...myPlanning,source_vintage_min:'2023-01-01',source_vintage_max:'2024-12-31'}]).accepted,1);
for(const [patch,reason] of [
 [{aggregate_key:''},'planning_identity_unresolved'],
 [{country_code:'US'},'planning_scope_unresolved'],
 [{state_name:''},'planning_scope_unresolved'],
 [{data_status:'estimated'},'planning_source_status_held'],
 [{evidence_state:'MODELED'},'planning_source_status_held'],
 [{dedup_slice_buffer_km:10},'planning_dedup_slice_unverified'],
 [{dedup_slice_buffer_km:null},'planning_dedup_slice_unverified'],
 [{source_vintage_max:'2026'},'planning_vintage_unresolved'],
 [{source_vintage_min:'2024',source_vintage_max:'2023'},'planning_vintage_unresolved'],
 [{source_vintage_min:'2023-02-30'},'planning_vintage_unresolved'],
 [{source_vintage_min:null},'planning_vintage_unresolved'],
 [{source_url:'http://example.test'},'planning_source_reference_missing_or_invalid'],
 [{confidence_pct:0},'planning_confidence_invalid'],
 [{existing_chargers:null},'planning_counts_missing_or_invalid'],
 [{proposed_chargers:-1},'planning_counts_missing_or_invalid'],
 [{dc_chargers:'2'},'planning_counts_missing_or_invalid'],
 [{source_layer_feature_count:7},'planning_feature_counts_conflict']
]){
 const r=planningAdapt([{...myPlanning,...patch}]);assert.equal(r.accepted,0);assert.equal(r.exclusions[0].reason,reason);
}
const planRoot=fs.mkdtempSync(path.join(os.tmpdir(),'aliev-planning-proof-'));
try{
 assert.equal(ingestAliEvDomainRecords({stateDir:planRoot,domain:plan.domain,records:plan.records}).inserted,4);
 const rows=queryAliEvDomain({stateDir:planRoot,domain:plan.domain});
 assert.equal(rows.length,4);
 assert.equal(rows.filter(r=>r.country_code==='MY'&&r.state_name==='Johor').length,3);
 assert.equal(queryAliEvDomain({stateDir:planRoot,domain:'charging_inventory'}).length,0);
 assert.equal(queryAliEvDomain({stateDir:planRoot,domain:'observed_sessions'}).length,0);
 assert.equal(queryAliEvDomain({stateDir:planRoot,domain:'local_ev_stock'}).length,0);
 const correction=planningAdapt([{...myPlanning,existing_chargers:2,source_retrieved_at:'2026-12-29T21:00:00Z'}]);
 assert.equal(ingestAliEvDomainRecords({stateDir:planRoot,domain:plan.domain,records:correction.records}).updated,1);
 const corrected=queryAliEvDomain({stateDir:planRoot,domain:plan.domain});
 assert.equal(corrected.length,4);assert.equal(corrected.find(r=>r.record_key===originalPlan.record_key).existing_chargers,2);
 assert.equal(corrected.find(r=>r.record_key===originalPlan.record_key).ac_chargers,null);
}finally{fs.rmSync(planRoot,{recursive:true,force:true});}
assert.equal(global.layers.find(x=>x.entity==='MalaysiaEVChargerStateSnapshot').owned_adapter_domain,'ev_infrastructure_planning');
console.log('ALIEV_MALAYSIA_HISTORICAL_PLANNING_ADAPTER_PROOF_PASS');

const caFlow={aggregate_key:'synthetic-ca',country_code:'CA',geography_name:'Canada',reference_period:'2026Q1',fuel_type:'Battery electric',vehicle_type:'Passenger cars',registration_count:0,source_table:'20-10-0025-01',source_name:'Synthetic',source_url:'https://example.test/registrations',data_status:'verified',source_retrieved_at:'2026-12-29T20:00:00Z'};
const myFlow={aggregate_key:'synthetic-my',country_code:'MY',reference_month:'2026-07',vehicle_type:'car',source_fuel_type:'hybrid',registrations:0,source_dataset_id:'registrations_type_fuel',source_name:'Synthetic',source_url:'https://example.test/registrations',data_status:'verified',source_retrieved_at:'2026-12-29T20:00:00Z'};
const caAdapt=rows=>adaptLegacyAliEvEntity({entityName:'EVRegistrationAggregate',rows});
const myAdapt=rows=>adaptLegacyAliEvEntity({entityName:'MalaysiaEVRegistrationMonthly',rows});
const caRecords=caAdapt([caFlow,{...caFlow,geography_name:'Ontario'},{...caFlow,reference_period:'2025Q4'},{...caFlow,fuel_type:'Hybrid'}]);
const myRecords=myAdapt([myFlow,{...myFlow,reference_month:'2026-06'},{...myFlow,source_fuel_type:'electric'},{...myFlow,vehicle_type:'motorcycle'}]);
assert.equal(caRecords.accepted,4);assert.equal(myRecords.accepted,4);
assert.equal(caRecords.domain,'ev_registration_flow');assert.equal(myRecords.domain,'ev_registration_flow');
const flowRows=[...caRecords.records,...myRecords.records];
assert.equal(new Set(flowRows.map(r=>r.record_key)).size,8);
assert.ok(flowRows.every(r=>r.registration_flow_count===0&&!r.commercial_rights_verified&&!r.current_coverage_verified));
assert.equal(myRecords.records[0].source_fuel_type,'hybrid');assert.equal(caRecords.records[0].registration_flow_granularity,'quarter');
assert.equal(myRecords.records[0].registration_flow_granularity,'month');
assert.equal(myAdapt([{...myFlow,reference_month:'2026-07-01'}]).records[0].record_key,myRecords.records[0].record_key);
assert.equal(caAdapt([{...caFlow,reference_period:'2026-Q1'}]).records[0].record_key,caRecords.records[0].record_key);
for(const [adapt,row,patch,reason] of [
 [caAdapt,caFlow,{registration_count:null},'registration_count_unknown_or_invalid'],
 [myAdapt,myFlow,{registrations:'0'},'registration_count_unknown_or_invalid'],
 [myAdapt,myFlow,{registrations:-1},'registration_count_unknown_or_invalid'],
 [myAdapt,myFlow,{reference_month:'2026-13'},'registration_period_unresolved'],
 [caAdapt,caFlow,{reference_period:'2026-01'},'registration_period_unresolved'],
 [caAdapt,caFlow,{source_table:'other'},'registration_scope_not_supported'],
 [caAdapt,caFlow,{period_granularity:'month'},'registration_scope_not_supported'],
 [caAdapt,caFlow,{geography_name:''},'registration_scope_not_supported'],
 [myAdapt,myFlow,{country_code:'CA'},'registration_country_unresolved'],
 [myAdapt,myFlow,{source_fuel_type:''},'registration_source_or_category_missing'],
 [myAdapt,myFlow,{data_status:'estimated'},'registration_source_status_held'],
 [caAdapt,caFlow,{evidence_state:'MODELED'},'registration_source_status_held'],
 [caAdapt,caFlow,{confidence_pct:0},'registration_confidence_invalid'],
 [caAdapt,caFlow,{source_url:'http://example.test'},'registration_source_url_invalid'],
 [myAdapt,myFlow,{aggregate_key:''},'registration_identity_unresolved']
]){
 const r=adapt([{...row,...patch}]);assert.equal(r.accepted,0);assert.equal(r.exclusions[0].reason,reason);
}
const flowRoot=fs.mkdtempSync(path.join(os.tmpdir(),'aliev-registration-flow-proof-'));
try{
 assert.equal(ingestAliEvDomainRecords({stateDir:flowRoot,domain:caRecords.domain,records:flowRows}).inserted,8);
 assert.equal(queryAliEvDomain({stateDir:flowRoot,domain:caRecords.domain}).length,8);
 for(const d of ['local_ev_stock','ev_stock_geography','observed_sessions','charging_inventory'])assert.equal(queryAliEvDomain({stateDir:flowRoot,domain:d}).length,0);
 const correction=myAdapt([{...myFlow,registrations:3,source_retrieved_at:'2026-12-29T21:00:00Z'}]);
 assert.equal(ingestAliEvDomainRecords({stateDir:flowRoot,domain:myRecords.domain,records:correction.records}).updated,1);
 const updated=queryAliEvDomain({stateDir:flowRoot,domain:myRecords.domain});
 assert.equal(updated.length,8);assert.equal(updated.find(r=>r.record_key===myRecords.records[0].record_key).registration_flow_count,3);
}finally{fs.rmSync(flowRoot,{recursive:true,force:true});}
assert.equal(global.layers.find(x=>x.entity==='EVRegistrationAggregate').owned_adapter_domain,'ev_registration_flow');
console.log('ALIEV_REGISTRATION_FLOW_ADAPTER_PROOF_PASS');

const commonStock={source_name:'Synthetic',source_url:'https://example.test/stock',data_status:'verified',source_retrieved_at:'2026-12-29T20:00:00Z'};
const usHistory={...commonStock,aggregate_key:'us-proof',country_code:'US',state_code:'WA',county_name:'Yakima',geography_type:'county',reference_date:'2026-06-30',vehicle_class:'light duty',bev_count:0};
const onHistory={...commonStock,aggregate_key:'on-proof',country_code:'CA',jurisdiction:'Ontario',geography_type:'fsa',geography_code:'M5V',period_end:'2026-06-30',bev_count:0};
const sgHistory={...commonStock,aggregate_key:'sg-proof',country_code:'SG',reference_date:'2026-07-31',vehicle_category:'Cars',source_fuel_type:'Hybrid',observed_count:0,source_document_code:'M09'};
const stockCases=[
 ['EVStockHistoryAggregate',usHistory,[{county_name:'King'},{state_code:'MD'},{reference_date:'2025-06-30'},{vehicle_class:'motorcycle'}]],
 ['EVAdoptionAggregate',onHistory,[{geography_code:'M4B'},{period_end:'2025-06-30'}]],
 ['SingaporeEVStockMonthly',sgHistory,[{source_fuel_type:'Electric'},{vehicle_category:'Motorcycles'},{reference_date:'2026-06-30'}]]
];
const stockAdapt=(entity,rows)=>adaptLegacyAliEvEntity({entityName:entity,rows});
const historyRows=[];
for(const [entity,row,variants] of stockCases){
 const r=stockAdapt(entity,[row,...variants.map(patch=>({...row,...patch}))]);
 assert.equal(r.domain,'ev_stock_geography');assert.equal(r.accepted,variants.length+1);
 assert.equal(new Set(r.records.map(x=>x.record_key)).size,r.accepted);
 assert.ok(r.records.every(x=>!x.current_coverage_verified&&!x.commercial_rights_verified&&x.evidence_state==='HISTORICAL_STOCK_SOURCE_REVIEW_REQUIRED'));
 assert.equal(global.layers.find(x=>x.entity===entity).owned_adapter_domain,'ev_stock_geography');
 historyRows.push(...r.records);
}
assert.equal(historyRows.length,12);
assert.equal(new Set(historyRows.map(x=>x.record_key)).size,12);
const initialUs=historyRows[0];
assert.equal(initialUs.state,'WA');assert.equal(initialUs.bev_count,0);assert.equal(initialUs.phev_count,null);
assert.equal(historyRows.find(x=>x.country_code==='CA').stock_scope,'fsa');
assert.equal(historyRows.find(x=>x.country_code==='SG').source_fuel_type,'Hybrid');
assert.equal(historyRows.find(x=>x.country_code==='SG').observed_count,0);
for(const [entity,row,patch,reason] of [
 ['EVStockHistoryAggregate',usHistory,{geography_type:null},'stock_scope_not_supported'],
 ['EVStockHistoryAggregate',usHistory,{state_code:'CA'},'stock_scope_not_supported'],
 ['EVStockHistoryAggregate',usHistory,{reference_date:'2026-02-30'},'stock_reference_date_invalid'],
 ['EVStockHistoryAggregate',usHistory,{bev_count:10,total_ev_count:8},'stock_counts_conflict'],
 ['EVStockHistoryAggregate',usHistory,{total_ev_count:10,non_ev_count:3,total_vehicle_count:12},'stock_counts_conflict'],
 ['EVAdoptionAggregate',onHistory,{geography_code:'M5V 1A1'},'stock_scope_not_supported'],
 ['EVAdoptionAggregate',onHistory,{period_start:'2026-07-01'},'stock_reference_date_invalid'],
 ['EVAdoptionAggregate',onHistory,{bev_count:null},'stock_counts_unknown_or_invalid'],
 ['SingaporeEVStockMonthly',sgHistory,{source_document_code:'other'},'stock_scope_not_supported'],
 ['SingaporeEVStockMonthly',sgHistory,{observed_count:'0'},'stock_counts_unknown_or_invalid'],
 ['SingaporeEVStockMonthly',sgHistory,{country_code:'US'},'stock_country_unresolved'],
 ['SingaporeEVStockMonthly',sgHistory,{data_status:'estimated'},'stock_source_status_held'],
 ['SingaporeEVStockMonthly',sgHistory,{confidence_pct:0},'stock_confidence_invalid'],
 ['SingaporeEVStockMonthly',sgHistory,{source_url:'http://example.test'},'stock_source_reference_invalid'],
 ['SingaporeEVStockMonthly',sgHistory,{aggregate_key:''},'stock_identity_unresolved'],
 ['EVAdoptionAggregate',onHistory,{evidence_state:'MODELED'},'stock_source_status_held']
]){
 const r=stockAdapt(entity,[{...row,...patch}]);assert.equal(r.accepted,0);assert.equal(r.exclusions[0].reason,reason);
}
assert.equal(stockAdapt('EVStockHistoryAggregate',[{...usHistory,data_status:'imported'}]).accepted,1);
const historyRoot=fs.mkdtempSync(path.join(os.tmpdir(),'aliev-stock-history-proof-'));
try{
 assert.equal(ingestAliEvDomainRecords({stateDir:historyRoot,domain:'ev_stock_geography',records:historyRows}).inserted,12);
 assert.equal(queryAliEvDomain({stateDir:historyRoot,domain:'ev_stock_geography'}).length,12);
 assert.equal(queryAliEvDomain({stateDir:historyRoot,domain:'ev_stock_geography',state:'WA'}).length,4);
 assert.equal(queryAliEvDomain({stateDir:historyRoot,domain:'ev_stock_geography',state:'MD'}).length,1);
 for(const d of ['local_ev_stock','ev_registration_flow','observed_sessions','charging_inventory'])assert.equal(queryAliEvDomain({stateDir:historyRoot,domain:d}).length,0);
 const correction=stockAdapt('EVStockHistoryAggregate',[{...usHistory,bev_count:5,source_retrieved_at:'2026-12-29T21:00:00Z'}]);
 assert.equal(correction.records[0].record_key,initialUs.record_key);
 assert.equal(ingestAliEvDomainRecords({stateDir:historyRoot,domain:'ev_stock_geography',records:correction.records}).updated,1);
 assert.equal(queryAliEvDomain({stateDir:historyRoot,domain:'ev_stock_geography'}).find(x=>x.record_key===initialUs.record_key).bev_count,5);
}finally{fs.rmSync(historyRoot,{recursive:true,force:true});}
console.log('ALIEV_HISTORICAL_STOCK_SCOPE_PROOF_PASS');

const intlBase={aggregate_key:'synthetic-international',source_name:'Synthetic',source_url:'https://example.test/stock',data_status:'verified',source_retrieved_at:'2026-12-29T20:00:00Z'};
const intlFixtures=[
 ['JapanEVStockAggregate',{...intlBase,country_code:'JP',geography_code:'NATIONAL',source_category:'EV',reference_date:'2024-12-31',observed_count:0},{source_category:'PHV'},'observed_count'],
 ['AustraliaEVStockAggregate',{...intlBase,country_code:'AU',state_code:'TOTAL',vehicle_type:'Passenger vehicles',source_motive_power:'Battery/Fuel-cell electric',source_dataset_id:'synthetic-au',reference_date:'2025-01-31',observed_count:0},{state_code:'NSW'},'observed_count'],
 ['UKEVStockAggregate',{...intlBase,country_code:'GB',geography_name:'UK',reference_period:'2026Q1',reference_date:'2026-03-31',body_type:'Total',source_table_id:'VEH0141',bev_count:0},{body_type:'Cars'},'bev_count'],
 ['NZLightEVStockAnnual',{...intlBase,country_code:'NZ',reference_year:2024,source_table_id:'synthetic-nz',bev_count:0},{reference_year:2023},'bev_count'],
 ['EurostatEVStockAggregate',{...intlBase,geo_code:'EU27_2020',geo_name:'European Union',reference_year:2025,source_dataset_id:'road_eqs_carpda',bev_count:0,bev_status_flag:'p'},{geo_code:'DE',geo_name:'Germany'},'bev_count'],
 ['TaipeiEVStockMonthly',{...intlBase,country_code:'TW',geography_name:'Taipei',reference_period_source:'11507',reference_date:'2026-07-31',source_dataset_id:'132097',electric_car_count:0},{reference_period_source:'11506',reference_date:'2026-06-30'},'electric_car_count'],
 ['KoreaEVIndicator',{...intlBase,indicator_key:'synthetic-indicator',country_code:'KR',reference_period:'2025',indicator_name:'EV new-registration share',unit:'percent',scope:'new registrations',value:13},{unit:'ratio'},'value']
];
const internationalRows=[],indicatorRows=[];
for(const [entity,row,variant,valueKey] of intlFixtures){
 const indicator=entity==='KoreaEVIndicator';
 const r=adaptLegacyAliEvEntity({entityName:entity,rows:[row,{...row,...variant}]});
 assert.equal(r.accepted,2);assert.equal(r.excluded,0);
 assert.equal(r.domain,indicator?'ev_market_indicator':'ev_stock_geography');
 assert.equal(new Set(r.records.map(x=>x.record_key)).size,2);
 assert.ok(r.records.every(x=>!x.commercial_rights_verified&&!x.current_coverage_verified));
 assert.equal(r.records[0][valueKey],row[valueKey]);
 assert.equal(global.layers.find(x=>x.entity===entity).owned_adapter_domain,r.domain);
 for(const [patch,reason] of [
  [{data_status:'estimated'},'international_source_status_held'],
  [{source_url:'http://example.test'},'international_source_reference_invalid'],
  [{confidence_pct:0},'international_confidence_invalid'],
  [{[indicator?'indicator_key':'aggregate_key']:''},'international_identity_unresolved'],
  [{[valueKey]:'0'},indicator?'international_indicator_value_invalid':'international_stock_counts_invalid']
 ]){
  const bad=adaptLegacyAliEvEntity({entityName:entity,rows:[{...row,...patch}]});
  assert.equal(bad.accepted,0);assert.equal(bad.exclusions[0].reason,reason);
 }
 (indicator?indicatorRows:internationalRows).push(...r.records);
}
assert.equal(internationalRows.length,12);assert.equal(indicatorRows.length,2);
assert.equal(internationalRows.find(x=>x.geo_code==='EU27_2020').bev_status_flag,'p');
assert.equal(internationalRows.find(x=>x.country_code==='GB').phev_petrol_count,null);
assert.equal(internationalRows.find(x=>x.country_code==='AU').source_motive_power,'Battery/Fuel-cell electric');
assert.equal(indicatorRows[0].value,13);assert.equal(indicatorRows[0].unit,'percent');
assert.equal(indicatorRows[0].scope,'new registrations');
assert.equal(indicatorRows[0].bev_count,undefined);
assert.throws(()=>adaptLegacyAliEvEntity({entityName:'toString',rows:[{}]}),/unsupported_legacy_entity/);
const intlRoot=fs.mkdtempSync(path.join(os.tmpdir(),'aliev-international-proof-'));
try{
 assert.equal(ingestAliEvDomainRecords({stateDir:intlRoot,domain:'ev_stock_geography',records:internationalRows}).inserted,12);
 assert.equal(ingestAliEvDomainRecords({stateDir:intlRoot,domain:'ev_market_indicator',records:indicatorRows}).inserted,2);
 assert.equal(queryAliEvDomain({stateDir:intlRoot,domain:'ev_stock_geography'}).length,12);
 assert.equal(queryAliEvDomain({stateDir:intlRoot,domain:'ev_market_indicator'}).length,2);
 for(const domain of ['local_ev_stock','observed_sessions','ev_registration_flow','charging_inventory'])assert.equal(queryAliEvDomain({stateDir:intlRoot,domain}).length,0);
 const correction=adaptLegacyAliEvEntity({entityName:'JapanEVStockAggregate',rows:[{...intlFixtures[0][1],observed_count:5,source_retrieved_at:'2026-12-29T21:00:00Z'}]});
 assert.equal(correction.records[0].record_key,internationalRows[0].record_key);
 assert.equal(ingestAliEvDomainRecords({stateDir:intlRoot,domain:'ev_stock_geography',records:correction.records}).updated,1);
 assert.equal(queryAliEvDomain({stateDir:intlRoot,domain:'ev_stock_geography'}).find(r=>r.record_key===internationalRows[0].record_key).observed_count,5);
}finally{fs.rmSync(intlRoot,{recursive:true,force:true});}
console.log('ALIEV_COMPLETE_GLOBAL_LAYER_ADAPTER_PROOF_PASS');

const explorerRoot=fs.mkdtempSync(path.join(os.tmpdir(),'aliev-global-explorer-proof-'));
try{
 const fixtures=[...geo.records,...plan.records,...caRecords.records,...myRecords.records,...historyRows,...internationalRows,...indicatorRows,...validPeriods.records];
 for(const layer of global.layers){
  const records=fixtures.filter(x=>x.migration_lineage.source_entity===layer.entity);
  assert.ok(records.length>0,'missing fixture '+layer.entity);
  ingestAliEvDomainRecords({stateDir:explorerRoot,domain:layer.owned_adapter_domain,records:records.map(r=>({...r,source_retrieved_at:'2026-12-29T20:00:00Z'}))});
  const view=inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:layer.entity,limit:100});
  assert.equal(view.state,'HISTORICAL_REVIEW_ONLY',layer.entity);
  assert.equal(view.returned_count,records.length,layer.entity);
  assert.equal(view.withheld_count,0,layer.entity);
  assert.equal(view.response_capped,false);
  assert.equal(view.source_total,null);
  assert.equal(view.latest_observed_at,null);
  assert.equal(view.current_coverage_verified,false);
  assert.equal(view.commercial_release_authorized,false);
  assert.equal(view.execution_authorized,false);
  assert.ok(view.rows.every(x=>x.entity===layer.entity&&x.kind===layer.kind&&/^[a-f0-9]{64}$/.test(x.provenance.object_sha256)&&!x.commercial_rights_verified));
 }
 const cap=inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:'JapanEVStockAggregate',limit:1});
 assert.equal(cap.returned_count,1);assert.equal(cap.response_capped,true);assert.equal(cap.source_total,null);
 assert.equal(cap.read_metrics.objects_read,1);assert.ok(cap.next_cursor);
 const second=inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:'JapanEVStockAggregate',limit:1,cursor:cap.next_cursor});
 assert.equal(second.returned_count,1);assert.equal(second.next_cursor,null);assert.equal(second.response_capped,false);
 assert.notEqual(cap.rows[0].provenance.object_sha256,second.rows[0].provenance.object_sha256);
 assert.equal(inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:'UKEVStockAggregate',cursor:cap.next_cursor}).state,'HELD_INVALID_CURSOR');
 assert.equal(inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:'JapanEVStockAggregate',cursor:'bad!'}).state,'HELD_INVALID_CURSOR');
 const sg=inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:'SingaporeEVStockMonthly'});
 assert.ok(sg.rows.some(x=>x.fields.observed_count===0&&x.fields.source_fuel_type==='Hybrid'));
 const uk=inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:'UKEVStockAggregate'});
 assert.ok(uk.rows.every(x=>x.fields.phev_petrol_count===null));
 const eu=inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:'EurostatEVStockAggregate'});
 assert.ok(eu.rows.every(x=>x.fields.bev_status_flag==='p'));
 const kr=inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:'KoreaEVIndicator'});
 assert.ok(kr.rows.every(x=>x.fields.value===13&&!Object.hasOwn(x.fields,'bev_count')));
 const sensitive={...validPeriods.records[0],source_url:'https://example.test/usage?access_token=synthetic-secret',source_retrieved_at:'2026-12-29T22:00:00Z',driver_id:'synthetic-driver',id_tag:'synthetic-tag',private_notes:'synthetic-private'};
 ingestAliEvDomainRecords({stateDir:explorerRoot,domain:'observed_sessions',records:[sensitive]});
 const usageView=inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:'EVObservedUsageAggregate'});
 const serialized=JSON.stringify(usageView);
 assert.ok(!/synthetic-secret|synthetic-driver|synthetic-tag|synthetic-private|driver_id|id_tag|private_notes/.test(serialized));
 assert.ok(usageView.rows.some(x=>x.provenance.source_origin==='https://example.test'));
 ingestAliEvDomainRecords({stateDir:explorerRoot,domain:'ev_stock_geography',records:[{...internationalRows[0],record_key:'legacy:JapanEVStockAggregate:synthetic-forged',source_retrieved_at:'2026-12-29T23:00:00Z'}]});
 const held=inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:'JapanEVStockAggregate',limit:1});
 assert.equal(held.state,'WITHHELD_STRUCTURAL_REVIEW');assert.equal(held.withheld_count,1);assert.equal(held.response_capped,true);
 assert.equal(held.returned_count,0);
 assert.equal(inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:'JapanEVStockAggregate',cursor:cap.next_cursor}).state,'HELD_STALE_CURSOR');
 assert.ok(held.next_cursor);
 const afterHold=inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:'JapanEVStockAggregate',cursor:held.next_cursor});
 assert.equal(afterHold.returned_count,2);assert.equal(afterHold.next_cursor,null);
 assert.throws(()=>inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:'toString'}),/global_review_entity_not_mapped/);
 assert.throws(()=>inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:'JapanEVStockAggregate',limit:101}),/global_review_limit_invalid/);
 const absent=inspectOwnedAliEvGlobalLayer({stateDir:path.join(explorerRoot,'empty'),entityName:'JapanEVStockAggregate'});
 assert.equal(absent.state,'NO_MATCHING_LOCAL_ROWS');assert.equal(absent.source_total,null);
 // Corruption must be held, not represented as no records or a successful read.
 const index=JSON.parse(fs.readFileSync(path.join(explorerRoot,'domains','ev_stock_geography','index.json'),'utf8'));
 const object=index.entries[internationalRows[0].record_key].sha256;
 fs.writeFileSync(path.join(explorerRoot,'domains','ev_stock_geography','objects',object+'.json'),'corrupt');
 const corrupt=inspectOwnedAliEvGlobalLayer({stateDir:explorerRoot,entityName:'JapanEVStockAggregate'});
 assert.equal(corrupt.state,'HELD_LOCAL_READ_FAILED');assert.equal(corrupt.returned_count,null);
}finally{fs.rmSync(explorerRoot,{recursive:true,force:true});}
console.log('ALIEV_GLOBAL_EXPLORER_REVIEW_PROOF_PASS');

const pageRoot=fs.mkdtempSync(path.join(os.tmpdir(),'aliev-index-page-proof-'));
try{
 const domain='ev_stock_geography';
 const japan=internationalRows.filter(x=>x.migration_lineage.source_entity==='JapanEVStockAggregate');
 const unrelated=adaptLegacyAliEvEntity({entityName:'EVStockHistoryAggregate',rows:Array.from({length:256},(_,i)=>({...usHistory,county_name:'Synthetic county '+i,aggregate_key:'synthetic-county-'+i}))});
 assert.equal(unrelated.accepted,256);
 const rows=[...japan,...unrelated.records].map(r=>({...r,source_retrieved_at:'2026-12-29T20:00:00Z'}));
 assert.equal(ingestAliEvDomainRecords({stateDir:pageRoot,domain,records:rows}).inserted,258);
 const indexPath=path.join(pageRoot,'domains',domain,'index.json');
 const index=JSON.parse(fs.readFileSync(indexPath,'utf8'));
 const unrelatedKey=unrelated.records[0].record_key;
 fs.writeFileSync(path.join(pageRoot,'domains',domain,'objects',index.entries[unrelatedKey].sha256+'.json'),'corrupt unrelated object');
 const first=inspectOwnedAliEvGlobalLayer({stateDir:pageRoot,entityName:'JapanEVStockAggregate',limit:1});
 assert.equal(first.state,'HISTORICAL_REVIEW_ONLY');assert.equal(first.read_metrics.objects_read,1);assert.equal(first.returned_count,1);assert.ok(first.next_cursor);
 const second=inspectOwnedAliEvGlobalLayer({stateDir:pageRoot,entityName:'JapanEVStockAggregate',limit:1,cursor:first.next_cursor});
 assert.equal(second.state,'HISTORICAL_REVIEW_ONLY');assert.equal(second.read_metrics.objects_read,1);assert.equal(second.next_cursor,null);
 assert.notEqual(first.rows[0].provenance.object_sha256,second.rows[0].provenance.object_sha256);
 const repeated=inspectOwnedAliEvGlobalLayer({stateDir:pageRoot,entityName:'JapanEVStockAggregate',limit:1});
 assert.equal(repeated.next_cursor,first.next_cursor);assert.deepEqual(repeated.rows,first.rows);
 const ordered=japan.map(x=>x.record_key).sort();
 assert.equal(first.rows[0].provenance.object_sha256,index.entries[ordered[0]].sha256);
 assert.equal(second.rows[0].provenance.object_sha256,index.entries[ordered[1]].sha256);
 // An unselected corrupt object is not opened and is not certified healthy.
 assert.throws(()=>queryAliEvDomain({stateDir:pageRoot,domain}),/domain_object_integrity_failed/);
 const selected=path.join(pageRoot,'domains',domain,'objects',index.entries[ordered[0]].sha256+'.json');
 fs.truncateSync(selected,1024*1024+1);
 assert.equal(inspectOwnedAliEvGlobalLayer({stateDir:pageRoot,entityName:'JapanEVStockAggregate',limit:1}).state,'HELD_LOCAL_READ_FAILED');
 fs.truncateSync(indexPath,32*1024*1024+1);
 assert.equal(inspectOwnedAliEvGlobalLayer({stateDir:pageRoot,entityName:'JapanEVStockAggregate',limit:1}).state,'HELD_LOCAL_READ_FAILED');
}finally{fs.rmSync(pageRoot,{recursive:true,force:true});}
console.log('ALIEV_GLOBAL_EXPLORER_INDEX_PAGE_PROOF_PASS');

const reportClock='2026-12-29T20:00:00Z';
const recentHistoricalAggregate={aggregate_key:'proof',period_start:'2026-12-01',period_end:'2027-01-01',source_retrieved_at:'2026-12-29T19:59:00Z',source_vintage:'2026-12-29T19:58:00Z'};
const datedEvent={session_start:'2026-11-01T10:00:00Z',session_end:'2026-11-01T11:00:00Z',session_status:'PAID',source_url:'https://example.test/source'};
const freshness=rows=>buildSessionFreshness(rows,reportClock);
assert.equal(freshness([]).freshness_state,'NO_OBSERVED_ROWS');
const historical=freshness([recentHistoricalAggregate]);
assert.equal(historical.latest_observed_at,null);
assert.equal(historical.latest_aggregate_period_end,'2027-01-01T00:00:00.000Z');
assert.equal(historical.local_retrieval_state,'RECENT_LOCAL_METADATA');
assert.equal(historical.refreshed_at,null);
assert.equal(historical.refresh_age_minutes,null);
assert.equal(historical.freshness_state,'UNKNOWN');
assert.equal(historical.source_scan_receipt_verified,false);
assert.equal(historical.current_coverage_verified,false);
assert.equal(freshness([datedEvent]).latest_observed_at,'2026-11-01T11:00:00.000Z');
assert.equal(freshness([datedEvent]).explicit_event_timestamp_records,1);
for(const patch of [
 {session_status:'INVALID'},
 {session_end:'2027-01-01T00:00:00Z'},
 {session_end:'2026-11-01T09:00:00Z'},
 {session_start:'2026-02-30T10:00:00Z'},
 {data_status:'estimated'},
 {source_url:null},
 {session_start:'2026-11-01',session_end:null}
]){
 const held=freshness([{...datedEvent,...patch}]);
 assert.equal(held.latest_observed_at,null);
 assert.equal(held.held_timestamp_records,1);
}
const future=freshness([{...recentHistoricalAggregate,source_retrieved_at:'2027-01-01T00:00:00Z'}]);
assert.equal(future.last_local_retrieval_at,null);assert.equal(future.future_retrieval_records,1);
const modified=freshness([{source_updated_at:reportClock,updated_at:reportClock}]);
assert.equal(modified.latest_observed_at,null);assert.equal(modified.last_local_retrieval_at,null);
assert.equal(freshness([{...recentHistoricalAggregate,period_end:'2026-11-01'}]).held_timestamp_records,1);
const mixed=freshness([recentHistoricalAggregate,datedEvent]);
assert.equal(mixed.latest_observed_at,'2026-11-01T11:00:00.000Z');
assert.equal(mixed.latest_aggregate_period_end,'2027-01-01T00:00:00.000Z');
assert.throws(()=>buildSessionFreshness([],'invalid'),/session_freshness_clock_invalid/);
const freshnessRoot=fs.mkdtempSync(path.join(os.tmpdir(),'aliev-report-freshness-proof-'));
try{
 ingestAliEvDomainRecords({stateDir:freshnessRoot,domain:'observed_sessions',records:[{
  ...recentHistoricalAggregate,record_key:'synthetic-aggregate',latitude:46.6,longitude:-120.5,charging_sessions_count:10,source_url:'https://example.test/usage'
 }]});
 const snap=await buildOwnedAliEvSiteSnapshot({address:'Synthetic site',domainStateDir:freshnessRoot,now:()=>reportClock,geocode:async()=>({latitude:46.6,longitude:-120.5,state:'WA',postal_code:'98901',matched_address:'Synthetic site'}),refreshDomains:async()=>null});
 assert.equal(snap.nearby_observed_usage.length,1);
 assert.equal(snap.session_freshness.latest_observed_at,null);
 assert.equal(snap.session_freshness.refreshed_at,null);
 assert.equal(snap.session_freshness.latest_aggregate_period_end,'2027-01-01T00:00:00.000Z');
 assert.equal(snap.session_freshness.last_local_retrieval_at,'2026-12-29T19:59:00.000Z');
 assert.equal(snap.session_freshness.source_scan_receipt_verified,false);
}finally{fs.rmSync(freshnessRoot,{recursive:true,force:true});}
console.log('ALIEV_REPORT_SESSION_TIMESTAMP_SEMANTICS_PASS');

// Run independent proof blocks even if either fails; retain nonzero exit on any failure.
const reviewFailures=[];
for(const [name,run] of [
 ['three-node-opportunity-pack',async()=>{
const packRoot=fs.mkdtempSync(path.join(os.tmpdir(),'aliev-opportunity-pack-review-'));
try{
 ingestAliEvDomainRecords({stateDir:packRoot,domain:'charging_inventory',records:[{record_key:'shared-charger',external_id:'owned:shared',latitude:46.6,longitude:-120.5,state:'WA',source_url:'https://example.test/inventory?token=synthetic-secret'}]});
 ingestAliEvDomainRecords({stateDir:packRoot,domain:'observed_sessions',records:[{...recentHistoricalAggregate,record_key:'shared-usage',station_external_id:'owned:shared',latitude:46.6,longitude:-120.5,state:'WA',charging_sessions_count:17,source_url:'https://example.test/usage',private_notes:'synthetic-private'}]});
 const nodes=[];
 for(let i=0;i<3;i++){
  const expectedAddress='Synthetic node '+(i+1);
  const snapshot=await buildOwnedAliEvSiteSnapshot({address:expectedAddress,domainStateDir:packRoot,now:()=>reportClock,geocode:async()=>({latitude:46.6+i*0.02,longitude:-120.5,state:'WA',postal_code:'98901',matched_address:expectedAddress}),refreshDomains:async()=>null});
  nodes.push({node_id:'node-'+(i+1),expectedAddress,snapshot});
 }
 const pack=buildAliEvOpportunityPackReview({market:'Synthetic corridor',nodes});
 assert.equal(pack.state,'HUMAN_REVIEW_REQUIRED');assert.equal(pack.nodes.length,3);assert.equal(pack.comparison.length,3);
 assert.equal(pack.intended_offer,'opportunity_pack_250');assert.equal(pack.local_capture_span_minutes,0);
 assert.ok(pack.nodes.every(x=>x.sections.length===14&&x.inventory_candidate_count===1&&x.session_evidence.returned_candidate_records===1));
 assert.ok(pack.comparison.every(x=>x.shared_inventory_record_keys===1&&x.shared_usage_record_keys===1&&!x.overlap_reconciled));
 assert.deepEqual(pack.source_origins,['https://example.test']);assert.equal(pack.source_register_complete,false);
 assert.equal(pack.observed_session_total,null);assert.equal(pack.opportunity_ranking,null);
 for(const key of ['offer_binding_verified','market_membership_verified','exact_site_identities_verified','source_rights_verified','independent_evidence_review_verified','comparable_complete_inventory_verified','delivery_authorized','complete_three_node_pilot','inventory_and_session_totals_additive'])assert.equal(pack[key],false);
 assert.doesNotMatch(JSON.stringify(pack),/synthetic-secret|synthetic-private|shared-charger|shared-usage/);
 const make=xs=>buildAliEvOpportunityPackReview({market:'Synthetic corridor',nodes:xs});
 const project={"project_id":"demo-a","lifecycle_claim":"AWARDED_NOT_COMMISSIONED","charging_class":"DC_FAST","reported_ports":6,"source_date":"2026-06-09","source_url":"https://example.test/project?private=redacted"};
 const lifecycle=make([{...nodes[0],projectLifecycleClaims:[project,{...project,lifecycle_claim:'COMMISSIONING_REPORTED'}]},{...nodes[1],projectLifecycleClaims:[project]},nodes[2]]);
 assert.equal(lifecycle.state,'HUMAN_REVIEW_REQUIRED');
 assert.equal(lifecycle.nodes[0].project_lifecycle_review.projects[0].state,'REVIEW_MULTIPLE_CLAIMS');
 assert.equal(lifecycle.nodes[0].project_lifecycle_review.operating_port_total,null);
 assert.equal(lifecycle.nodes[0].project_lifecycle_review.planned_port_total,null);
 assert.equal(lifecycle.nodes[2].project_lifecycle_review.state,'NOT_PROVIDED');
 assert.equal(lifecycle.comparison[0].shared_project_claim_ids,1);
 assert.equal(lifecycle.comparison[0].project_identity_reconciled,false);
 assert.equal(lifecycle.nodes[0].inventory_candidate_count,1);
 assert.equal(lifecycle.delivery_authorized,false);
 assert.doesNotMatch(JSON.stringify(lifecycle),/private=redacted/);
 assert.equal(make([{...nodes[0],projectLifecycleClaims:[{...project,source_date:'2026-02-30'}]},nodes[1],nodes[2]]).nodes[0].project_lifecycle_review.state,'HELD_INVALID_CLAIMS');
 assert.equal(make([{...nodes[0],projectLifecycleClaims:[{...project,source_url:'https://user:pass@example.test/'}]},nodes[1],nodes[2]]).nodes[0].project_lifecycle_review.state,'HELD_INVALID_CLAIMS');

 assert.equal(make(nodes.slice(0,2)).state,'HELD_THREE_NODE_SCOPE');
 assert.equal(make([...nodes,nodes[0]]).state,'HELD_THREE_NODE_SCOPE');
 assert.equal(make([nodes[0],nodes[0],nodes[2]]).state,'HELD_DISTINCT_NODE_BINDING');
 assert.equal(make([nodes[0],{...nodes[1],node_id:' NODE-1 '},nodes[2]]).state,'HELD_DISTINCT_NODE_BINDING');
 assert.equal(make([nodes[0],{...nodes[1],snapshot:{...nodes[1].snapshot,matched_address:'Other site'}},nodes[2]]).state,'HELD_NODE_EVIDENCE');
 assert.equal(make([nodes[0],{...nodes[1],snapshot:{...nodes[1].snapshot,latitude:91}},nodes[2]]).state,'HELD_NODE_LOCATION');
 assert.equal(make([nodes[0],{...nodes[1],snapshot:{...nodes[1].snapshot,latitude:nodes[0].snapshot.latitude}},nodes[2]]).state,'HELD_DISTINCT_NODE_LOCATION');
 assert.equal(make([nodes[0],{...nodes[1],snapshot:{...nodes[1].snapshot,site_screening_scope:{...nodes[1].snapshot.site_screening_scope,charging_inventory_radius_miles:20}}},nodes[2]]).state,'HELD_INVENTORY_SCOPE');
 assert.equal(make([nodes[0],{...nodes[1],snapshot:{...nodes[1].snapshot,chargers:[]}},nodes[2]]).state,'HELD_INVENTORY_SCOPE');
 const later=await buildOwnedAliEvSiteSnapshot({address:nodes[2].expectedAddress,domainStateDir:packRoot,now:()=> '2026-12-31T20:00:00Z',geocode:async()=>({latitude:46.64,longitude:-120.5,state:'WA',matched_address:nodes[2].expectedAddress}),refreshDomains:async()=>null});
 assert.equal(make([nodes[0],nodes[1],{...nodes[2],snapshot:later}]).state,'HELD_CAPTURE_WINDOW');
}finally{fs.rmSync(packRoot,{recursive:true,force:true});}
console.log('ALIEV_THREE_NODE_OPPORTUNITY_PACK_REVIEW_PROOF_PASS');
 }],
 ['site-session-candidate-review',async()=>{
const sameLabelA={record_key:'first',aggregate_key:'shared',charging_sessions_count:9};
const sameLabelB={record_key:'second',aggregate_key:'shared',charging_sessions_count:12};
assert.deepEqual(reviewMatchedUsage([sameLabelA],[sameLabelA,sameLabelB]).rows,[sameLabelA,sameLabelB]);
assert.equal(reviewMatchedUsage([sameLabelA],[sameLabelA]).distinct_candidate_records,1);
assert.equal(reviewMatchedUsage([{aggregate_key:'shared'}],[{aggregate_key:'shared'}]).distinct_candidate_records,2);
const cappedUsage=reviewMatchedUsage(Array.from({length:65},(_,i)=>({record_key:'k'+i})),[]);
assert.equal(cappedUsage.rows.length,60);assert.equal(cappedUsage.distinct_candidate_records,65);assert.equal(cappedUsage.response_capped,true);
const reviewRoot=fs.mkdtempSync(path.join(os.tmpdir(),'aliev-session-evidence-review-'));
try{
 const coords={latitude:46.6,longitude:-120.5,state:'WA'};
 ingestAliEvDomainRecords({stateDir:reviewRoot,domain:'charging_inventory',records:[{record_key:'charger',external_id:'owned:station',...coords}]});
 ingestAliEvDomainRecords({stateDir:reviewRoot,domain:'observed_sessions',records:[
  {...recentHistoricalAggregate,...coords,...sameLabelA,station_external_id:'owned:station'},
  {...recentHistoricalAggregate,...coords,...sameLabelB,station_external_id:'owned:station'}
 ]});
 // Independently inspect the exact same fixture at the store boundary before the snapshot joins.
 const fixtureKeys=rows=>rows.map(r=>r.record_key).sort();
 const directSpatial=queryAliEvDomain({stateDir:reviewRoot,domain:'observed_sessions',latitude:coords.latitude,longitude:coords.longitude,radiusMiles:20,limit:60});
 const directLinked=queryAliEvDomain({stateDir:reviewRoot,domain:'observed_sessions',limit:500,predicate:r=>r.station_external_id==='owned:station'});
 console.log('ALIEV_SYNTHETIC_JOIN_STORE_TRACE',JSON.stringify({spatial:directSpatial.map(r=>({key:r.record_key,latitude:r.latitude,longitude:r.longitude,distance:r._distance_miles})),linked:directLinked.map(r=>({key:r.record_key,latitude:r.latitude??null,longitude:r.longitude??null,station:r.station_external_id??null}))}));
 assert.deepEqual(fixtureKeys(directSpatial),['first','second'],'both synthetic records have identical nearby coordinates');
 assert.deepEqual(fixtureKeys(directLinked),['first','second'],'both synthetic records link to the same known charger');
 const snap=await buildOwnedAliEvSiteSnapshot({address:'Synthetic review site',domainStateDir:reviewRoot,now:()=>reportClock,geocode:async()=>({...coords,postal_code:'98901',matched_address:'Synthetic review site'}),refreshDomains:async()=>null});
 console.log('ALIEV_SYNTHETIC_JOIN_SNAPSHOT_TRACE',JSON.stringify({join:snap.observed_usage_join,keys:fixtureKeys(snap.nearby_observed_usage)}));
 assert.equal(snap.nearby_observed_usage.length,2);
 assert.equal(snap.observed_usage_join.spatial_records,2);assert.equal(snap.observed_usage_join.station_linked_records,2);
 assert.equal(snap.observed_usage_join.distinct_candidate_records,2);
 assert.equal(snap.source_coverage_manifest.domains.observed_sessions.state,'USAGE_RECORDS_PRESENT_REVIEW_REQUIRED');
 assert.equal(snap.coverage_contract.sessions_utilization.state,'USAGE_RECORDS_PRESENT_REVIEW_REQUIRED');
 assert.equal(snap.session_evidence_review.observed_session_total,null);
 const activeReview=buildAliEvSiteEvidenceReview({snapshot:snap,expectedAddress:'Synthetic review site'});
 assert.equal(activeReview.state,'HUMAN_REVIEW_REQUIRED');
 assert.equal(activeReview.sections.length,14);
 assert.equal(activeReview.scope,'single_site_evidence_review');
 assert.equal(activeReview.session_evidence.returned_candidate_records,2);
 assert.equal(activeReview.session_evidence.observed_session_total,null);
 assert.equal(activeReview.session_evidence.verified_source_refresh_at,null);
 assert.equal(activeReview.session_evidence.latest_explicit_event_timestamp,null);
 assert.equal(activeReview.session_evidence.aggregate_period_end,'2027-01-01T00:00:00.000Z');
 for(const key of ['offer_binding_verified','commercial_rights_verified','source_authenticity_verified','delivery_authorized','complete_three_node_pilot','verified_diligence_signal'])assert.equal(activeReview[key],false);
 assert.equal(buildAliEvSiteEvidenceReview({snapshot:snap,expectedAddress:'Other site'}).state,'HELD_ADDRESS_BINDING');
 assert.equal(buildAliEvSiteEvidenceReview({snapshot:{...snap,source_coverage_manifest:null},expectedAddress:'Synthetic review site'}).state,'HELD_SOURCE_MANIFEST');
 assert.equal(buildAliEvSiteEvidenceReview({snapshot:{...snap,session_evidence_review:null},expectedAddress:'Synthetic review site'}).state,'HELD_SESSION_CONTRACT');
 assert.equal(buildAliEvSiteEvidenceReview({snapshot:{...snap,session_freshness:{...snap.session_freshness,latest_observed_at:'2026-12-29T19:00:00.000Z'}},expectedAddress:'Synthetic review site'}).state,'HELD_SESSION_TIMESTAMP_MISMATCH');
 assert.equal(buildAliEvSiteEvidenceReview({snapshot:{...snap,retrieved_at:'invalid'},expectedAddress:'Synthetic review site'}).state,'HELD_SESSION_TIMESTAMP_MISMATCH');
 assert.equal(buildAliEvSiteEvidenceReview({snapshot:{...snap,session_evidence_review:{...snap.session_evidence_review,observed_session_total:21}},expectedAddress:'Synthetic review site'}).state,'HELD_SESSION_CONTRACT');
 const sensitiveReview=buildAliEvSiteEvidenceReview({snapshot:{...snap,nearby_observed_usage:snap.nearby_observed_usage.map(x=>({...x,private_notes:'synthetic-private'}))},expectedAddress:'Synthetic review site'});
 assert.equal(sensitiveReview.state,'HUMAN_REVIEW_REQUIRED');assert.ok(!JSON.stringify(sensitiveReview).includes('synthetic-private'));

 for(const key of ['source_authenticity_verified','cross_source_overlap_reconciled','commercial_rights_verified','current_coverage_verified','verified_diligence_signal'])assert.equal(snap.session_evidence_review[key],false);
 // Exercise distinct branches: one spatial-only and one station-linked-only candidate.
 const splitRoot=path.join(reviewRoot,'split-paths');
 ingestAliEvDomainRecords({stateDir:splitRoot,domain:'charging_inventory',records:[{record_key:'split-charger',external_id:'owned:split-station',...coords}]});
 ingestAliEvDomainRecords({stateDir:splitRoot,domain:'observed_sessions',records:[
   {...recentHistoricalAggregate,...coords,record_key:'spatial-only',station_external_id:'owned:unrelated',charging_sessions_count:3},
   {...recentHistoricalAggregate,record_key:'linked-only',station_external_id:'owned:split-station',charging_sessions_count:4}
 ]});
 const split=await buildOwnedAliEvSiteSnapshot({address:'Synthetic split site',domainStateDir:splitRoot,now:()=>reportClock,geocode:async()=>({...coords,matched_address:'Synthetic split site'}),refreshDomains:async()=>null});
 assert.deepEqual(fixtureKeys(split.nearby_observed_usage),['linked-only','spatial-only']);
 assert.equal(split.observed_usage_join.spatial_records,1);
 assert.equal(split.observed_usage_join.station_linked_records,1);
 assert.equal(split.observed_usage_join.distinct_candidate_records,2);
 assert.equal(split.session_evidence_review.observed_session_total,null);
 console.log('ALIEV_SPATIAL_AND_STATION_LINK_UNION_PROOF_PASS');
 const empty=await buildOwnedAliEvSiteSnapshot({address:'Synthetic absent site',domainStateDir:path.join(reviewRoot,'empty'),now:()=>reportClock,geocode:async()=>coords,refreshDomains:async()=>null});
 assert.equal(empty.session_evidence_review.state,'NOT_OBSERVABLE');assert.equal(empty.session_evidence_review.observed_session_total,null);
}finally{fs.rmSync(reviewRoot,{recursive:true,force:true});}
console.log('ALIEV_SITE_SESSION_CANDIDATE_REVIEW_PROOF_PASS');
 }]
]){
 try{await run();}catch(error){reviewFailures.push(error);console.error('ALIEV_INDEPENDENT_PROOF_FAILED',name,error);}
}
if(reviewFailures.length)throw new AggregateError(reviewFailures,'AliEV independent review proofs failed');
