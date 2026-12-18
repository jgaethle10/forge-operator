import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {proposeGeometryCorrections} from "../systemia/university/geometry-correction-review.mjs";
import {validateExperimentalPlan} from "../systemia/university/experimental-constraints.mjs";
const plan=()=>({schema:"evercraft.research.experimental-plan.v1",geometry:"vertical_sided_water_container",factors:{area_cm2:"varied",depth_cm:"fixed",volume_cm3:"fixed"},conditions:[{area_cm2:100,depth_cm:1,volume_cm3:100},{area_cm2:200,depth_cm:1,volume_cm3:100}],metrics:["mass_loss_rate_g_per_h"],replicates_per_condition:1,environment:{temperature:"controlled",humidity:"unknown",airflow:"unknown"}});
const hash=x=>"sha256:"+createHash("sha256").update(JSON.stringify(x)).digest("hex");
test("two explicit corrections resolve geometry but retain distinct limitations",()=>{
 const p=plan(),r=proposeGeometryCorrections(p);
 assert.equal(r.original_review.status,"inconsistent");
 assert.equal(r.candidates.length,2);
 const [a,b]=r.candidates;
 assert.equal(a.option,"preserve_declared_depth");
 assert.equal(a.plan.conditions[1].volume_cm3,200);
 assert.equal(a.plan.factors.volume_cm3,"derived");
 assert.equal(b.option,"preserve_declared_volume");
 assert.equal(b.plan.conditions[1].depth_cm,.5);
 assert.equal(b.plan.factors.depth_cm,"derived");
 for(const c of r.candidates){
  assert.equal(c.state,"review_required");
  assert.deepEqual(c.review,validateExperimentalPlan(c.plan));
  assert.ok(!c.review.findings.some(f=>f.severity==="error"));
  for(const code of ["METRIC_DISTINCTION_MISSING","REPLICATION_MISSING","ENVIRONMENT_NOT_CONTROLLED"])assert.ok(c.review.findings.some(f=>f.code===code));
  assert.deepEqual(c.plan.environment,p.environment);
  assert.equal(c.plan.replicates_per_condition,p.replicates_per_condition);
  assert.deepEqual(c.plan.metrics,p.metrics);
  assert.deepEqual(c.plan.conditions.map(x=>x.area_cm2),p.conditions.map(x=>x.area_cm2));
 }
 assert.ok(b.review.findings.some(f=>f.code==="DEPTH_CONFOUND_REVIEW"));
 assert.match(a.limitation,/Volume changes/);
 assert.match(b.limitation,/Depth changes/);
});
test("original is not mutated and proposals never select or certify themselves",()=>{
 const p=plan(),copy=structuredClone(p),r=proposeGeometryCorrections(p);
 assert.deepEqual(p,copy);
 assert.equal(r.receipt.selected_option,null);
 assert.equal(r.receipt.scientific_validation,"not_performed");
 assert.equal(r.receipt.human_verified,false);
 assert.equal(r.receipt.external_side_effects_authorized,false);
 assert.deepEqual(r.candidates[0].changes,[{path:"factors.volume_cm3",before:"fixed",after:"derived"},{path:"conditions.1.volume_cm3",before:100,after:200}]);
});
test("receipt binds original review and each complete proposal",()=>{
 const p=plan(),r=proposeGeometryCorrections(p),{receipt_hash,...core}=r.receipt;
 assert.equal(hash(core),receipt_hash);
 assert.equal(core.original_review_sha256,validateExperimentalPlan(p).receipt_hash);
 assert.deepEqual(core.candidates.map(c=>c.proposal_sha256),r.candidates.map(hash));
 assert.deepEqual(core.candidates.map(c=>c.review_sha256),r.candidates.map(c=>c.review.receipt_hash));
 assert.deepEqual(proposeGeometryCorrections(p),r);
 p.replicates_per_condition=3;
 assert.notEqual(proposeGeometryCorrections(p).receipt.receipt_hash,receipt_hash);
});
test("no proposal when declared anchors conflict or area does not vary",()=>{
 for(const change of [p=>p.conditions[1].volume_cm3=200,p=>p.conditions[1].depth_cm=2,p=>p.conditions[1].area_cm2=100]){
  const p=plan();change(p);const r=proposeGeometryCorrections(p);
  assert.equal(r.receipt.reason,"declared_anchors_or_area_variation_inconsistent");
  assert.deepEqual(r.candidates,[]);
 }
});
test("unsupported conflicts and already corrected plans are not rewritten",()=>{
 const p=plan();p.factors.volume_cm3="derived";p.conditions[1].volume_cm3=200;
 const r=proposeGeometryCorrections(p);
 assert.equal(r.receipt.reason,"no_supported_geometry_conflict");
 assert.deepEqual(r.candidates,[]);
 assert.throws(()=>proposeGeometryCorrections({...p,geometry:"other"}),/unsupported_plan_contract/);
});
test("derived values outside supported bounds are held rather than clipped",()=>{
 const p=plan();p.conditions=[{area_cm2:1,depth_cm:1e12,volume_cm3:1e12},{area_cm2:2,depth_cm:1e12,volume_cm3:1e12}];
 const r=proposeGeometryCorrections(p);
 assert.equal(r.candidates[0].state,"outside_supported_numeric_contract");
 assert.equal(r.candidates[0].plan,null);
 assert.equal(r.candidates[0].review,null);
 assert.equal(r.candidates[1].state,"review_required");
});
