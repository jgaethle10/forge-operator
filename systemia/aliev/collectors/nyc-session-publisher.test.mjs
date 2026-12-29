import test from 'node:test';
import assert from 'node:assert/strict';
import {publisherMonths,observeNycSessionPublisher as observe,compareNycSessionPublisherObservations as compare} from './nyc-session-publisher.mjs';
const now=new Date('2026-12-04T19:00:00Z');
const summary=[{rows:'100',latest_date:'2026-11-08T00:00:00.000'}];
const nov=[{session_status:'PAID',rows:'10',latest_date:'2026-11-08T00:00:00.000'},{session_status:'INVALID',rows:'2',latest_date:'2026-11-07T00:00:00.000'}];
function withMetrics(row){
 const n=Number(row?.rows);
 if(!Number.isSafeInteger(n)||n<0)return row;
 return {energy_count:n,energy_sum:n===0?null:String(n),duration_count:n,duration_sum:n===0?null:String(n*2),...row};
}
function mock(bodies,calls=[]){return async(url,opts)=>{calls.push({url,opts});const body=bodies.shift();if(body instanceof Error)throw body;return {ok:true,json:async()=>Array.isArray(body)?body.map(withMetrics):body}}}
test('rolling calendar months respect New York date and year boundary',()=>{assert.deepEqual(publisherMonths('2027-01-01T02:00:00Z'),{day:'2026-12-31',months:[{start:'2026-12-01',end:'2027-01-01'},{start:'2026-11-01',end:'2026-12-01'},{start:'2026-10-01',end:'2026-11-01'}]})});
test('aggregate observations preserve publisher vintage and separate status counts',async()=>{const calls=[];const r=await observe({now,fetchImpl:mock([summary,[],nov,[]],calls)});assert.equal(r.state,'publisher_observed_not_ingested');assert.equal(r.publisher_row_count,100);assert.equal(r.latest_published_local_date,'2026-11-08');assert.equal(r.partitions[1].publisher_rows,12);assert.equal(r.partitions[1].valid_status_rows,10);assert.equal(r.partitions[1].other_status_rows,2);assert.equal(r.partitions[0].latest_published_local_date,null);assert.equal(r.partitions[1].calendar_month_complete_verified,false);assert.equal(r.source_ingest_performed,false);assert.equal(r.source_scan_receipt_verified,false);assert.equal(r.report_release_authorized,false);assert.equal(calls.length,4);for(const {url,opts} of calls){assert.equal(new URL(url).hostname,'data.cityofnewyork.us');assert.equal(opts.redirect,'error');assert.doesNotMatch(url,/driver_id|id_tag/);assert.equal(opts.method,'GET')}});
test('explicit empty publisher remains zero rows rather than unknown or fresh usage',async()=>{const r=await observe({now,fetchImpl:mock([[{rows:'0'}],[],[],[]])});assert.equal(r.publisher_row_count,0);assert.equal(r.latest_published_local_date,null);assert.equal(r.state,'publisher_observed_not_ingested');assert.equal(r.partitions.every(x=>x.publisher_rows===0&&!x.calendar_month_complete_verified),true)});
for(const [name,bodies] of Object.entries({unavailable:[new Error('unavailable')],missingSummary:[[]],missingCount:[[{latest_date:'2026-11-08'}]],futureWatermark:[[{rows:100,latest_date:'2027-01-01'}]],invalidDate:[[{rows:100,latest_date:'2026-11-31'}]],badPartition:[summary,[{session_status:'PAID',rows:'1',latest_date:'2026-11-08'}]],duplicateStatus:[summary,[],[nov[0],nov[0]]],partialScan:[summary,[],new Error('timeout')],countConflict:[[{rows:1,latest_date:'2026-11-08'}],[],nov],limitReached:[summary,Array.from({length:100},()=>nov[0])]}))test('holds '+name,async()=>{const r=await observe({now,fetchImpl:mock([...bodies])});assert.equal(r.state,'held_publisher_unavailable_or_inconsistent');assert.equal(r.publisher_row_count,null);assert.equal(r.latest_published_local_date,null);assert.deepEqual(r.partitions,[]);assert.equal(r.source_ingest_performed,false)});

