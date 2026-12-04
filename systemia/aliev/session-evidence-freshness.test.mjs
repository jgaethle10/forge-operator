import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSessionFreshness as build} from './session-evidence-freshness.mjs';
import {buildOwnedAliEvSiteSnapshot} from './source-engine.mjs';
import {ingestAliEvDomainRecords} from './domain-store.mjs';
import {buildYardReport} from '../rivet/report-runtime.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const now='2026-12-04T19:00:00Z';
const fresh={source_retrieved_at:'2026-12-04T18:30:00Z',session_end:'2026-11-12T18:00:00Z'};
const old={retrieved_at:'2026-11-30T00:00:00Z',period_end:'2026-11-30'};
test('recent retrieval does not make historical observation new',()=>{
 const r=build([fresh],now);
 assert.equal(r.freshness_state,'FRESH');
 assert.equal(r.latest_observed_at,'2026-11-12T18:00:00.000Z');
 assert.equal(r.source_scan_verified,false);
});
test('one recent retrieval cannot mask a stale record',()=>{
 const r=build([fresh,old],now);
 assert.equal(r.freshness_state,'STALE');
 assert.equal(r.refresh_age_minutes,30);
 assert.equal(r.oldest_retrieved_at,'2026-11-30T00:00:00.000Z');
 assert.equal(r.latest_observed_at,'2026-11-30T00:00:00.000Z');
});
test('missing row retrieval clock prevents FRESH',()=>{
 const r=build([fresh,{period_start:'2026-11-01'}],now);
 assert.equal(r.freshness_state,'UNKNOWN');
 assert.equal(r.retrieval_timestamp_count,1);
 assert.equal(r.observed_record_count,2);
});
test('publisher update dates are not retrieval or observation clocks',()=>{
 const r=build([{updated_at:now,source_updated_at:now,source_vintage:now}],now);
 assert.equal(r.refreshed_at,null);
 assert.equal(r.latest_observed_at,null);
});
test('future retrieval or future observation withheld',()=>{
 const r=build([{retrieved_at:'2026-12-05T00:00:00Z',period_end:'2026-12-31'}],now);
 assert.equal(r.freshness_state,'UNKNOWN');
 assert.equal(r.latest_observed_at,null);
});
test('invalid calendar date and timezone-free retrieval withheld',()=>{
 const r=build([{retrieved_at:'2026-12-04T18:00:00',period_end:'2026-11-31'}],now);
 assert.equal(r.refreshed_at,null);
 assert.equal(r.latest_observed_at,null);
});
test('invalid preferred clock does not fall back to a conflicting timestamp',()=>{
 const r=build([{source_retrieved_at:'bad',retrieved_at:fresh.source_retrieved_at}],now);
 assert.equal(r.freshness_state,'UNKNOWN');
});
test('unknown assembly time does not verify freshness',()=>{
 assert.equal(build([fresh],'bad').freshness_state,'UNKNOWN');
});
test('empty selection does not imply zero market activity',()=>{
 const r=build([],now);
 assert.equal(r.freshness_state,'NO_OBSERVED_ROWS');
 assert.equal(r.source_scan_verified,false);
});
test('threshold exceeded by one second is stale',()=>{
 assert.equal(build([{retrieved_at:'2026-12-04T17:29:59Z'}],now).freshness_state,'STALE');
 assert.equal(build([{retrieved_at:'2026-12-04T17:30:00Z'}],now).freshness_state,'FRESH');
});
test('invalid threshold fails closed',()=>assert.throws(()=>build([fresh],now,{freshScanMinutes:0})));
const domains=['geocoding','charging_inventory','traffic','traffic_temporal','utility_service_area','utility_tariff','incentives','parcel_planning','local_ev_stock','observed_sessions','freight','dwell_context','deep_market_evidence','provenance'];
const coverage={schema:'evercraft.rivet.source-coverage.v1',domains:Object.fromEntries(domains.map(k=>[k,{state:'CONNECTED'}]))};
test('report rechecks a cached snapshot at assembly and ignores stale FRESH assertion',()=>{
 const report=buildYardReport({address:'Synthetic address',sourceSnapshot:{nearby_observed_usage:[fresh,old],source_coverage_manifest:coverage,session_freshness:{freshness_state:'FRESH',refreshed_at:now}},retrievedAt:now});
 assert.equal(report.freshness.session_data.freshness_state,'STALE');
 assert.equal(report.freshness.session_data.source_scan_verified,false);
 assert.equal(report.freshness.session_data.observed_record_count,2);
 assert.equal(report.evidence.session_freshness.oldest_retrieved_at,'2026-11-30T00:00:00.000Z');
});
test('owned snapshot does not promote store fallback metadata to source retrieval',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'aliev-freshness-proof-'));
 try{
  ingestAliEvDomainRecords({stateDir:root,domain:'observed_sessions',records:[{record_key:'test-session',latitude:47,longitude:-122,period_end:'2026-11-30',updated_at:now,charging_sessions_count:10}]});
  const snapshot=await buildOwnedAliEvSiteSnapshot({address:'Synthetic address',domainStateDir:root,geocode:async()=>({latitude:47,longitude:-122,state:'WA'}),now:()=>now});
  assert.equal(snapshot.nearby_observed_usage.length,1);
  assert.equal(snapshot.session_freshness.freshness_state,'UNKNOWN');
  assert.equal(snapshot.session_freshness.refreshed_at,null);
  assert.equal(snapshot.session_freshness.latest_observed_at,'2026-11-30T00:00:00.000Z');
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
