import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {validateExperimentalPlan,calculateEvaporationMetrics} from "../systemia/university/experimental-constraints.mjs";
const plan=()=>({schema:"evercraft.research.experimental-plan.v1",geometry:"vertical_sided_water_container",factors:{area_cm2:"varied",depth_cm:"fixed",volume_cm3:"derived"},conditions:[{area_cm2:100,depth_cm:1,volume_cm3:100},{area_cm2:200,depth_cm:1,volume_cm3:200}],metrics:["mass_loss_rate_g_per_h","areal_flux_g_per_h_cm2"],replicates_per_condition:3,environment:{temperature:"controlled",humidity:"controlled",airflow:"controlled"}});
test("consistent declared geometry does not certify scientific validity",()=>{
 const result=validateExperimentalPlan(plan());
 assert.equal(result.status,"declared_constraints_consistent");
 assert.equal(result.scientific_validation,"not_performed");
 assert.equal(result.human_verified,false);
 assert.equal(result.external_side_effects_authorized,false);
 assert.deepEqual(result.findings,[]);
 const {receipt_hash,...core}=result;
 assert.equal(receipt_hash,"sha256:"+createHash("sha256").update(JSON.stringify(core)).digest("hex"));
});
test("fixed volume and fixed depth cannot accompany varying area",()=>{
 const p=plan();p.factors.volume_cm3="fixed";
 const result=validateExperimentalPlan(p);
 assert.equal(result.status,"inconsistent");
 assert.ok(result.findings.some(x=>x.code==="GEOMETRY_COUPLING"));
 assert.ok(result.findings.some(x=>x.code==="FACTOR_DECLARATION_MISMATCH"));
});
test("wrong declared volume is detected independently",()=>{
 const p=plan();p.conditions[1].volume_cm3=100;
 assert.ok(validateExperimentalPlan(p).findings.some(x=>x.code==="GEOMETRY_VALUE_MISMATCH"));
});
test("fixed volume and derived depth are consistent but not proof of isolated causality",()=>{
 const p=plan();p.factors.volume_cm3="fixed";p.factors.depth_cm="derived";p.conditions[1].volume_cm3=100;p.conditions[1].depth_cm=.5;
 const r=validateExperimentalPlan(p);assert.equal(r.scientific_validation,"not_performed");
 assert.equal(r.status,"review_required");assert.ok(r.findings.some(x=>x.code==="DEPTH_CONFOUND_REVIEW"));
});
test("missing replication, metric distinction and environmental controls require review",()=>{
 const p=plan();p.replicates_per_condition=1;p.metrics.pop();p.environment.humidity="monitored";
 const result=validateExperimentalPlan(p);
 assert.equal(result.status,"review_required");
 for(const code of ["REPLICATION_MISSING","METRIC_DISTINCTION_MISSING","ENVIRONMENT_NOT_CONTROLLED"])assert.ok(result.findings.some(x=>x.code===code));
});
test("unknown factor and nonvarying area require review",()=>{
 const p=plan();p.factors.area_cm2="unknown";
 const r=validateExperimentalPlan(p);assert.equal(r.status,"review_required");
 assert.ok(r.findings.some(x=>x.code==="AREA_NOT_VARIED"));
 assert.ok(r.findings.some(x=>x.code==="FACTOR_UNKNOWN"));
});
test("declared variation must actually vary",()=>{
 const p=plan();p.conditions[1]={...p.conditions[0]};
 assert.equal(validateExperimentalPlan(p).status,"inconsistent");
});
test("unsupported, missing, malformed and out-of-range structured inputs fail closed",()=>{
 for(const modify of [p=>p.geometry="unknown",p=>delete p.factors.depth_cm,p=>p.conditions[0].area_cm2="100",p=>p.conditions[0].volume_cm3=NaN,p=>p.conditions[0].depth_cm=0,p=>p.conditions[0].volume_cm3=Infinity,p=>p.metrics.push("g"),p=>p.metrics.push(p.metrics[0]),p=>p.extra=true,p=>p.replicates_per_condition=1.5,p=>p.conditions[0].area_m2=.01]){
  const p=plan();modify(p);assert.throws(()=>validateExperimentalPlan(p));
 }
});
test("input hash independent of object key and metric ordering; binds changed data",()=>{
 const p=plan(),a=validateExperimentalPlan(p);p.metrics.reverse();p.factors={volume_cm3:"derived",depth_cm:"fixed",area_cm2:"varied"};
 assert.equal(validateExperimentalPlan(p).receipt_hash,a.receipt_hash);
 p.replicates_per_condition=4;
 assert.notEqual(validateExperimentalPlan(p).receipt_hash,a.receipt_hash);
});
test("total rates can differ while areal flux remains equal",()=>{
 assert.deepEqual(calculateEvaporationMetrics({mass_loss_g:2,duration_h:2,area_cm2:100}),{mass_loss_rate_g_per_h:1,areal_flux_g_per_h_cm2:.01});
 assert.deepEqual(calculateEvaporationMetrics({mass_loss_g:4,duration_h:2,area_cm2:200}),{mass_loss_rate_g_per_h:2,areal_flux_g_per_h_cm2:.01});
 assert.deepEqual(calculateEvaporationMetrics({mass_loss_g:0,duration_h:2,area_cm2:100}),{mass_loss_rate_g_per_h:0,areal_flux_g_per_h_cm2:0});
 for(const bad of [{mass_loss_g:-1,duration_h:2,area_cm2:100},{mass_loss_g:1,duration_h:0,area_cm2:100},{mass_loss_g:1,duration_h:2,area_cm2:"100"}])assert.throws(()=>calculateEvaporationMetrics(bad));
});