test('stable fingerprint ignores check time, status order and equivalent decimal formatting',async()=>{
 const a=await observe({now,fetchImpl:mock([summary,[],nov,[]])});
 const reformatted=nov.map(r=>({...r,energy_sum:String(r.rows)+'.000',duration_sum:String(Number(r.rows)*2)+'.00'})).reverse();
 const b=await observe({now:new Date('2026-12-04T20:00:00Z'),fetchImpl:mock([summary,[],reformatted,[]])});
 assert.match(a.aggregate_fingerprint_sha256,/^[a-f0-9]{64}$/);
 assert.equal(a.aggregate_fingerprint_sha256,b.aggregate_fingerprint_sha256);
 assert.notEqual(a.checked_at,b.checked_at);
 assert.equal(a.partitions[1].status_metrics.PAID.energy_kwh.sum,'10');
});
test('same-count same-watermark energy or duration correction changes fingerprint',async()=>{
 const original=await observe({now,fetchImpl:mock([summary,[],nov,[]])});
 for(const patch of [{energy_sum:'10.25'},{duration_sum:'20.5'},{energy_count:9}]){
  const corrected=await observe({now,fetchImpl:mock([summary,[],[{...nov[0],...patch},nov[1]],[]])});
  assert.equal(corrected.state,'publisher_observed_not_ingested');
  assert.equal(corrected.publisher_row_count,original.publisher_row_count);
  assert.equal(corrected.latest_published_local_date,original.latest_published_local_date);
  assert.notEqual(corrected.aggregate_fingerprint_sha256,original.aggregate_fingerprint_sha256);
  assert.equal(corrected.source_ingest_performed,false);
 }
});
test('preserve unknown measurement versus real zero and signed publisher corrections',async()=>{
 const r=await observe({now,fetchImpl:mock([summary,[],[{...nov[0],energy_count:0,energy_sum:null,duration_count:10,duration_sum:'-0.000'},{...nov[1],energy_sum:'-0.125'}],[]])});
 assert.equal(r.state,'publisher_observed_not_ingested');
 assert.deepEqual(r.partitions[1].status_metrics.PAID.energy_kwh,{measured_rows:0,sum:null});
 assert.deepEqual(r.partitions[1].status_metrics.PAID.charge_duration_min,{measured_rows:10,sum:'0'});
 assert.equal(r.partitions[1].status_metrics.INVALID.energy_kwh.sum,'-0.125');
});
for(const [name,patch] of Object.entries({missingCount:{energy_count:undefined},tooMany:{energy_count:11},missingSum:{energy_sum:null},sumWithoutMeasurement:{energy_count:0,energy_sum:'0'},invalidSum:{duration_sum:'NaN'}})){
 test('holds invalid aggregate metrics: '+name,async()=>{
  const r=await observe({now,fetchImpl:mock([summary,[],[{...nov[0],...patch},nov[1]],[]])});
  assert.equal(r.state,'held_publisher_unavailable_or_inconsistent');
  assert.equal(r.aggregate_fingerprint_sha256,null);assert.equal(r.publisher_metrics,null);
  assert.deepEqual(r.partitions,[]);
 });
}
test('summary watermark in rolling window must be represented by a partition',async()=>{
 const r=await observe({now,fetchImpl:mock([summary,[],[],[]])});
 assert.equal(r.state,'held_publisher_unavailable_or_inconsistent');assert.equal(r.aggregate_fingerprint_sha256,null);
});
test('aggregate selection remains four requests with no raw identifiers',async()=>{
 const calls=[];const r=await observe({now,fetchImpl:mock([summary,[],nov,[]],calls)});
 assert.equal(r.state,'publisher_observed_not_ingested');assert.equal(calls.length,4);
 for(const {url,opts} of calls){
  const parsed=new URL(url),sel=parsed.searchParams.get('$select');
  assert.match(sel,/sum\(energy_provided_kwh\)/);
  assert.match(sel,/sum\(charge_duration_min\)/);
  assert.doesNotMatch(sel,/driver_id|id_tag/);assert.equal(opts.method,'GET');
 }
});

test('comparison distinguishes aggregate corrections, unchanged signal and window shift without asserting raw equality',async()=>{
 const a=await observe({now,fetchImpl:mock([summary,[],nov,[]])});
 const b=await observe({now:new Date('2026-12-04T20:00:00Z'),fetchImpl:mock([summary,[],nov,[]])});
 const c=await observe({now:new Date('2026-12-04T21:00:00Z'),fetchImpl:mock([summary,[],[{...nov[0],energy_sum:'10.25'},nov[1]],[]])});
 const next=await observe({now:new Date('2027-01-02T19:00:00Z'),fetchImpl:mock([summary,[],[],nov])});
 assert.equal(compare(a,b).state,'NO_AGGREGATE_CHANGE_DETECTED');
 assert.equal(compare(b,c).state,'AGGREGATE_CHANGE_DETECTED_RECONCILE');
 assert.equal(compare(c,next).state,'ROLLING_WINDOW_CHANGED_REBASE_REQUIRED');
 assert.equal(compare(c,a).state,'HELD_COMPARISON_UNAVAILABLE');
 assert.equal(compare(a,{...b,aggregate_fingerprint_sha256:null}).state,'HELD_COMPARISON_UNAVAILABLE');
 for(const pair of [[a,b],[b,c],[c,next],[c,a]]){
  const r=compare(...pair);assert.equal(r.raw_corpus_equality_verified,false);assert.equal(r.source_ingest_authorized,false);assert.equal(r.live_refresh_verified,false);
 }
});
