import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {createRavenTeamReviewExecutor} from "./team-review-runtime.mjs";
const roles=["question","hypotheses","methods","evidence","uncertainty","challenger"];
const constraints=Object.fromEntries(["internal_analysis_only","read_only","no_external_messages","no_publication","no_deployment","no_purchase","no_payment","no_account_changes","no_credential_return","local_only"].map(k=>[k,true]));
const req={schema:"evercraft.nexus.team-review.request.v1",request_id:"fixture",mission_key:"fixture",work_key:"fixture",work_type:"research",requested_team:"commissioned",review_profile:"academy_research_v1",objective:"Synthetic experimental design",constraints};
const hash=s=>"sha256:"+crypto.createHash("sha256").update(s).digest("hex");
function fixture({fail,wrong,blank}={}){
 const calls=[];
 const execute=createRavenTeamReviewExecutor({inferenceAdapter:{local_only_constraint_supported:true,async infer(x){
  calls.push(x);
  if(x.role===fail)throw Error("fixture failure");
  return {text:x.role===blank?" ":"Fixture note "+x.role,provider:x.role===wrong?"unexpected":"ollama"};
 }}});
 return {calls,execute};
}
test("informed challenger receives five complete reviews before synthesis and receipt verifies",async()=>{
 const {calls,execute}=fixture();
 const r=await execute(req);
 assert.equal(r.status,"completed");
 assert.deepEqual(calls.map(x=>x.role),[...roles,"synthesis"]);
 for(const role of roles.slice(0,5))assert.ok(calls[5].prompt.includes("Fixture note "+role));
 assert.ok(calls[6].prompt.includes("Fixture note challenger"));
 assert.ok(calls.every(x=>x.local_only===true));
 const {receipt_hash,...core}=r.raven_receipt;
 assert.equal(hash(JSON.stringify(core)),receipt_hash);
 assert.equal(core.review_method,"cross_role_challenger_v1");
 assert.equal(core.scientific_validation,"not_performed");
 assert.deepEqual(core.reviewer_hashes,r.results.map(x=>hash(x.text)));
 assert.equal(core.synthesis_sha256,hash(r.summary));
});
for(const config of [{fail:"methods"},{wrong:"evidence"},{blank:"question"},{fail:"challenger"}]){
 test("fail closed "+JSON.stringify(config),async()=>{
  const {calls,execute}=fixture(config);
  assert.equal((await execute(req)).status,"blocked");
  assert.equal(calls.length,config.fail==="challenger"?6:5);
  assert.ok(!calls.some(x=>x.role==="synthesis"));
 });
}
test("commercial lane retains existing reviewer flow",async()=>{
 const {calls,execute}=fixture();
 const {review_profile,...rest}=req;
 const result=await execute({...rest,work_type:"analyze"});
 assert.equal(result.status,"completed");
 assert.deepEqual(calls.map(x=>x.role),["commercial","operations","finance","risk","customer","challenger","synthesis"]);
 assert.equal(result.raven_receipt.review_method,undefined);
});
