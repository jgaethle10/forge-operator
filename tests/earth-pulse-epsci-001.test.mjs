import test from 'node:test';
import assert from 'node:assert/strict';
import {axialError,syntheticGeometry,benchmark} from '../systemia/earth-pulse/epsci-001-geometry.mjs';
test('axial error wraps at 180 degrees',()=>{assert.equal(axialError(179,1),2);assert.equal(axialError(0,90),90);assert.equal(axialError(90,90),0)});
test('clean broad stripe recovers horizontal and vertical axes for both surveys',()=>{
 for(const flight of ['NS','EW'])for(const angle of [0,90]){
  const r=syntheticGeometry({flight,angle,width:800,noise:0});
  assert.ok(r.axial_error_deg<1);assert.ok(r.coherence>.99);
 }
});
test('empty field has no orientation and no score',()=>{
 const r=syntheticGeometry({amplitude:0,noise:0,lineOffset:0});
 assert.equal(r.estimated_axis_deg,null);assert.equal(r.coherence,0);assert.equal(r.axial_error_deg,null);
});
test('correlated line artifacts and crossings have no single ground truth',()=>{
 for(const config of [{amplitude:0},{crossing:true}]){
  const r=syntheticGeometry({...config,rho:.85,lineOffset:5});
  assert.equal(r.target_axis_deg,null);assert.equal(r.axial_error_deg,null);
  assert.ok(r.coherence>=0&&r.coherence<=1);
 }
});
test('deletion removes one interior line; deterministic seeded run',()=>{
 const args={seed:44,drop:true,rho:.85,lineOffset:5};
 const r=syntheticGeometry(args);assert.deepEqual(r,syntheticGeometry(args));
 assert.equal(r.lines,20);assert.ok(r.dropped_line>=1&&r.dropped_line<=19);
});
test('invalid inputs fail closed',()=>{
 for(const args of [{flight:'bad'},{rho:1},{width:0},{seed:NaN},{angle:180},{noise:-1}])
  assert.throws(()=>syntheticGeometry(args),/invalid_synthetic_parameters/);
 assert.throws(()=>benchmark('real'),/invalid_split/);
});
test('fixed holdout disjoint from development; no real-world or resident proof',()=>{
 const a=benchmark('development'),b=benchmark('holdout');
 assert.equal(a.evaluations,720);assert.equal(b.evaluations,720);assert.ok(a.seed_end<b.seed_start);
 assert.equal(b.cases.length,30);
 for(const r of b.cases){assert.equal(r.n,24);assert.ok(r.high_coherence_count<=r.n);
  if(['noise_null','crossing'].includes(r.mode)){assert.equal(r.scorable,0);assert.equal(r.p90_error_deg,null);}
  else {assert.ok(r.scorable>0);assert.ok(r.p90_error_deg>=0&&r.p90_error_deg<=90);}
 }
 for(const k of ['real_measurements_ingested','geographic_holdout_verified','mission_admission_verified','resident_execution_verified','scientific_accuracy_verified','alert_authorized'])assert.equal(b[k],false);
});
