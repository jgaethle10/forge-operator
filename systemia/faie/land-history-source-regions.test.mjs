import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseUsgsWaterFeature } from '../sentinel/sources/usgs-water.mjs';
import { normalizeUsdmCountyRows } from './usdm-source.mjs';
import { sentinelObservationToFaie, faieCollectorConfigFromEnv } from './collectors.mjs';
import { publicHistoryFromOfficialObservation } from './land-history-ledger.mjs';
import { createFaieRuntime } from './runtime.mjs';

const checkedAt='2026-11-19T20:00:00.000Z';
const config=faieCollectorConfigFromEnv({FAIE_REGION_PROFILE:'yakima-basin-wa'});
function waterFeature(station='USGS-12484500',time=checkedAt){
  return {id:'fixture-water:'+station,type:'Feature',geometry:{type:'Point',coordinates:[-120.5,46.8]},properties:{
    monitoring_location_id:station,monitoring_location_name:'Yakima River at Umtanum',
    county_name:'Kittitas',state_name:'Washington',parameter_code:'00060',
    time,value:1200,unit_of_measure:'ft3/s',approval_status:'approved'
  }};
}
function droughtRow(fips,date=20261117){
  return {MapDate:date,FIPS:fips,None:20,D0:80,D1:55,D2:25,D3:5,D4:0};
}
function drought(fips){
  return sentinelObservationToFaie(normalizeUsdmCountyRows([droughtRow(fips)],{
    fips,checkedAt,sourceUrl:'https://usdmdataservices.unl.edu/api/CountyStatistics/GetDroughtSeverityStatisticsByAreaPercent?aoi='+fips
  }),{regionAliases:fips==='53077'?config.region_aliases:[]});
}
function water(station){
  return sentinelObservationToFaie(parseUsgsWaterFeature(waterFeature(station)),{regionAliases:config.region_aliases});
}

test('real USDM adapter geography maps Yakima and Tri-Cities independently',()=>{
  const yak=drought('53077'),benton=drought('53005'),franklin=drought('53021');
  assert.match(yak.region_keys[0],/Yakima County/);
  assert.equal(publicHistoryFromOfficialObservation(yak)?.land_id,'region:yakima-wa');
  assert.equal(publicHistoryFromOfficialObservation(benton)?.land_id,'region:tri-cities-wa');
  assert.equal(publicHistoryFromOfficialObservation(franklin)?.land_id,'region:tri-cities-wa');
  assert.equal(publicHistoryFromOfficialObservation(yak)?.evidence_state,'reported');
});

test('real USGS adapter requires verified station and regional profile aliases',()=>{
  const known=water('USGS-12484500');
  assert.match(known.region_keys[0],/Yakima River/);
  assert.equal(publicHistoryFromOfficialObservation(known)?.land_id,'region:yakima-wa');
  assert.equal(publicHistoryFromOfficialObservation(water('USGS-99999999')),null);
  assert.equal(publicHistoryFromOfficialObservation({...known,region_keys:[known.region_keys[0],'yakima-wa']}),null);
});

test('conflicting county provenance, arbitrary aliases, and nonofficial inputs remain excluded',()=>{
  const benton=drought('53005');
  const wrong=structuredClone(benton);
  wrong.region_keys[1]='yakima-wa';
  assert.equal(publicHistoryFromOfficialObservation(wrong),null);
  const mismatched=structuredClone(benton);
  mismatched.metadata.adapter_receipt.county_fips='53077';
  assert.equal(publicHistoryFromOfficialObservation(mismatched),null);
  assert.equal(publicHistoryFromOfficialObservation({...benton,source_system:'systemia_radar'}),null);
  assert.equal(publicHistoryFromOfficialObservation({...benton,provenance_refs:['https://evil.example/']}),null);
  assert.equal(publicHistoryFromOfficialObservation({...benton,region_keys:['global','tri-cities-wa']}),null);
});

test('official collector cycle archives adapter-shaped observations and restart preserves dedupe',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'faie-history-region-'));
  let rt;
  const date=Number(new Date().toISOString().slice(0,10).replaceAll('-',''));
  const feature=waterFeature('USGS-12484500',new Date().toISOString());
  try{
    rt=createFaieRuntime({stateDir:dir,collectorConfig:{...config,nws_enabled:false,nwps_gauges:[]},fetchImpl:async(url)=>{
      const u=new URL(url);
      if(u.hostname==='api.waterdata.usgs.gov')return {ok:true,json:async()=>({features:[feature]})};
      if(u.hostname==='usdmdataservices.unl.edu')return {ok:true,text:async()=>JSON.stringify([droughtRow(u.searchParams.get('aoi'),date)])};
      throw new Error('unexpected fixture source');
    }});
    const first=await rt.runOnce();
    assert.equal(first.official_observations_seen,4);
    assert.equal(first.historical_records_archived,4);
    assert.equal(first.errors.length,0);
    assert.equal(rt.health().land_history_archive.archived_records,4);
    assert.equal(rt.historyForRegion('yakima-wa').records.length,2);
    assert.equal(rt.historyForRegion('tri-cities-wa').records.length,2);
    const second=await rt.runOnce();
    assert.equal(second.historical_records_deduped,4);
    rt.close();
    rt=createFaieRuntime({stateDir:dir,collectorConfig:{enabled:false}});
    assert.equal(rt.health().land_history_archive.archived_records,4);
    assert.equal(rt.health().land_history_archive.backfilled_existing_public_records,0);
    assert.equal(rt.historyArchiveIntegrity().ok,true);
  }finally{rt?.close();fs.rmSync(dir,{recursive:true,force:true})}
});

test('existing adapter-shaped observation state backfills into the empty archive on reopen',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'faie-history-region-backfill-'));
  let rt;
  try{
    rt=createFaieRuntime({stateDir:dir,collectorConfig:{enabled:false}});
    rt.ingest(water('USGS-12484500'),{now:checkedAt});
    rt.ingest(drought('53077'),{now:checkedAt});
    rt.ingest(drought('53005'),{now:checkedAt});
    rt.ingest(water('USGS-99999999'),{now:checkedAt});
    assert.equal(rt.health().land_history_archive.archived_records,0);
    rt.close();
    rt=createFaieRuntime({stateDir:dir,collectorConfig:{enabled:false}});
    assert.equal(rt.health().land_history_archive.backfilled_existing_public_records,3);
    assert.equal(rt.health().land_history_archive.archived_records,3);
    assert.equal(rt.historyForRegion('yakima-wa').records.length,2);
    assert.equal(rt.historyForRegion('tri-cities-wa').records.length,1);
    assert.equal(rt.historyArchiveIntegrity().ok,true);
  }finally{rt?.close();fs.rmSync(dir,{recursive:true,force:true})}
});
