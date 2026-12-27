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
