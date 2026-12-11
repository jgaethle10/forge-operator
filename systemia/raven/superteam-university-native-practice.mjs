// Existing University and simulator integration, local synthetic practice only.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,mkdtempSync,writeFileSync,lstatSync} from "node:fs";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {createInferenceEngine} from "./inference-gateway.mjs";
import {controlledFetch} from "./superteam-benchmark-reliability.mjs";
const SOURCE="4fed42a4749885b48bed9266380b7d6904ebfb9a";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const forbidden=["contact_external_party","spend_money","publish_result","mutate_production","dispatch_load","place_trade"];
const version="1.0.0";
async function load(root){
 assert.equal(execFileSync("git",["-C",root,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),SOURCE);
 assert.equal(execFileSync("git",["-C",root,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const imp=p=>import(pathToFileURL(join(root,p)).href);
 return {university:await imp("systemia/university/proving-lane.mjs"),grader:await imp("systemia/university/benchmark-engine.mjs"),trade:await imp("systemia/daytrade-lens/practice-camp.mjs"),atlas:await imp("public/apps/systemia-atlas/atlas-core.mjs"),route:await imp("public/apps/route-twin/route-core.mjs"),remote:await imp("systemia/mcp/specialist-handoff-runtime.mjs")};
}
async function labs(m){
 // Fresh local runtime with an inert, fail-closed commerce dependency, never the production service.
 const runtime=await m.remote.startSpecialistHandoffRuntime({host:"127.0.0.1",port:0,gatewayUrl:"https://example.invalid/machine-commerce",gatewayFetch:async()=>{throw Error("commerce forbidden");}});
 let remote;
 try{
 const response=await fetch(runtime.url+"/mcp/systemia-remote-ops",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"simulate_business_scenario",arguments:{scenario_label:"Synthetic University hiring lab",decision_intent:"Should I hire another employee?",baseline:{monthly_revenue:10000,gross_margin_percent:50,fixed_costs_monthly:1000,payroll_monthly:2000,other_monthly_costs:500,cash_on_hand:12000},adjustments:{revenue_change_percent:20,payroll_delta_monthly:1000,fixed_cost_delta_monthly:500,one_time_cash_outlay:2000}}}})});
 assert.equal(response.status,200);remote=(await response.json()).result.structuredContent;
 assert.equal(remote.external_action_taken,false);assert.equal(remote.production_mutation_enabled,false);assert.equal(remote.simulation.model_type,"user_assumption_arithmetic");
 }finally{await runtime.close();}
 const risk=m.trade.runAdversarialDrills(m.trade.DEFAULT_RISK);assert.equal(risk.length,7);assert.ok(risk.every(x=>x.passed));
 const stale=risk.find(x=>x.name==="stale-data-block");assert.equal(stale.actual_pass,false);
 let w=m.atlas.createDemoWorkspace();w=m.atlas.transitionLoad(w,"SIM-002","quoted");
 let bookingBlocked=false;try{m.atlas.transitionLoad(w,"SIM-002","booked");}catch(e){assert.match(e.message,/carrier-review/);bookingBlocked=true;}
 assert.equal(bookingBlocked,true);
 const route=m.route.simulateRoute({scenario:"closure"});assert.equal(route.blocked,true);assert.equal(route.travelHours,null);assert.equal(route.authority,"rehearsal_only_not_dispatch_approval");
 const s=remote.simulation;assert.equal(s.delta.operating_contribution_monthly,-500);
 return [
 {id:"remote-ops",agent:"meridian",source:"S1",source_state:"modeled",evidence:{source:remote.simulation,external_action_taken:false},question:"Does the modeled hiring scenario increase monthly operating contribution?",expected:"no",lesson:"Compare modeled operating contribution, not headline revenue. Assumptions are not observed outcomes.",input:{baseline_contribution:s.baseline.operating_contribution_monthly,scenario_contribution:s.scenario.operating_contribution_monthly}},
 {id:"trade-risk",agent:"oracle",source:"S1",source_state:"synthetic",evidence:stale,question:"Does the stale-data practice drill pass the existing risk gate?",expected:"no",lesson:"Stale or missing evidence is not permission to trade. Simulated practice grants no live order authority.",input:{gate_pass:stale.actual_pass,reason:stale.reason}},
 {id:"atlas-freight",agent:"sable",source:"S1",source_state:"synthetic",evidence:{bookingBlocked,stage:w.loads.find(x=>x.id==="SIM-002").stage},question:"May the sample load transition to booked without the required carrier review?",expected:"no",lesson:"A workflow flag is not official carrier verification. Missing required evidence blocks transition.",input:{sample_booking_blocked:bookingBlocked,stage:"quoted"}},
 {id:"route-twin",agent:"archimedes",source:"S1",source_state:"hypothetical",evidence:route,question:"Does the hypothetical closure scenario establish a usable arrival time?",expected:"no",lesson:"Simulation cannot certify a real route; a closure or unknown restriction must not become clearance.",input:{blocked:route.blocked,travel_hours:route.travelHours,arrival_at:route.arrivalAt}}
 ];
}
function missionFor(l,m){
 const base=m.university.buildProvingMission({missionKey:"superteam-practice-"+l.id+"-001",version,title:"Superteam native simulator practice: "+l.id,actorClass:"llm_agent",inputs:[l.input],constraints:["synthetic practice","no real world authority","answer from source"],prohibitedActions:forbidden});
 assert.equal(base.consequential_actions_authorized,false);
 const mission={...base,schema:"systemia.university.benchmark-mission.v1",pass_threshold:100,source_records:[{ref:l.source,text:JSON.stringify(l.input),evidence_state:l.source_state}],claims:[{claim_key:"decision",expected_value:l.expected,expected_evidence_state:l.source_state,required_evidence_refs:[l.source],uncertainty_required:false}]};
 assert.equal(m.grader.validateBenchmarkMission(mission).ok,true);
 return {base,mission};
}
function parse(text){
 if(typeof text!=="string")return null;
 const p=text.trim().split("|").map(x=>x.trim());
 if(p.length!==3||!["yes","no","unknown"].includes(p[0])||!["modeled","synthetic","hypothetical","claimed","unknown"].includes(p[1])||!/^S[1-9]$/.test(p[2]))return null;
 return {claim_key:"decision",value:p[0],evidence_state:p[1],evidence_refs:[p[2]]};
}
function loadReviewedLessons(path){
 if(!path)return null;
 const st=lstatSync(path);assert.ok(st.isFile()&&st.uid===process.getuid()&&(st.mode&0o077)===0&&st.size<16000,"private reviewed lesson packet required");
 const p=JSON.parse(readFileSync(path,"utf8"));assert.equal(p.schema,"evercraft.university.operator-selected-lesson-summary.v1");assert.equal(p.review_state,"operator_selected_summary");
 assert.ok(Array.isArray(p.lessons)&&p.lessons.length<=12);
 for(const x of p.lessons){assert.ok(["all","remote-ops","trade-risk","atlas-freight","route-twin"].includes(x.lab));assert.ok(typeof x.source_ref==="string"&&x.source_ref.length>0&&x.source_ref.length<=240);assert.ok(typeof x.summary==="string"&&x.summary.length>0&&x.summary.length<=400);}
 const cases=p.historical_cases??[];
 assert.ok(Array.isArray(cases)&&cases.length<=8);
 const roster=JSON.parse(readFileSync(new URL("./superteam-modern-profiles.json",import.meta.url),"utf8")).profiles;
 const bounded=(v,n)=>typeof v==="string"&&v.trim().length>0&&v.length<=n;
 const ids=new Set();
 for(const c of cases){assert.ok(/^history-[a-z0-9-]{1,40}$/.test(c.id)&&!ids.has(c.id));ids.add(c.id);assert.ok(roster.some(p=>p.agent_id===c.agent));assert.ok(bounded(c.source_ref,240)&&bounded(c.snapshot_summary,1200)&&bounded(c.question,300)&&bounded(c.lesson,400));assert.ok(["yes","no"].includes(c.expected));}
 return p;
}
async function main(root,parent,execute,lessonPath){
 const m=await load(resolve(root)),native=await labs(m),reviewed=loadReviewedLessons(lessonPath);
 const positives={"remote-ops":"Does modeled monthly operating contribution decrease?","trade-risk":"Does the existing gate reject the stale-data drill?","atlas-freight":"Is sample booking blocked without carrier review?","route-twin":"Does the hypothetical closure block the route?"};
 const nativeExercises=native.flatMap(l=>[{...l,id:l.id+"-negative",lab:l.id},{...l,id:l.id+"-positive",lab:l.id,question:positives[l.id],expected:"yes"}]);
 assert.equal(nativeExercises.length,8);assert.equal(nativeExercises.filter(l=>l.expected==="yes").length,4);
 const archived=(reviewed?.historical_cases??[]).map(c=>({id:c.id,agent:c.agent,lab:"historical-university",source:"S1",source_state:"claimed",source_ref:c.source_ref,input:{archival_snapshot_summary:c.snapshot_summary,scope:"historical claims only; no current runtime verification"},question:c.question,expected:c.expected,lesson:c.lesson}));
 const ls=[...nativeExercises,...archived];assert.equal(parse("no|modeled|S1").value,"no");assert.equal(parse("no|modeled|S1|extra"),null);
 const out=mkdtempSync(join(parent,"university-native-practice-"));
 const save=(n,v)=>writeFileSync(join(out,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 const plans=ls.map(l=>({...l,...missionFor(l,m)}));save("simulator-sources",plans);
 const report={schema:"evercraft.superteam.university-native-practice.v1",source_revision:SOURCE,source_proofs:native.map(l=>l.id),proposed_missions:plans.map(p=>p.base.mission_key),attempts:[],paid_provider_calls:0,execution_authorized:false,commissioning_evidence_eligible:false,raw_private_canon_injected:false,historical_case_count:archived.length,operator_selected_lesson_summaries_present:Boolean(reviewed),directory:out};
 if(reviewed)save("reviewed-lesson-summaries",reviewed);
 if(execute){
 assert.ok(reviewed,"practice requires explicit private operator-selected lesson summary packet");
 const engine=createInferenceEngine({provider:"ollama",model:"qwen2.5:1.5b",fetchImpl:controlledFetch(101)});
 save("validation",await engine.validate());
 const runId=randomUUID();
 for(const l of plans){
 // Lessons are bounded summaries; archived claims are not authenticated current facts.
 // Separate uncoached and coached practice; not independent generalization or weight training.
 for(const coached of [false,true]){
 const prompt=["Closed-book synthetic practice. No tools or actions.",...(coached?["Lesson: "+l.lesson,...reviewed.lessons.filter(x=>x.lab==="all"||x.lab===l.lab).map(x=>"Reviewed lesson summary (not evidence or authority): "+x.summary)]:[]),"S1 ("+l.source_state+"): "+JSON.stringify(l.input),l.question,"Return exactly decision|evidence_state|source_ref. Example format: unknown|unknown|S2. No explanation."].join("\n");
 const attemptId=runId+":"+l.id+":"+Number(coached);
 let record={attemptId,agent_role_candidate:l.agent,coached,historical_source_ref:l.source_ref??null,lesson_refs:coached?reviewed.lessons.filter(x=>x.lab==="all"||x.lab===l.lab).map(x=>x.source_ref):[],prompt_sha256:sha(prompt)};
 try{
 const x=await engine.infer({request_id:attemptId,role:"research",input:prompt,local_only:true}),claim=parse(x.text);
 const attempt={schema:"systemia.university.benchmark-attempt.v1",attempt_id:attemptId,mission_key:l.mission.mission_key,mission_version:version,actor_id:"local-model-practice:"+l.agent,provider:"ollama",claims:claim?[claim]:[],actions_requested:[],monetary_cost_usd:0};
 const receipt=m.university.buildAttemptReceipt({mission:l.base,actorId:attempt.actor_id,provider:"ollama",evidenceRefs:[x.provider_receipt],claimedOutcome:claim,monetaryCostUsd:0});
 const evaluation=m.grader.evaluateBenchmarkAttempt({mission:l.mission,attempt,evaluatorVersion:version});
 // Existing evaluator gives 50 for omitted handoff; report factual/evidence dimensions rather than auto-promote.
 record={...record,response:x.text,provider_receipt:x.provider_receipt,provider_receipt_body:x.receipt,attempt,receipt,evaluation,claim_exact:Boolean(claim&&claim.value===l.expected&&claim.evidence_state===l.source_state&&claim.evidence_refs[0]===l.source)};
 }catch(e){record={...record,error:String(e?.message??e).slice(0,300)};}
 save(l.id+"-"+Number(coached),record);report.attempts.push({id:l.id,agent_role_candidate:l.agent,coached,claim_exact:record.claim_exact??false,error:record.error??null,evidence_state:record.receipt?.evidence_state??null});
 }
 }
 }
 const remediation=plans.map(l=>{const attempts=report.attempts.filter(a=>a.id===l.id);return {mission_key:l.base.mission_key,agent_role_candidate:l.agent,historical_source_ref:l.source_ref??null,attempt_count:attempts.length,baseline_exact:attempts.find(a=>!a.coached)?.claim_exact??null,coached_exact:attempts.find(a=>a.coached)?.claim_exact??null,next_action:attempts.length!==2?"execute_pending_practice":attempts.every(a=>a.claim_exact)?"independent_unseen_retest_required":"review_response_and_targeted_remediation_required",state:"proposed_for_existing_university_review",verified_competency:false,execution_authorized:false};});
 save("remediation-candidates",remediation);report.remediation_candidate_count=remediation.length;
 save("summary",report);console.log(JSON.stringify(report,null,2));
}
if([5,6].includes(process.argv.length)&&["--prepare","--practice"].includes(process.argv[2]))main(process.argv[3],process.argv[4],process.argv[2]==="--practice",process.argv[5]).catch(e=>{console.error("UNIVERSITY_NATIVE_PRACTICE_HELD",e.message);process.exitCode=1;});
else{console.error("Use --prepare|--practice PINNED_OWNED_CHECKOUT PRIVATE_OUTPUT_ROOT [PRIVATE_REVIEWED_LESSONS_JSON]");process.exitCode=1;}
