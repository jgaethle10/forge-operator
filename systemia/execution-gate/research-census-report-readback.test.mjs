import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyCensusReportBytes} from './research-census-report-readback.mjs';
const fixture=()=>({schema:'evercraft.research-census.discovery.v1',status:'candidate_inventory_only',
 roots:['/gems','/engineering','/research'],json_examined:4,unique_json_sha256:2,metric_candidate_files:1,
 archive_candidates_listed:1,scan_truncated:false,exclusions:{exact_duplicate_files:2,no_scalar_metric_candidates:1},
 candidates:[{root_index:0,path:'research-result.json',sha256:'a'.repeat(64),metrics:[{field:'tests',reported_count:3}]}],
 archives:[{root_index:2,path:'research-archive.zip',bytes:10}],grand_total:null,warning:'No metric totals certified.'});
const check=r=>{const bytes=Buffer.from(JSON.stringify(r));return verifyCensusReportBytes({bytes,expectedOutputHash:'sha256:'+createHash('sha256').update(bytes).digest('hex')})};
test('clean readback checks exact bytes and returns aggregate only',()=>{
 const r=check(fixture());assert.equal(r.status,'report_structure_verified');assert.equal(r.summary.json_examined,4);
 assert.equal(r.execution_authorized,false);assert.equal(r.input_manifest_verified,false);assert.equal(r.scientific_validation,false);
 assert.equal(JSON.stringify(r).includes('research-result.json'),false);
});
test('wrong digest or oversize held',()=>{
 assert.equal(verifyCensusReportBytes({bytes:Buffer.from('{}'),expectedOutputHash:'sha256:'+'0'.repeat(64)}).status,'held');
 assert.equal(verifyCensusReportBytes({bytes:Buffer.alloc(16777217),expectedOutputHash:'sha256:'+'0'.repeat(64)}).status,'held');
});
test('truncation, unread inputs or invented total held',()=>{
 for(const mutate of [r=>r.scan_truncated=true,r=>r.exclusions.read_or_parse_errors=1,r=>r.grand_total=3]){
  const r=fixture();mutate(r);assert.equal(check(r).status,'held');
 }
});
test('counts and duplicate digest conflicts held',()=>{
 const r=fixture();r.json_examined++;assert.equal(check(r).status,'held');
 const s=fixture();s.candidates.push({...s.candidates[0],path:'other-result.json'});s.metric_candidate_files=2;s.exclusions.no_scalar_metric_candidates=0;
 assert.equal(check(s).status,'held');
});
test('unsafe paths, root index and extra metrics fields held',()=>{
 for(const mutate of [r=>r.candidates[0].path='../result.json',r=>r.candidates[0].root_index=3,
 r=>r.candidates[0].metrics[0].extra='not permitted',r=>r.candidates[0].metrics[0].field='secret_tests',r=>r.candidates[0].metrics[0].reported_count=-1]){
  const r=fixture();mutate(r);assert.equal(check(r).status,'held');
 }
});
