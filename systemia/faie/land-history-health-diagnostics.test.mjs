import test from 'node:test';
import assert from 'node:assert/strict';
import {projectLandHistoryHealth as project} from './land-history-health-diagnostics.mjs';

test('zero archive with disabled collectors is a condition, not root cause',()=>{
 const p=project({land_history_archive:{status:'active',archived_records:0},official_collectors:{enabled:false}});
 assert.deepEqual(p.observed_conditions,['archive_empty','collectors_reported_disabled','cycle_receipt_not_observed']);
 assert.equal(p.root_cause_verified,false);
});
test('observations without archive actions are distinguished from zero observations',()=>{
 const h={land_history_archive:{status:'active',archived_records:0},official_collectors:{enabled:true,degraded_source_count:1},last_cycle:{status:'partial',official_observations_seen:4,historical_records_archived:0,historical_records_deduped:0}};
 const p=project(h);
 assert.ok(p.observed_conditions.includes('cycle_observations_without_recorded_archive_actions'));
 assert.ok(p.observed_conditions.includes('collector_degradation_reported'));
 assert.ok(!p.observed_conditions.includes('cycle_reported_zero_official_observations'));
 assert.ok(project({...h,last_cycle:{...h.last_cycle,official_observations_seen:0}}).observed_conditions.includes('cycle_reported_zero_official_observations'));
});
test('nonempty archive with healthy cycle reports no negative conditions',()=>{
 const p=project({land_history_archive:{status:'active',archived_records:5,public_regions:1},official_collectors:{enabled:true,degraded_source_count:0},last_cycle:{status:'ok',official_observations_seen:2,historical_records_archived:1,historical_records_deduped:1}});
 assert.equal(p.archived_records,5);
 assert.deepEqual(p.observed_conditions,[]);
});
test('unreported or malformed values stay unknown, never zero',()=>{
 const p=project({land_history_archive:{status:'active',archived_records:'3'},last_cycle:{status:'ok',official_observations_seen:-1}});
 assert.equal(p.archived_records,null);
 assert.equal(p.official_observations_seen,null);
 assert.ok(p.observed_conditions.includes('archive_count_unreported_or_invalid'));
 assert.ok(!p.observed_conditions.includes('archive_empty'));
});
test('raw payloads, URLs, private paths and arbitrary warnings are not emitted',()=>{
 const secret='PRIVATE_SENTINEL';
 const p=project({land_history_archive:{status:'active',archived_records:0,warning:secret,path:secret},official_collectors:{enabled:true,region_profile_id:secret},last_cycle:{status:'partial',errors:[secret],official_collector_receipts:[{url:secret}]}});
 assert.ok(!JSON.stringify(p).includes(secret));
 assert.equal(p.archive_warning,null);
});
test('nonzero cycle archive actions with empty store are an explicit discrepancy',()=>{
 const p=project({land_history_archive:{status:'active',archived_records:0},last_cycle:{status:'ok',historical_records_archived:2}});
 assert.ok(p.observed_conditions.includes('archive_count_and_cycle_actions_disagree'));
 assert.equal(p.root_cause_verified,false);
});
