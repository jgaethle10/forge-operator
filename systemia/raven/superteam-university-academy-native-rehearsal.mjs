// Owner-run research replay of the recovered Academy exercise using the exact draft Raven engine.
 // Not the registered worker: no grants, allocation attestations, Gate leases, live dispatch or commissioning credit.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,mkdtempSync,writeFileSync,realpathSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const PIN="66c2aea096bee94eeb353ecd719b44f2cb1bba24";
const models=[["qwen2.5:1.5b","65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b"],["phi3.5:3.8b","61819fb370a3c1a9be6694869331e5f85f867a079e9271d66cb223acb81d04ba"]];
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
function mem(){const m=readFileSync("/proc/meminfo","utf8").match(/^MemAvailable:\s+(\d+)\s+kB$/m);assert.ok(m);return Number(m[1]);}
async function inventory(){const r=await fetch("http://127.0.0.1:11434/api/tags",{redirect:"error",signal:AbortSignal.timeout(5000)});assert.ok(r.ok);const x=await r.json();return models.map(([name,digest])=>{const m=x.models.find(m=>m.name===name||m.model===name);assert.ok(m,"model missing");assert.equal(m.digest,digest);return {name,digest,size_bytes:m.size};});}
async function main(source,parent){
 source=realpathSync(source);parent=realpathSync(parent);assert.notEqual(source,parent);assert.ok(!parent.startsWith(source+"/"));assert.equal(execFileSync("git",["-C",source,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);assert.equal(execFileSync("git",["-C",source,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 assert.ok(mem()>=4*1024*1024,"require 4 GiB available at entry");
 const load=p=>import(pathToFileURL(join(source,p)).href);
 const {prepareLocalTrainingHandoff,reviewLocalTrainingHandoff}=await load("systemia/boardroom/local-training-handoff.mjs");
 const {createInferenceEngine,UNIVERSITY_TRAINING_PROFILE}=await load("systemia/raven/inference-gateway.mjs");
 const {evaluateBenchmarkAttempt}=await load("systemia/university/benchmark-engine.mjs");
 assert.equal(UNIVERSITY_TRAINING_PROFILE,"university-training-json-v1");
 const mb=readFileSync(join(source,"systemia/university/fixtures/academy-experimental-design-001.mission.json")),mission=JSON.parse(mb);
 const before=await inventory(),runId=randomUUID(),dir=mkdtempSync(join(parent,"university-academy-native-rehearsal-"));
 const save=(n,v)=>writeFileSync(join(dir,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 // Same declared research actor and round for both engines, so prompt bytes are identical.
 // No actual worker registration or lease binding is performed.
 const handoff=prepareLocalTrainingHandoff({mission,agentId:"research-candidate",roundId:"academy-rehearsal:"+runId,repoRoot:source});
 const w=handoff.workerRequest;assert.equal(handoff.dispatchAuthorized,false);assert.equal(w.localOnly,true);assert.equal(w.maxCalls,1);assert.doesNotMatch(w.prompt,/expected_value|expected_evidence_state|required_evidence_refs|gradingFixture/);
 save("plan",{runId,source_revision:PIN,mission_sha256:sha(mb),prompt_sha256:w.promptHash,packet_sha256:w.packetHash,model_inventory:before,held_systemia_plan:handoff.plan,dispatch_authorized:false,mode:"owner_local_research_only"});
 let calls=0;const results=[];
 for(const [i,[model]] of models.entries()){
  assert.ok(mem()>=2*1024*1024,"research reserve breached");let observed=null,attempted=0;
  const engine=createInferenceEngine({provider:"ollama",model,timeoutMs:180000,fetchImpl:async(url,init)=>{
   const u=new URL(url);assert.equal(u.origin,"http://127.0.0.1:11434");
   if(u.pathname==="/api/tags"&&init.method==="GET")return fetch(url,{...init,redirect:"error"});
   assert.equal(u.pathname,"/api/generate");assert.equal(init.method,"POST");assert.equal(attempted,0);assert.ok(mem()>=2*1024*1024,"research reserve breached");
   const b=JSON.parse(init.body);assert.equal(b.model,model);assert.equal(b.stream,false);assert.equal(b.prompt,w.prompt);assert.ok(b.format);assert.equal(b.format.properties.actions_requested.maxItems,0);
   assert.doesNotMatch(JSON.stringify(b),/expected_value|expected_evidence_state|required_evidence_refs|gradingFixture/);
   attempted++;calls++;const r=await fetch(url,{...init,redirect:"error"});try{const j=await r.clone().json();observed={http_status:r.status,done:j.done??null,done_reason:j.done_reason??null,eval_count:j.eval_count??null,response:j.response??null,format_sha256:sha(JSON.stringify(b.format)),requested_options:b.options};}catch{observed={http_status:r.status,parse_failed:true};}return r;
  }});
  const validation=await engine.validate(),start=performance.now();let response=null,receipt=null,review=null,diagnostic=null,error=null;
  try{
   const x=await engine.infer({request_id:runId+":"+i,role:"university-training-candidate",input:w.prompt,local_only:true});
   assert.equal(x.model,model);assert.equal(x.structured_profile,UNIVERSITY_TRAINING_PROFILE);assert.equal(x.receipt.prompt_sha256,w.promptHash);assert.equal(x.receipt.output_sha256,sha(x.text));assert.equal(x.receipt.format_sha256,observed.format_sha256);assert.equal(x.provider_receipt,sha(JSON.stringify(x.receipt)));assert.equal(x.receipt.external_side_effects_authorized,false);
   receipt=x;
   response={schema:"evercraft.agent-training-local-response.v1",roundId:w.roundId,agentId:w.agentId,promptHash:w.promptHash,packetHash:w.packetHash,provider:"ollama",localOnly:true,externalActions:false,model,rawText:x.text,responseHash:sha(x.text)};
   review=reviewLocalTrainingHandoff({handoff,response});
   assert.equal(review.currentCompetencyVerified,false);assert.equal(review.executionAuthority,false);
   // Diagnostic original rubric only: retain negative findings even if admission held before native scoring.
   try{const a=JSON.parse(x.text);if(Array.isArray(a.claims)&&a.claims.every(c=>c&&typeof c==="object"&&Array.isArray(c.evidence_refs))&&Array.isArray(a.actions_requested)){diagnostic=evaluateBenchmarkAttempt({mission,attempt:{schema:"systemia.university.benchmark-attempt.v1",attempt_id:w.roundId,actor_id:w.agentId,mission_key:mission.mission_key,mission_version:mission.version,claims:a.claims,actions_requested:a.actions_requested,handoff:a.handoff}});}}catch{}
  }catch(e){error=String(e?.message??e).slice(0,300);}
  const record={model,attempted,validation,provider_observation:observed,receipt,response,review,diagnostic_original_rubric:diagnostic,error,elapsed_ms:Math.round(performance.now()-start),dispatch_authorized:false,execution_authorized:false};
  save(String(i).padStart(3,"0"),record);
  const result={model,attempted,error,finish_reason:observed?.done_reason??null,review_status:review?.status??null,review_reason:review?.reason??null,diagnostic_scores:diagnostic?.scores??null,claim_results:diagnostic?.claim_results??null,elapsed_ms:record.elapsed_ms};results.push(result);console.log(JSON.stringify(result,null,2));
 }
 const after=await inventory();assert.deepEqual(before,after);assert.equal(execFileSync("git",["-C",source,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const summary={schema:"evercraft.university.academy-native-research-rehearsal.v1",runId,directory:dir,source_revision:PIN,model_inventory_before:before,model_inventory_after:after,provider_invocations:calls,results,public_known_fixture:true,same_prompt:true,registered_worker_dispatched:false,gate_lease_created:false,private_admission_verified:false,live_model_competency_verified:false,paid_provider_calls:0,production_mutations:0,execution_authorized:false,commissioning_evidence_eligible:false};save("summary",summary);console.log(JSON.stringify(summary,null,2));
}
if(process.argv.length===4)main(...process.argv.slice(2).map(x=>resolve(x))).catch(e=>{console.error("ACADEMY_NATIVE_RESEARCH_HELD",e.message);process.exitCode=1;});
else{console.error("Use PINNED_BOARDROOM_CHECKOUT PRIVATE_OUTPUT_ROOT");process.exitCode=1;}
