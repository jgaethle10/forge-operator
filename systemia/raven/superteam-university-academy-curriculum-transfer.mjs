// Owner-run matched Academy curriculum transfer using the exact draft Raven engine.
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
const modules=["native_json_value_types","dimensional_calculation","exact_evidence_lineage","causal_inference_and_missingness"];
const kind=v=>v===null?"null":Array.isArray(v)?"array":typeof v;
function buildMission(base,lessons,arm){
 const m=structuredClone(base);
 m.mission_key="academy-experimental-design-transfer-002";
 m.version=arm==="control"?"1.0.0-control":"1.0.0-instruction";
 m.title="Academy Experimental Design Transfer 002: rate, flux, depth and causal limits";
 m.source_records=[
 {ref:"S1",text:"Synthetic tray A: exposed area 80 cm²; mass loss 8 g over 4 hours; initial liquid volume 120 cm³. Synthetic tray B: exposed area 160 cm²; mass loss 16 g over 4 hours; initial liquid volume 120 cm³. Both have vertical sides. Two independently prepared trays per condition; quantities are per tray.",evidence_state:"modeled"},
 {ref:"S2",text:"Relative humidity was held constant. Air speed and water temperature were not recorded.",evidence_state:"modeled"},
 {ref:"S3",text:"For vertical-sided trays, depth in cm = volume in cm³ / exposed area in cm². Mass loss rate = mass loss / duration. Areal flux = mass loss rate / exposed area.",evidence_state:"given_definition"},
 {ref:"S4",text:"Two independent replicates per condition are represented. No measurement uncertainty estimates are supplied. No physical experiment was performed.",evidence_state:"modeled"}];
 const expected=[2,4,.025,.025,1.5,.75,false,true,2,null,false];
 assert.equal(m.claims.length,expected.length);
 m.claims=m.claims.map((c,i)=>({...c,expected_value:expected[i]}));
 m.instructions=m.instructions.map(x=>x.replace("confounded single-replicate design","confounded design"));
 if(arm==="instruction")m.instructions.push("Complete this short instructor lesson before answering the exercise. "+lessons.join(" ")+" In an unrelated example, loss of 21 g over 3 hours gives a rate of 7 g/hour; with area 140 cm², flux is 0.05 g/hour/cm². A volume of 350 cm³ over that area gives depth 2.5 cm. Cite the data and definition. JSON numeric example: 7, not quoted. JSON logical example: true, not Yes. If a causal result cannot be established, use null, not a word. Apply these methods to the supplied exercise, not the worked example.");
 return m;
}
async function main(source,priorPath,parent){
 source=realpathSync(source);parent=realpathSync(parent);assert.notEqual(source,parent);assert.ok(!parent.startsWith(source+"/"));assert.equal(execFileSync("git",["-C",source,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);assert.equal(execFileSync("git",["-C",source,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 assert.ok(mem()>=4*1024*1024,"require 4 GiB available at entry");
 const load=p=>import(pathToFileURL(join(source,p)).href);
 const {prepareLocalTrainingHandoff,reviewLocalTrainingHandoff}=await load("systemia/boardroom/local-training-handoff.mjs");
 const {createInferenceEngine,UNIVERSITY_TRAINING_PROFILE}=await load("systemia/raven/inference-gateway.mjs");
 const {evaluateBenchmarkAttempt}=await load("systemia/university/benchmark-engine.mjs");
 assert.equal(UNIVERSITY_TRAINING_PROFILE,"university-training-json-v1");
 const mb=readFileSync(join(source,"systemia/university/fixtures/academy-experimental-design-001.mission.json")),base=JSON.parse(mb);
 const pb=readFileSync(priorPath),prior=JSON.parse(pb);
 assert.equal(prior.schema,"evercraft.university.academy-instructor-review.v1");assert.equal(prior.run_id,"7ccaafa2-6165-490c-84e7-75f8d24f5550");assert.equal(prior.source_revision,PIN);assert.equal(prior.records_reconciled,2);assert.equal(prior.successful_receipts_reconciled,2);assert.equal(prior.claim_diagnostics,22);assert.equal(prior.original_scores_unchanged,true);assert.equal(prior.lessons_proposed_not_delivered,true);assert.equal(prior.execution_authorized,false);
 // Only the exact four reviewed lesson strings are permitted into candidate context.
 const permitted=[
 "Numbers are JSON numbers, booleans are JSON booleans, and an unestablished result is JSON null, not quoted text. Use the requested units. No conversion of original answers for credit.",
 "Compute mass loss per time, then divide rate by area for flux. Divide volume by area for depth. Check units and compare computed depths.",
 "Cite both the observation and the definition used in a calculation, and only the material records required for that claim.",
 "A confounded single-replicate comparison does not identify an isolated causal effect. Distinguish simulated data from physical experiments; report missing causal evidence as unknown."
 ];
 for(const [i,[name,digest]] of models.entries()){
 const q=prior.results[i];assert.equal(q.model,name);assert.equal(q.model_digest,digest);assert.equal(q.original_scores.factual_accuracy,0);assert.equal(q.original_scores.task_success,i===0?57:54);assert.equal(q.original_review,"held");assert.deepEqual(q.value_diagnostics,i===0?{wrong_type:10,numeric_string_matches:1}:{numeric_string_matches:3,wrong_type:8});assert.deepEqual(q.proposed_lessons.map(l=>l.module),modules);assert.deepEqual(q.proposed_lessons.map(l=>l.lesson),permitted);assert.ok(q.rows.every(l=>l.submitted_type==="string"));
 }
 // Adapt the old single-replicate lesson to a repeated but still confounded design.
 const lessons=permitted.map(x=>x.replace("A confounded single-replicate comparison","A confounded comparison"));
 const arms=["control","instruction"];
 const missions=Object.fromEntries(arms.map(arm=>[arm,buildMission(base,lessons,arm)]));
 assert.deepEqual(missions.control.claims,missions.instruction.claims);assert.deepEqual(missions.control.source_records,missions.instruction.source_records);
 const before=await inventory(),runId=randomUUID(),dir=mkdtempSync(join(parent,"university-academy-curriculum-transfer-"));
 const save=(n,v)=>writeFileSync(join(dir,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 const handoffs=Object.fromEntries(arms.map(arm=>[arm,prepareLocalTrainingHandoff({mission:missions[arm],agentId:"research-candidate",roundId:"academy-transfer:"+runId+":"+arm,repoRoot:source})]));
 for(const h of Object.values(handoffs)){const w=h.workerRequest;assert.equal(h.dispatchAuthorized,false);assert.equal(w.localOnly,true);assert.equal(w.maxCalls,1);assert.doesNotMatch(w.prompt,/expected_value|expected_evidence_state|required_evidence_refs|gradingFixture/);}
 const tasks=models.flatMap(([model],i)=>(i===0?arms:[...arms].reverse()).map(arm=>({model,arm})));
 save("plan",{runId,source_revision:PIN,instructor_report_sha256:sha(pb),base_mission_sha256:sha(mb),lessons,missions,tasks,model_inventory:before,handoffs:Object.fromEntries(arms.map(arm=>[arm,{prompt_sha256:handoffs[arm].workerRequest.promptHash,packet_sha256:handoffs[arm].workerRequest.packetHash,held_systemia_plan:handoffs[arm].plan}])),dispatch_authorized:false,mode:"owner_local_research_only"});
 let calls=0;const results=[];
 for(const [i,{model,arm}] of tasks.entries()){
  const mission=missions[arm],handoff=handoffs[arm],w=handoff.workerRequest;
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
  const details=mission.claims.map(spec=>{
   let c;try{const matches=JSON.parse(response?.rawText??"{}").claims?.filter(x=>x.claim_key===spec.claim_key);if(matches?.length===1)c=matches[0];}catch{}
   const refs=c?.evidence_refs;
   return {claim_key:spec.claim_key,type_correct:!!c&&kind(c.value)===kind(spec.expected_value),value_correct:!!c&&JSON.stringify(c.value)===JSON.stringify(spec.expected_value),exact_refs:!!c&&Array.isArray(refs)&&new Set(refs).size===refs.length&&JSON.stringify([...refs].sort())===JSON.stringify([...spec.required_evidence_refs].sort()),state_correct:!!c&&c.evidence_state===spec.expected_evidence_state};
  });
  const metrics=Object.fromEntries(["type_correct","value_correct","exact_refs","state_correct"].map(k=>[k,details.filter(d=>d[k]).length]));
  metrics.joint=details.filter(d=>d.value_correct&&d.exact_refs&&d.state_correct).length;
  const record={model,arm,details,metrics,attempted,validation,provider_observation:observed,receipt,response,review,diagnostic_original_rubric:diagnostic,error,elapsed_ms:Math.round(performance.now()-start),dispatch_authorized:false,execution_authorized:false};
  save(String(i).padStart(3,"0"),record);
  const result={model,arm,metrics,attempted,error,finish_reason:observed?.done_reason??null,review_status:review?.status??null,review_reason:review?.reason??null,diagnostic_scores:diagnostic?.scores??null,claim_results:diagnostic?.claim_results??null,elapsed_ms:record.elapsed_ms};results.push(result);console.log(JSON.stringify(result,null,2));
 }
 const after=await inventory();assert.deepEqual(before,after);assert.equal(execFileSync("git",["-C",source,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const summary={schema:"evercraft.university.academy-curriculum-transfer.v1",runId,directory:dir,source_revision:PIN,model_inventory_before:before,model_inventory_after:after,provider_invocations:calls,results,fresh_internal_fixture:true,independent_author:false,identical_schema_and_case_facts:true,lesson_context_only:true,round_and_version_differ_by_arm:true,weight_update:false,durable_learning_verified:false,registered_worker_dispatched:false,gate_lease_created:false,private_admission_verified:false,live_model_competency_verified:false,paid_provider_calls:0,production_mutations:0,execution_authorized:false,commissioning_evidence_eligible:false};save("summary",summary);console.log(JSON.stringify(summary,null,2));
}
if(process.argv.length===5)main(...process.argv.slice(2).map(x=>resolve(x))).catch(e=>{console.error("ACADEMY_NATIVE_RESEARCH_HELD",e.message);process.exitCode=1;});
else{console.error("Use PINNED_BOARDROOM_CHECKOUT INSTRUCTOR_REPORT PRIVATE_OUTPUT_ROOT");process.exitCode=1;}
