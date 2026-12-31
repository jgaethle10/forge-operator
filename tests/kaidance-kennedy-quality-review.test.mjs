import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {classifyKennedyQualityReceipt,kennedyQualityHash}
 from '../systemia/organism/kaidance-kennedy-quality-review.mjs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const now=new Date('2026-11-25T22:15:00.000Z');
const base=()=>({
 schema:'evercraft.kennedy.quality-proof.v1',
 observed_at:now.toISOString(),product_key:'kennedy-space-station',
 source_commit:'a'.repeat(40),source_rights_state:'synthetic_fixture',
 tests:{source_contract_passed:true,render_test_passed:true,pdf_visual_review_passed:false},
 quality_gate:'needs_improvement',gaps:['source_imagery_missing','pdf_visual_review_needed'],
 authority:{execution_authorized:false,production_release_authorized:false,
  engineering_authority:false,actual_development_completed:false,customer_data_used:false},
 receipt_hash:null
});
const signed=body=>({...body,receipt_hash:kennedyQualityHash({...body,receipt_hash:null})});

test('Kennedy absent input stays HOLD without injecting phantom heartbeat work',()=>{
 const r=classifyKennedyQualityReceipt(null,now);
 assert.equal(r.status,'not_connected');
 assert.equal(r.review_candidates.length,0);
 assert.equal(r.actual_development_completed,false);
});
test('synthetic render success does not claim historical quality or real site readiness',()=>{
 const r=classifyKennedyQualityReceipt(signed(base()),now);
 assert.equal(r.status,'verified_review_receipt');
 assert.equal(r.observed_quality_proofs_complete,false);
 assert.equal(r.production_ready,false);
 assert.equal(r.actual_development_completed,false);
 assert.equal(r.review_candidates[0].action,'review_kennedy_actual_pdf_page_images');
 const green=base();green.tests.pdf_visual_review_passed=true;
 const complete=classifyKennedyQualityReceipt(signed(green),now);
 assert.equal(complete.observed_quality_proofs_complete,true);
 assert.equal(complete.production_ready,false);
 assert.equal(complete.review_candidates[0].action,'qualify_licensed_registered_site_imagery_before_real_plan');
});
test('bad rights, false claims, stale times and tampering fail closed',()=>{
 const good=signed(base());
 for(const change of [
  x=>{x.authority.execution_authorized=true},
  x=>{x.authority.customer_data_used=true},
  x=>{x.authority.actual_development_completed=true},
  x=>{x.source_rights_state='scraped_proprietary'},
  x=>{x.gaps=['secret/path']},
  x=>{x.tests.source_contract_passed=false},
  x=>{x.source_commit='not-a-sha'}
 ]){
  const bad=structuredClone(good);change(bad);
  assert.equal(classifyKennedyQualityReceipt(bad,now).status,'invalid');
 }
 assert.equal(classifyKennedyQualityReceipt(good,new Date(+now+16*60000)).status,'stale');
 assert.equal(classifyKennedyQualityReceipt(good,new Date(+now-61000)).status,'invalid');
});
// Cross-language fixture contract only: neither a real PDF render nor a resident run.
test('Python producer output is accepted as held synthetic review by the existing JS classifier',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kennedy-receipt-contract-'));
 try{
  const producerDir=fileURLToPath(new URL('../products/kennedy-space-station/',import.meta.url));
  const code=[
   'import json, sys',
   'sys.path.insert(0, sys.argv[1])',
   'from test_kaidance_quality_receipt import KennedyKaidanceReceiptTests',
   'from emit_kaidance_quality_receipt import produce',
   'base, _, _ = KennedyKaidanceReceiptTests().fixture(sys.argv[2])',
   'print(json.dumps(produce(base, "a" * 40)))'
  ].join('\n');
  const value=JSON.parse(execFileSync('python3',['-B','-c',code,producerDir,root],{encoding:'utf8',timeout:10000,maxBuffer:65536}));
  const observed=new Date(value.observed_at);
  const result=classifyKennedyQualityReceipt(value,observed);
  assert.equal(result.status,'verified_review_receipt');
  assert.equal(result.source_rights_state,'synthetic_fixture');
  assert.equal(result.production_ready,false);
  assert.equal(result.actual_development_completed,false);
  assert.equal(result.review_candidates[0].execution_authorized,false);
  assert.equal(result.review_candidates[0].action,'review_kennedy_actual_pdf_page_images');
  assert.equal(classifyKennedyQualityReceipt(value,new Date(+observed+16*60000)).status,'stale');
  value.tests.pdf_visual_review_passed=true;
  assert.equal(classifyKennedyQualityReceipt(value,observed).status,'invalid');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
