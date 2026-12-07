import test from "node:test";
import assert from "node:assert/strict";
import {createInferenceEngine} from "./inference-gateway.mjs";
import {createRavenTeamReviewExecutor,createHttpInferenceAdapter} from "./team-review-runtime.mjs";
test("owned research profile uses six local roles and synthesis, never hosted inference",async()=>{
 let calls=0;
 const hosted=createInferenceEngine({provider:"openai",model:"fixture",fetchImpl:async()=>{calls++;throw Error("unexpected")}});
 await assert.rejects(hosted.infer({request_id:"fixture",role:"research",input:"Synthetic",local_only:true}),/inference_local_provider_required/);
 assert.equal(calls,0);
 const roles=[];
 const executor=createRavenTeamReviewExecutor({inferenceAdapter:{local_only_constraint_supported:true,async infer(x){roles.push(x.role);assert.equal(x.local_only,true);return {provider:"ollama",text:"Synthetic evidence gap"}}}});
 const request={schema:"evercraft.nexus.team-review.request.v1",request_id:"fixture",mission_key:"fixture",work_key:"fixture",work_type:"research",objective:"Synthetic question",requested_team:"commissioned",review_profile:"academy_research_v1",constraints:Object.fromEntries(["internal_analysis_only","read_only","no_external_messages","no_publication","no_deployment","no_purchase","no_payment","no_account_changes","no_credential_return","local_only"].map(k=>[k,true]))};
 const result=await executor(request);assert.equal(result.status,"completed");assert.equal(result.raven_receipt.review_profile,"academy_research_v1");
 assert.deepEqual(roles,["question","hypotheses","methods","evidence","uncertainty","challenger","synthesis"]);
 await assert.rejects(executor({...request,constraints:{...request.constraints,local_only:false}}),/profile_invalid/);
 const remote=createHttpInferenceAdapter({origin:"https://example.org",token:"fixture",fetchImpl:async()=>{calls++;throw Error("unexpected")}});
 await assert.rejects(remote.infer({request_id:"fixture",role:"research",prompt:"Synthetic",local_only:true}),/local_inference_origin_required/);
 assert.equal(calls,0);
});
