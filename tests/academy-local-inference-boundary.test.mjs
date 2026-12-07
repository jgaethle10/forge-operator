import test from "node:test";
import assert from "node:assert/strict";
import {createInferenceEngine} from "../systemia/raven/inference-gateway.mjs";
import {createHttpInferenceAdapter,createRavenTeamReviewExecutor} from "../systemia/raven/team-review-runtime.mjs";
import {createRavenReadOnlyTeamAdapter} from "../systemia/evercraft-home/raven-execution-adapter.mjs";
const token="fixture-token";
const reply=x=>({ok:true,json:async()=>x});
const req={request_id:"fixture",role:"research",input:"Synthetic",local_only:true};
test("local only blocks hosted model before credential or network use",async()=>{
 let calls=0;const e=createInferenceEngine({provider:"openai",model:"fixture",fetchImpl:async()=>{calls++;throw Error("unexpected")}});
 await assert.rejects(e.infer(req),/inference_local_provider_required/);assert.equal(calls,0);
});
test("remote inference origin is never sent the participant prompt",async()=>{
 let calls=0;const a=createHttpInferenceAdapter({origin:"https://example.org",token,fetchImpl:async()=>{calls++;throw Error("unexpected")}});
 await assert.rejects(a.infer({request_id:"fixture",role:"research",prompt:"Synthetic",local_only:true}),/local_inference_origin_required/);
 assert.equal(calls,0);
});
test("legacy gateway cannot receive local-only prompt; upgraded gateway receives constraint",async()=>{
 let calls=[];let upgraded=false;
 const a=createHttpInferenceAdapter({origin:"http://127.0.0.1:4322",token,fetchImpl:async(url,opt)=>{
  calls.push({url,opt});assert.equal(opt.redirect,"error");
  if(url.endsWith("/health"))return reply({ok:true,service:"raven-inference-gateway",provider:"ollama",loopback_only:true,local_only_constraint_supported:upgraded});
  assert.equal(JSON.parse(opt.body).constraints.local_only,true);
  return reply({status:"completed",text:"Synthetic",provider:"ollama",model:"fixture"});
 }});
 const request={request_id:"fixture",role:"research",prompt:"Synthetic",local_only:true};
 await assert.rejects(a.infer(request),/local_inference_gate_unverified/);assert.equal(calls.length,1);
 upgraded=true;await a.infer(request);assert.equal(calls.length,3);
});
test("legacy bridge receives health request only",async()=>{
 let calls=0;
 const a=createRavenReadOnlyTeamAdapter({bridgeUrl:"http://127.0.0.1:4321",bridgeToken:token,localOnly:true,fetchImpl:async(url,opt)=>{calls++;assert.match(url,/\/health$/);assert.equal(opt.redirect,"error");return reply({ok:true,service:"raven-nexus-private",loopback_only:true})}});
 const result=await a.execute({work:{work_type:"research",work_key:"fixture",title:"Synthetic"},goal:{objective:"Synthetic"},context:{}});
 assert.equal(result.result,"blocked");assert.match(result.blocker,/local_raven_constraint_unverified/);assert.equal(calls,1);
 assert.throws(()=>createRavenReadOnlyTeamAdapter({bridgeUrl:"https://example.org",localOnly:true}),/local_raven_bridge_required/);
});

test("research profile uses six evidence-oriented roles, informed challenge and complete local reviews",async()=>{
 const calls=[];let failRole=null,wrongProvider=null,blankRole=null;
 const execute=createRavenTeamReviewExecutor({inferenceAdapter:{local_only_constraint_supported:true,async infer(x){
  calls.push(x);
  if(failRole===x.role)throw Error("fixture fail");
  return {text:blankRole===x.role?"   ":"Synthetic note from "+x.role,provider:wrongProvider===x.role?"unexpected":"ollama"};
 }}});
 const req={schema:"evercraft.nexus.team-review.request.v1",request_id:"fixture",mission_key:"fixture",work_key:"fixture",work_type:"research",objective:"Synthetic question",requested_team:"commissioned",review_profile:"academy_research_v1",constraints:Object.fromEntries(["internal_analysis_only","read_only","no_external_messages","no_publication","no_deployment","no_purchase","no_payment","no_account_changes","no_credential_return","local_only"].map(k=>[k,true]))};
 const good=await execute(req);
 assert.equal(good.status,"completed");assert.equal(good.raven_receipt.review_profile,"academy_research_v1");
 assert.equal(good.raven_receipt.review_method,"cross_role_challenger_v1");
 assert.equal(good.raven_receipt.scientific_validation,"not_performed");
 assert.deepEqual(calls.map(x=>x.role),["question","hypotheses","methods","evidence","uncertainty","challenger","synthesis"]);
 assert.ok(calls.every(x=>x.local_only===true));assert.match(calls[6].prompt,/No external evidence search/);
 assert.match(calls[5].prompt,/UNTRUSTED PRIOR ROLE NOTES/);
 for(const role of ["question","hypotheses","methods","evidence","uncertainty"])assert.ok(calls[5].prompt.includes("Synthetic note from "+role));
 assert.match(calls[6].prompt,/Synthetic note from challenger/);
 assert.match(calls[6].prompt,/preserve unresolved conflicts/);
 failRole="methods";calls.length=0;assert.equal((await execute(req)).status,"blocked");assert.equal(calls.length,5);
 failRole="challenger";calls.length=0;assert.equal((await execute(req)).status,"blocked");assert.equal(calls.length,6);
 failRole=null;wrongProvider="evidence";calls.length=0;assert.equal((await execute(req)).status,"blocked");assert.equal(calls.length,5);
 wrongProvider=null;blankRole="hypotheses";calls.length=0;assert.equal((await execute(req)).status,"blocked");assert.equal(calls.length,5);
 blankRole="synthesis";calls.length=0;await assert.rejects(execute(req),/research_synthesis_provider_invalid/);assert.equal(calls.length,7);
 blankRole=null;await assert.rejects(execute({...req,constraints:{...req.constraints,local_only:false}}),/profile_invalid/);
 await assert.rejects(execute({...req,review_profile:"arbitrary"}),/profile_invalid/);
});

test("non-Academy review preserves existing role and synthesis behavior",async()=>{
 const calls=[];
 const execute=createRavenTeamReviewExecutor({inferenceAdapter:{async infer(x){calls.push(x);return {text:"Synthetic commercial review",provider:"fixture"}}}});
 const req={schema:"evercraft.nexus.team-review.request.v1",request_id:"fixture",mission_key:"fixture",work_key:"fixture",work_type:"analyze",objective:"Synthetic commercial question",requested_team:"commissioned",constraints:Object.fromEntries(["internal_analysis_only","read_only","no_external_messages","no_publication","no_deployment","no_purchase","no_payment","no_account_changes","no_credential_return"].map(k=>[k,true]))};
 const result=await execute(req);
 assert.equal(result.status,"completed");
 assert.deepEqual(calls.map(x=>x.role),["commercial","operations","finance","risk","customer","challenger","synthesis"]);
 assert.equal(result.raven_receipt.review_method,undefined);
 assert.doesNotMatch(calls[5].prompt,/UNTRUSTED PRIOR ROLE NOTES/);
});
