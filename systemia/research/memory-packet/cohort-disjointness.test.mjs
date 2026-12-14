import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectCohorts} from './cohort-disjointness.mjs';
const make=(prefix)=>Array.from({length:100},(_,i)=>({id:prefix+'-'+i,payload:'shared payload '+i}));
test('reports ID disjointness and content reuse separately',()=>{
  const r=inspectCohorts(make('a'),make('b'));
  assert.equal(r.overlapping_ids,0);assert.equal(r.exact_payload_hash_overlap,100);
  assert.equal(r.distinct_chunk_hash_overlap,100);
  assert.equal(r.cohort_b_fingerprint.chunk_references,100);
});
test('rejects cross-cohort and within-cohort duplicate IDs',()=>{
  const a=make('a'),b=make('b');b[0].id=a[0].id;
  assert.throws(()=>inspectCohorts(a,b),/cohort_id_overlap/);
  b[0].id=b[1].id;assert.throws(()=>inspectCohorts(a,b));
});
test('rejects incomplete cohorts and unexpected fields',()=>{
  const a=make('a'),b=make('b');
  assert.throws(()=>inspectCohorts(a,b.slice(1)));
  b[0].extra=true;assert.throws(()=>inspectCohorts(a,b));
});
