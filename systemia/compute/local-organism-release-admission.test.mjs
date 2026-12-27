import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyReleaseAdmission} from './local-organism-release-admission.mjs';

const expected='a'.repeat(40),other='b'.repeat(40);
const proof={active:true,stable:true,cwdMatches:true,envMatches:true,headMatches:true};
const receipt={schema:'evercraft.local-organism-receipt.v1',release:expected,startedAt:1200,modifiedAt:1300};
const base={expected,notBefore:1000,observedAt:1400,processProof:proof,receipt};
const classify=(overrides={})=>classifyReleaseAdmission({...base,...overrides});

test('fresh matching receipt and stable process establish release binding observation only',()=>{
 assert.equal(classify(),'release_binding_observed');
});
test('wrong or unstable process cannot be rescued by a matching receipt',()=>{
 for(const field of ['cwdMatches','envMatches','headMatches'])
  assert.equal(classify({processProof:{...proof,[field]:false}}),'process_release_binding_mismatch');
 for(const field of ['active','stable'])
  assert.equal(classify({processProof:{...proof,[field]:false}}),'process_unavailable_or_changed');
});
test('old startup receipt is distinguished from a fresh wrong-release receipt',()=>{
 assert.equal(classify({receipt:{...receipt,release:other,startedAt:900,modifiedAt:950}}),'startup_receipt_not_fresh');
 assert.equal(classify({receipt:{...receipt,release:other}}),'fresh_startup_receipt_release_mismatch');
});
test('same release receipt from previous startup is insufficient',()=>{
 for(const field of ['startedAt','modifiedAt'])
  assert.equal(classify({receipt:{...receipt,[field]:900}}),'startup_receipt_not_fresh');
});
test('missing, malformed and future receipt evidence fail closed',()=>{
 assert.equal(classify({receipt:null}),'startup_receipt_unavailable');
 assert.equal(classify({receipt:{...receipt,schema:'unknown'}}),'startup_receipt_unavailable');
 for(const value of [NaN,0,1500])
  assert.equal(classify({receipt:{...receipt,startedAt:value}}),'startup_receipt_time_invalid');
});
test('invalid expected pin or activation threshold cannot pass',()=>{
 for(const options of [{expected:'main'},{notBefore:NaN},{notBefore:1500},{observedAt:0}])
  assert.equal(classify(options),'invalid_admission_request');
});
