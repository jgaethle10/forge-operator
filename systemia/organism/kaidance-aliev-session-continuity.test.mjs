import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {inspectAliEvSessionContinuity as inspect,alievSessionReviewCandidate as candidate} from './kaidance-aliev-session-continuity.mjs';
const now=new Date('2026-12-04T19:00:00Z');
function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'aliev-review-'));
 const write=(name,value,mode=0o600)=>{const file=path.join(root,name);fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});fs.writeFileSync(file,JSON.stringify(value),{mode});return file;};
 try{fn(root,write);}finally{fs.rmSync(root,{recursive:true,force:true});}
}
const base={schema:'evercraft.rivet.session-coverage-baseline.v2',mission_id:'rivet-us-session-sprawl-001',as_of:'2026-09-29T00:27:00Z',accepted_spatial_site_period_rows:6103,unique_spatial_sites:224,observed_sessions_represented:685235,jurisdiction_count:5};
const manifest={schema:'evercraft.systemia.workflow-manifest.v1',workflow_key:'rivet-session-freshness',operational_network_requests_allowed:false,compatibility_bridge_retired:true};
const index={schema:'evercraft.aliev.domain-index.v1',domain:'observed_sessions',updated_at:'2026-12-04T18:59:00Z',entries:{private_site:{sha256:'a'.repeat(64),byte_count:23,retrieved_at:'2026-12-04T18:58:00Z'}}};
const key='domains/observed_sessions/index.json';
test('missing inputs never become zero or current data',()=>fixture(root=>{const r=inspect({root,now});assert.equal(r.historical_baseline,null);assert.equal(r.source_index.indexed_records,null);assert.equal(r.latest_observed_at,null);assert.equal(r.live_source_refresh_verified,false);}));
test('historical baseline and frozen workflow remain dated and held',()=>fixture((root,write)=>{write('systemia/rivet/session-coverage-baseline.json',base);write('systemia/organism/rivet-session-freshness.workflow.json',manifest);const r=inspect({root,now});assert.equal(r.historical_baseline.observed_sessions_represented,685235);assert.equal(r.historical_baseline.live,false);assert.equal(r.refresh_state,'held_owned_source_reconciliation_required');assert.equal(r.last_verified_source_scan_at,null);}));
test('future or invalid baseline withheld',()=>fixture((root,write)=>{write('systemia/rivet/session-coverage-baseline.json',{...base,as_of:'2027-01-01'});assert.equal(inspect({root,now}).historical_baseline,null);}));
test('owner index metadata is not source refresh or observation vintage',()=>fixture((root,write)=>{const indexFile=write(key,index);const r=inspect({root,now,indexFile});assert.equal(r.source_index.indexed_records,1);assert.equal(r.source_index.state,'owner_local_index_readback_only');assert.equal(r.latest_observed_at,null);assert.equal(r.last_verified_source_scan_at,null);assert.ok(!JSON.stringify(r).includes('private_site'));assert.ok(!r.report_consumption_verified);}));
test('explicit empty index is not proof of zero source sessions',()=>fixture((root,write)=>{const indexFile=write(key,{...index,entries:{}});const r=inspect({root,now,indexFile});assert.equal(r.source_index.indexed_records,0);assert.equal(r.live_source_refresh_verified,false);}));
test('future index rejected',()=>fixture((root,write)=>{const indexFile=write(key,{...index,updated_at:'2027-01-01'});assert.equal(inspect({root,now,indexFile}).source_index.indexed_records,null);}));
test('malformed entry rejected',()=>fixture((root,write)=>{const indexFile=write(key,{...index,entries:{bad:{sha256:'invalid'}}});assert.equal(inspect({root,now,indexFile}).source_index.indexed_records,null);}));
test('loose file mode rejected',()=>fixture((root,write)=>{const indexFile=write(key,index,0o644);assert.equal(inspect({root,now,indexFile}).source_index.indexed_records,null);}));
test('symlink source rejected',()=>fixture((root,write)=>{const source=write('other.json',index);const indexFile=path.join(root,key);fs.mkdirSync(path.dirname(indexFile),{recursive:true});fs.symlinkSync(source,indexFile);assert.equal(inspect({root,now,indexFile}).source_index.indexed_records,null);}));
test('candidate is stable review-only priority behind FindMyPart',()=>fixture(root=>{const c=candidate(inspect({root,now}));assert.equal(c.work_key,'aliev:session-freshness-reconcile');assert.equal(c.priority,1);assert.equal(c.execution_authorized,false);assert.equal(c.source_ingest_authorized,false);}));

