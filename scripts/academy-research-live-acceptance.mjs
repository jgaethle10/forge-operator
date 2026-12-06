#!/usr/bin/env node
// Owner-host synthetic acceptance only. No participant data, grants, deployment or public listener.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import {planRavenCommand} from "../systemia/evercraft-home/raven-command-adapter.mjs";
import {executeSystemiaRavenPlan,createRavenReadOnlyTeamAdapter} from "../systemia/evercraft-home/raven-execution-adapter.mjs";
import {TEAM_REVIEW_ROLES} from "../systemia/raven/team-review-runtime.mjs";
const gateway="http://127.0.0.1:4322",bridge="http://127.0.0.1:4321",model="qwen2.5:1.5b";
const state=path.join(os.homedir(),".local/state/evercraft/organism");
const hash=v=>"sha256:"+crypto.createHash("sha256").update(v).digest("hex");
const validHash=v=>typeof v==="string"&&/^sha256:[a-f0-9]{64}$/.test(v);
const health=async url=>{const r=await fetch(url+"/health",{redirect:"error",signal:AbortSignal.timeout(3000)});assert(r.ok);return r.json()};
async function checkHealth(){
 const [g,b]=await Promise.all([health(gateway),health(bridge)]);
 assert(g.ok===true&&g.service==="raven-inference-gateway"&&g.provider==="ollama"&&g.model===model&&g.loopback_only===true&&g.external_side_effects_authorized===false);
 assert(b.ok===true&&b.service==="raven-nexus-private"&&b.loopback_only===true&&b.ai_inference_enabled===true&&b.internal_readonly_team_review_enabled===true);
}
function readToken(){
 const file=path.join(state,"compute/services/systemia-core/.private-bindings/raven/control-token");
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{const s=fs.fstatSync(fd);assert(s.isFile()&&s.uid===process.getuid()&&(s.mode&0o077)===0&&s.size>=32&&s.size<=4096);
 const t=fs.readFileSync(fd,"utf8").trim();assert(/^[A-Za-z0-9_-]{32,256}$/.test(t));return t}finally{fs.closeSync(fd)}
}
function verifyBody(body,request){
 assert(body?.status==="completed"&&body.provider==="ollama"&&validHash(body.provider_receipt));
 const receipt=body.raven_receipt;assert(receipt?.schema==="evercraft.raven.team-review-receipt.v1"&&receipt.external_side_effects_authorized===false&&receipt.base44_used===false);
 const {receipt_hash,...core}=receipt;assert.equal(receipt_hash,hash(JSON.stringify(core)));
 assert.equal(core.request_id,request.request_id);assert.equal(core.mission_key,request.mission_key);assert.equal(core.work_key,request.work_key);
 assert(typeof body.summary==="string"&&body.summary.trim());assert.equal(core.synthesis_sha256,hash(body.summary));
 const expected=TEAM_REVIEW_ROLES.map(r=>r.reviewer_id);
 assert.equal(body.results.length,expected.length);assert.deepEqual(body.results.map(r=>r.reviewer_id),expected);
 for(const r of body.results){assert(r.status==="completed"&&r.provider==="ollama"&&r.model===model&&validHash(r.provider_receipt));assert.equal(r.response_sha256,hash(r.text))}
 assert.deepEqual(core.completed_reviewers,expected);assert.deepEqual(core.failed_reviewers,[]);assert.deepEqual(core.reviewer_hashes,body.results.map(r=>r.response_sha256));
 return {receipt_hash,reviewers:expected.length,synthesis_sha256:core.synthesis_sha256};
}
let stage="preflight",calls=0,verified=null;
try{
 assert.equal(createRavenReadOnlyTeamAdapter().authority,"read-only");
 await checkHealth();const token=readToken();
 const message="Synthetic seed germination exercise "+crypto.randomUUID()+": in at most 80 words identify a variable, control, measurement and limitation. Do not invent data or citations.";
 const plan=planRavenCommand({message,lane:"research"},process.cwd());
 const parent=path.join(state,"acceptance");fs.mkdirSync(parent,{recursive:true,mode:0o700});
 const receiptDir=fs.mkdtempSync(path.join(parent,"academy-live-"));
 stage="dispatch";
 const result=await executeSystemiaRavenPlan({systemiaPlan:plan.plan,workKey:"raven-command",bridgeUrl:bridge,bridgeToken:token,receiptDir,fetchImpl:async(url,options)=>{
  assert.equal(String(url),bridge+"/v1/team-review");assert.equal(++calls,1);
  await checkHealth();const request=JSON.parse(options.body);
  assert.equal(request.work_type,"research");assert.equal(request.constraints.internal_analysis_only,true);
  const response=await fetch(url,{...options,redirect:"error"});
  if(response.ok){verified=verifyBody(await response.clone().json(),request)}
  return response;
 }});
 stage="receipt";
 assert(result.ok&&result.executed&&result.reason==="complete"&&verified&&calls===1);
 assert.equal(result.output?.provider,"ollama");assert.equal(result.output?.raven_receipt?.receipt_hash,verified.receipt_hash);
 const stored=result.output?.receipt_path;
 assert(typeof stored==="string"&&path.resolve(stored).startsWith(path.resolve(receiptDir)+path.sep)&&fs.statSync(stored).isFile());
 console.log(JSON.stringify({state:"passed",dispatch_calls:calls,reviewers:verified.reviewers,provider:"ollama",model,receipt_hash:verified.receipt_hash,receipt_persisted:true,participant_access_verified:false,evidence_search_performed:false,public_deployment:false},null,2));
}catch(e){console.log(JSON.stringify({state:"blocked",stage,dispatch_calls:calls,error_type:e?.name||"Error",participant_access_verified:false,public_deployment:false},null,2));process.exitCode=2}
