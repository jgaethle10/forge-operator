import test from "node:test";
import assert from "node:assert/strict";
import {observeAcademyReadiness} from "../systemia/evercraft-home/academy-readiness.mjs";
const health={ok:true,service:"evercraft-home",runtime:"Evercraft Compute",authority:"evercraft",auth_mode:"passport",base44_required:false,external_ai_required:false,source_release_ref:"a".repeat(40)};
const htmlHeaders={"content-type":"text/html; charset=utf-8","cache-control":"no-store","content-security-policy":"default-src 'none'; frame-ancestors 'none'; form-action 'none'"};
const json=(b,status=200)=>Response.json(b,{status});
test("public configured route is observed without claiming participant readiness",async()=>{
 const calls=[];
 const r=await observeAcademyReadiness({mode:"public",fetchImpl:async(url,opt)=>{
  calls.push(url);assert.equal(opt.method,"GET");assert.equal(opt.redirect,"error");assert.equal(opt.headers,undefined);
  if(url.endsWith("/health"))return json(health);
  if(url.endsWith("/workspace"))return new Response('Explore your research question <div id="research-panel"></div><div id="login-panel"></div>',{headers:htmlHeaders});
  return json({ok:false,state:"participant_session_required"},401);
 }});
 assert.equal(calls.length,3);assert.ok(calls.every(x=>x.startsWith("https://fabric.systemiacommandcenters.com/home/")));
 assert.equal(r.home.state,"configured_anonymous_denied");assert.equal(r.home.anonymous_access_denied,true);
 assert.equal(r.production_ready,false);assert.equal(r.home.live_inference_verified,false);assert.equal(r.resident,null);
 assert.match(r.receipt_hash,/^sha256:[a-f0-9]{64}$/);
});
test("disabled workspace, legacy Raven and hosted gateway remain held",async()=>{
 const r=await observeAcademyReadiness({fetchImpl:async(url)=>{
  if(url.includes(":4321"))return json({ok:true,service:"raven-nexus-private",loopback_only:true,local_only_constraint_supported:true});
  if(url.includes(":4322"))return json({ok:true,service:"raven-inference-gateway",loopback_only:true,local_only_constraint_supported:true,provider:"openai",model:"secret-looking-model"});
  if(url.endsWith("/health"))return json(health);
  if(url.endsWith("/workspace"))return new Response("Research pilot not available",{status:503,headers:htmlHeaders});
  return json({ok:false,state:"research_pilot_not_enabled"},503);
 }});
 assert.equal(r.home.state,"workspace_disabled");assert.equal(r.resident.raven_healthy,true);assert.equal(r.resident.research_profile_supported,false);assert.equal(r.resident.ollama_gateway_healthy,false);
 assert.equal(r.resident.model_name,null);assert.ok(r.blockers.includes("owned_raven_research_profile_unverified"));assert.equal(r.production_ready,false);
});
test("old HTML fallback, unavailable service and oversized body do not count as proof",async()=>{
 const r=await observeAcademyReadiness({mode:"public",fetchImpl:async(url)=>{
  if(url.endsWith("/health"))return json(health);
  if(url.endsWith("/workspace"))return new Response("Home fallback",{headers:htmlHeaders});
  return new Response("x".repeat(300000));
 }});
 assert.equal(r.home.state,"route_unverified");
 const offline=await observeAcademyReadiness({mode:"local",fetchImpl:async()=>{throw Error("private error text")}});
 assert.equal(offline.home.state,"home_unverified");assert.equal(offline.resident.ollama_gateway_healthy,false);
 assert.ok(!JSON.stringify(offline).includes("private error text"));
});