const historicalFamilies={
 ...base,accepted_spatial_site_period_rows:3,unique_spatial_sites:2,observed_sessions_represented:30,jurisdiction_count:2,jurisdictions:['WA','NY'],
 source_families:[
  {id:'old-wa',jurisdiction:'WA',spatial_rows:1,unique_spatial_sites:1,observed_sessions:10,period_start:'2018-01-01T00:00:00Z',period_end:'2019-01-01T00:00:00Z'},
  {id:'recent-ny',jurisdiction:'NY',spatial_rows:2,unique_spatial_sites:1,observed_sessions:20,period_start:'2026-09-01T00:00:00Z',period_end:'2026-10-01T00:00:00Z'}
 ]
};
test('historical source families reconcile while period boundaries never become observation timestamps',()=>fixture((root,write)=>{
 write('systemia/rivet/session-coverage-baseline.json',historicalFamilies);
 const r=inspect({root,now});const s=r.historical_source_scorecard;
 assert.equal(s.state,'reconciled_historical_only');assert.equal(s.represented_sessions,30);
 assert.equal(s.recorded_sites,2);assert.equal(s.site_period_rows,3);
 assert.equal(s.historical_sessions_at_least_365_days_old,10);
 const ny=s.families.find(x=>x.jurisdiction==='NY');
 assert.equal(ny.period_extends_past_baseline,true);
 assert.equal(ny.observation_age_lower_bound_days,s.baseline_age_days);
 assert.equal(ny.latest_observed_at,null);
 assert.equal(s.live,false);assert.equal(s.current_coverage_verified,false);
 assert.equal(s.commercial_rights_verified,false);assert.equal(r.latest_observed_at,null);
 assert.equal(r.live_source_refresh_verified,false);assert.equal(r.execution_authorized,false);
}));
test('duplicate families, mismatched totals, wrong jurisdiction and impossible time intervals withhold scorecard',()=>fixture((root,write)=>{
 for(const mutate of [
  b=>b.source_families.push({...b.source_families[0]}),
  b=>b.observed_sessions_represented++,
  b=>b.jurisdictions=['WA','CA'],
  b=>b.source_families[0].period_start='2027-01-01T00:00:00Z',
  b=>b.source_families=[],
 ]) {
  const b=JSON.parse(JSON.stringify(historicalFamilies));mutate(b);
  write('systemia/rivet/session-coverage-baseline.json',b);
  const s=inspect({root,now}).historical_source_scorecard;
  assert.equal(s.state,'held');assert.equal(s.live,false);assert.equal(s.families.length,0);
  assert.equal(s.historical_sessions_at_least_365_days_old,null);
 }
}));

test('global layer parity is historical and never authorizes source migration or release',()=>fixture(root=>{
 const r=inspect({root,now});
 const g=r.global_layer_recovery;
 assert.equal(g.historical_layer_count,15);
 assert.equal(g.exact_adapter_route_count,15);
 assert.equal(g.unmapped_layer_count,0);
 assert.equal(g.layers.find(x=>x.entity==='KoreaEVIndicator').owned_adapter_domain,'ev_market_indicator');
 assert.ok(g.layers.every(x=>!x.raw_rows_verified&&!x.commercial_rights_verified));
 for(const entity of ['EVStockHistoryAggregate','EVAdoptionAggregate','SingaporeEVStockMonthly'])assert.equal(g.layers.find(x=>x.entity===entity).owned_adapter_domain,'ev_stock_geography');
 for(const entity of ['EVRegistrationAggregate','MalaysiaEVRegistrationMonthly'])assert.equal(g.layers.find(x=>x.entity===entity).owned_adapter_domain,'ev_registration_flow');
 assert.equal(g.layers.find(x=>x.entity==='MalaysiaEVChargerStateSnapshot').owned_adapter_domain,'ev_infrastructure_planning');
 assert.equal(g.layers.find(x=>x.entity==='EVStockGeoAggregate').owned_adapter_domain,'ev_stock_geography');
 assert.equal(g.current_coverage_verified,false);
 assert.equal(g.execution_authorized,false);
 assert.equal(g.commercial_release_authorized,false);
 assert.equal(r.latest_observed_at,null);
 assert.equal(r.source_ingest_authorized,false);
 assert.equal(r.commercial_release_authorized,false);
 assert.equal(candidate(r).execution_authorized,false);
}));
