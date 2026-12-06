import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {inspectAliEvSessionContinuity as inspect,alievSessionReviewCandidate as candidate} from './kaidance-aliev-session-continuity.mjs';
const now=new Date('2026-12-04T19:00:00Z');
function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'aliev-review-'));
 const write=(name,value,mode=0o600)=>{const file=path.join(root,name);fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});fs.writeFileSync(file,JSON.stringify(value),{mode});fs.chmodSync(file,mode);assert.equal(fs.statSync(file).mode&0o777,mode);return file;};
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
