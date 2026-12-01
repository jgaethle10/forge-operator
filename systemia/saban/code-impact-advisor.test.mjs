import test from 'node:test';
import assert from 'node:assert/strict';
import {adviseSabanCodeChange} from './code-impact-advisor.mjs';

const topology={source_revision:'known-snapshot',
  nodes:[{node_key:'f1',node_type:'file',file_path:'src/a.mjs'}],edges:[]};

test('Saban refuses absent or mismatched architecture snapshot revision',()=>{
  const noPin=adviseSabanCodeChange({topology,changedFiles:['src/a.mjs']});
  assert.equal(noPin.state,'HOLD');
  assert.ok(noPin.holds.includes('expected_snapshot_revision_required'));
  const stale=adviseSabanCodeChange({topology,changedFiles:['src/a.mjs'],
    expectedSourceRevision:'other'});
  assert.equal(stale.state,'HOLD');
  assert.ok(stale.holds.includes('snapshot_revision_mismatch'));
  assert.equal(stale.code_change_authorized,false);
});
test('Saban may read advice but may not execute, deploy or claim tests passed',()=>{
  const advice=adviseSabanCodeChange({topology,changedFiles:['src/a.mjs'],
    expectedSourceRevision:'known-snapshot'});
  assert.equal(advice.state,'REVIEW_ONLY');
  assert.equal(advice.code_change_authorized,false);
  assert.equal(advice.deployment_authorized,false);
  assert.equal(advice.tests_executed,false);
  assert.equal(advice.runtime_or_receipt_proof,false);
  assert.equal(advice.requires_separate_review,true);
});
test('Saban holds when changed file is not indexed',()=>{
  const advice=adviseSabanCodeChange({topology,changedFiles:['src/missing.mjs'],
    expectedSourceRevision:'known-snapshot'});
  assert.equal(advice.state,'HOLD');
  assert.ok(advice.holds.includes('HOLD_CHANGED_PATH_NOT_INDEXED'));
});
