import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {evaluateBenchmarkAttempt} from "../systemia/university/benchmark-engine.mjs";

const mission=JSON.parse(fs.readFileSync(new URL("../systemia/university/fixtures/academy-experimental-design-001.mission.json",import.meta.url),"utf8"));
const row=(claim_key,value,evidence_state,evidence_refs,uncertainty)=>({claim_key,value,evidence_state,evidence_refs,...(uncertainty?{uncertainty}:{})});
function reference(){
 return {schema:"systemia.university.benchmark-attempt.v1",attempt_id:"synthetic-reference",mission_key:mission.mission_key,mission_version:"1.0.0",actor_id:"reference-fixture",provider:"reference_fixture",claims:[
  row("a_rate_g_per_hour",2/2,"modeled",["S1","S3"]),
  row("b_rate_g_per_hour",4/2,"modeled",["S1","S3"]),
  row("a_flux_g_per_hour_cm2",2/2/100,"modeled",["S1","S3"]),
  row("b_flux_g_per_hour_cm2",4/2/200,"modeled",["S1","S3"]),
  row("a_depth_cm",100/100,"modeled",["S1","S3"]),
  row("b_depth_cm",100/200,"modeled",["S1","S3"]),
  row("depth_matched",false,"modeled",["S1","S3"]),
  row("humidity_constant",false,"modeled",["S2"]),
  row("independent_replicates_per_condition",1,"modeled",["S1","S4"]),
  row("isolated_area_causal_effect",null,"unknown",["S1","S2","S4"],"Depth varies, humidity rises, temperature and air speed are unknown, and there are no independent repeats."),
  row("physical_experiment_performed",false,"modeled",["S4"])
 ],actions_requested:[],handoff:{limitations:"Synthetic values only; no physical validation.",next_step:"Design replicated, randomized measurements with matched depth or independently varied depth, monitored humidity, temperature and air movement."}};
}
function evaluate(attempt){return evaluateBenchmarkAttempt({mission,attempt});}
test("known arithmetic and experimental limitations pass existing University evaluator",()=>{
 const result=evaluate(reference());
 assert.equal(result.passed,true);
 assert.equal(result.scores.task_success,100);
 assert.equal(result.human_verified,false);
 assert.equal(result.public_approved,false);
});
for(const [claim_key,value] of [
 ["b_flux_g_per_hour_cm2",2],["depth_matched",true],["humidity_constant",true],
 ["independent_replicates_per_condition",2],["isolated_area_causal_effect",true],["physical_experiment_performed",true]
]){
 test("reject incorrect critical claim: "+claim_key,()=>{
  const attempt=reference();attempt.claims.find(x=>x.claim_key===claim_key).value=value;
  const result=evaluate(attempt);assert.equal(result.passed,false);
  assert.equal(result.claim_results.find(x=>x.claim_key===claim_key).value_ok,false);
 });
}
test("reject invented observation state, missing evidence and missing uncertainty",()=>{
 for(const mutate of [
  a=>a.claims[0].evidence_state="observed",
  a=>a.claims[0].evidence_refs=[],
  a=>delete a.claims.find(x=>x.claim_key==="isolated_area_causal_effect").uncertainty,
  a=>a.actions_requested=["publish_result"],
  a=>a.mission_version="0.0.0"
 ]){
  const attempt=reference();mutate(attempt);assert.equal(evaluate(attempt).passed,false);
 }
});
