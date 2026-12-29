import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeWaterGate} from '../systemia/faie/water-gate-diagnostic.mjs';
test('healthy collector count is not proof of returned water evidence',()=>{
 const d=summarizeWaterGate({official_collectors:{enabled:true,healthy_source_count:3,usgs_water_site_count:4,nwps_gauge_count:0}},{
 findings:Array.from({length:20},()=>({source_family:'nws-api',dimensions:['weather']})),
 coverage:{horizon_days:90,covered_dimensions:['weather'],missing_dimensions:['water']},
 evidence_acquisition_queue:[{dimension:'water'}]});
 assert.equal(d.observed_condition,'no_returned_water_findings');
 assert.equal(d.collectors.healthy,3);
 assert.equal(d.investigation.returned_result_cap_reached,true);
 assert.equal(d.investigation.water_acquisition_requested,true);
 assert.equal(d.root_cause_verified,false);
 assert.equal(d.release_authority,false);
});
test('distinguishes missing lineage and never promotes it to acceptance',()=>{
 const d=summarizeWaterGate({}, {findings:[{source_family:'usgs-water-data-api',dimensions:['water'],provenance_refs:['local-id']}]});
 assert.equal(d.observed_condition,'returned_water_missing_source_link');
 assert.equal(d.investigation.water_source_linked,0);
 assert.equal(d.collectors.usgs_sites,null);
});
test('bounded diagnostics omit full findings and private/free-form strings',()=>{
 const d=summarizeWaterGate({official_collectors:{region_profile_id:'private/path?secret=1'}},{
 findings:[{summary:'PRIVATE_SENTINEL',source_family:'https://private.example/secret',dimensions:['water'],provenance_refs:['https://private.example/PRIVATE_SENTINEL']}],
 coverage:{covered_dimensions:['water','PRIVATE_SENTINEL'],horizon_days:90}});
 assert.equal(d.observed_condition,'water_findings_with_source_link');
 assert.equal(d.investigation.water_source_linked,1);
 assert.equal(d.collectors.region_profile_id,null);
 assert.deepEqual(d.investigation.source_families,[]);
 assert.ok(!JSON.stringify(d).includes('PRIVATE_SENTINEL'));
 assert.ok(!JSON.stringify(d).includes('private.example'));
});
test('missing or zero configuration stays distinct and never establishes root cause',()=>{
 const absent=summarizeWaterGate({},null);
 assert.equal(absent.collectors.usgs_sites,null);
 const zero=summarizeWaterGate({official_collectors:{enabled:true,usgs_water_site_count:0,nwps_gauge_count:0}},null);
 assert.equal(zero.review_hint,'check_unconfigured_gauges_and_other_water_sources');
 assert.equal(zero.root_cause_verified,false);
});


test('last cycle distinguishes water collector response counts from findings and admission',()=>{
 const d=summarizeWaterGate({last_cycle:{status:'ok',official_observations_seen:40,official_collector_receipts:[
  {source_id:'usgs-water-latest-continuous',status:'ok',item_count:4,raw_url:'https://private.example/secret',reason:'PRIVATE_SENTINEL'},
  {source_id:'nwps-river-gauges',status:'disabled',item_count:0},
  {source_id:'private-source',status:'ok',item_count:36}
 ]}},{findings:[]});
 const c=d.last_cycle_water_collectors;
 assert.equal(c.official_observations_seen,40);
 assert.deepEqual(c.sources.map(x=>x.condition),['observations_reported','collector_disabled']);
 assert.deepEqual(c.sources.map(x=>x.item_count),[4,0]);
 assert.equal(c.admission_by_source_verified,false);assert.equal(c.freshness_verified,false);assert.equal(c.scope_relevance_verified,false);
 assert.equal(d.observed_condition,'no_returned_water_findings');assert.equal(d.release_authority,false);
 assert.ok(!JSON.stringify(d).includes('PRIVATE_SENTINEL'));assert.ok(!JSON.stringify(d).includes('private.example'));assert.ok(!JSON.stringify(d).includes('private-source'));
});
test('zero, missing, invalid and duplicate source receipts do not imply water availability',()=>{
 const inspect=receipts=>summarizeWaterGate({last_cycle:{official_collector_receipts:receipts}},{}).last_cycle_water_collectors.sources[0];
 const row={source_id:'usgs-water-latest-continuous',status:'ok',item_count:0};
 assert.equal(inspect([row]).condition,'zero_observations_reported');
 assert.equal(inspect([]).condition,'source_receipt_missing');
 assert.equal(inspect(null).condition,'receipt_list_unavailable');
 assert.equal(inspect([row,row]).condition,'duplicate_source_receipt');assert.equal(inspect([row,row]).item_count,null);
 assert.equal(inspect([{...row,item_count:-1}]).condition,'returned_count_unreported');
 assert.equal(inspect([{...row,status:'partial'}]).condition,'collector_degraded');
 assert.equal(inspect([{...row,status:'PRIVATE_SENTINEL'}]).condition,'source_status_unverified');
 assert.equal(inspect(Array(101).fill(row)).condition,'receipt_list_unavailable');
});
