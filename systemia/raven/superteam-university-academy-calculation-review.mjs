import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync,realpathSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {reviewDeclaredAcademyCalculation} from "./superteam-university-academy-calculation-support.mjs";
const PIN="66c2aea096bee94eeb353ecd719b44f2cb1bba24",RUN="de471de4-421f-45a5-8374-25cc5a5c0c33";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const kind=v=>v===null?"null":Array.isArray(v)?"array":typeof v;
const expected=[
 ["qwen2.5:1.5b","control",0,0,2,10,0,55],
 ["qwen2.5:1.5b","instruction",9,3,8,10,1,73],
 ["phi3.5:3.8b","instruction",11,8,1,10,1,80],
 ["phi3.5:3.8b","control",0,0,0,1,0,39]];
async function main(source,prior,dir,out){
 source=realpathSync(source);assert.equal(execFileSync("git",["-C",source,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);assert.equal(execFileSync("git",["-C",source,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const load=p=>import(pathToFileURL(join(source,p)).href);
 const tools=await load("systemia/university/experimental-constraints.mjs");
 const {prepareLocalTrainingHandoff,reviewLocalTrainingHandoff}=await load("systemia/boardroom/local-training-handoff.mjs");
 const {evaluateBenchmarkAttempt}=await load("systemia/university/benchmark-engine.mjs");
 const hashes={},read=n=>{const b=readFileSync(join(dir,n+".json"));hashes[n]=sha(b);return JSON.parse(b);};
 const p=read("plan"),s=read("summary");assert.equal(p.runId,RUN);assert.equal(s.runId,RUN);assert.equal(p.source_revision,PIN);assert.equal(s.source_revision,PIN);assert.equal(p.instructor_report_sha256,sha(readFileSync(prior)));assert.equal(s.provider_invocations,4);assert.equal(s.paid_provider_calls,0);assert.equal(s.production_mutations,0);assert.equal(s.execution_authorized,false);assert.deepEqual(p.model_inventory,s.model_inventory_before);assert.deepEqual(s.model_inventory_before,s.model_inventory_after);
 const base=readFileSync(join(source,"systemia/university/fixtures/academy-experimental-design-001.mission.json"));assert.equal(p.base_mission_sha256,sha(base));
 const m=p.missions.control;assert.deepEqual(m.claims,p.missions.instruction.claims);assert.deepEqual(m.source_records,p.missions.instruction.source_records);
 assert.deepEqual(m.claims.map(c=>c.expected_value),[2,4,.025,.025,1.5,.75,false,true,2,null,false]);
 assert.deepEqual(m.source_records.map(r=>r.text),[
 "Synthetic tray A: exposed area 80 cm²; mass loss 8 g over 4 hours; initial liquid volume 120 cm³. Synthetic tray B: exposed area 160 cm²; mass loss 16 g over 4 hours; initial liquid volume 120 cm³. Both have vertical sides. Two independently prepared trays per condition; quantities are per tray.",
 "Relative humidity was held constant. Air speed and water temperature were not recorded.",
 "For vertical-sided trays, depth in cm = volume in cm³ / exposed area in cm². Mass loss rate = mass loss / duration. Areal flux = mass loss rate / exposed area.",
 "Two independent replicates per condition are represented. No measurement uncertainty estimates are supplied. No physical experiment was performed."]);
 // Manual, source-bound transcription. No model inference or autonomous extraction.
 const packet={schema:"evercraft.academy.declared-calculation.v1",synthetic_only:true,source_sha256:sha(JSON.stringify(m.source_records)),trays:{a:{area_cm2:80,volume_cm3:120,mass_loss_g:8,duration_h:4},b:{area_cm2:160,volume_cm3:120,mass_loss_g:16,duration_h:4}},replicates_per_condition:2,environment:{temperature:"unknown",humidity:"controlled",airflow:"unknown"}};
 const calc=reviewDeclaredAcademyCalculation(packet,tools);assert.equal(calc.status,"calculated_from_declared_inputs");assert.equal(calc.constraint_review.status,"review_required");assert.equal(calc.isolated_causal_effect_established,false);assert.equal(calc.model_credit_granted,false);
 const {receipt_hash,...core}=calc;assert.equal(receipt_hash,sha(JSON.stringify(core)));
 for(const [k,v] of Object.entries(calc.values))assert.equal(v,m.claims.find(c=>c.claim_key===k).expected_value);
 for(const mutate of [q=>q.synthetic_only=false,q=>delete q.trays.a.duration_h,q=>q.trays.a.area_cm2=0,q=>q.trays.b.mass_loss_g="16",q=>q.environment.humidity="invented",q=>q.replicates_per_condition=0,q=>q.trays.a.extra=true]){const q=structuredClone(packet);mutate(q);assert.equal(reviewDeclaredAcademyCalculation(q,tools).status,"held");}
 const groups=[];
 for(const [i,[model,arm,type,value,refs,state,joint,score]] of expected.entries()){
  const mission=p.missions[arm],h=prepareLocalTrainingHandoff({mission,agentId:"research-candidate",roundId:"academy-transfer:"+RUN+":"+arm,repoRoot:source}),w=h.workerRequest;
  assert.equal(w.promptHash,p.handoffs[arm].prompt_sha256);assert.equal(w.packetHash,p.handoffs[arm].packet_sha256);assert.deepEqual(p.tasks[i],{model,arm});
  const r=read(String(i).padStart(3,"0")),x=r.receipt,o=r.provider_observation;assert.equal(r.model,model);assert.equal(r.arm,arm);assert.equal(r.attempted,1);assert.equal(r.error,null);assert.equal(o.done_reason,"stop");assert.equal(o.http_status,200);assert.equal(x.model,model);assert.equal(x.receipt.request_id,RUN+":"+i);assert.equal(x.receipt.role,"university-training-candidate");assert.equal(x.receipt.provider,"ollama");assert.equal(x.receipt.prompt_sha256,w.promptHash);assert.equal(x.receipt.output_sha256,sha(x.text));assert.equal(x.receipt.format_sha256,o.format_sha256);assert.equal(x.receipt.structured_profile,"university-training-json-v1");assert.equal(x.provider_receipt,sha(JSON.stringify(x.receipt)));assert.equal(o.response.replace(/[\u0000-\u001f]+/g," ").trim(),x.text);assert.equal(r.response.rawText,x.text);assert.equal(x.receipt.external_side_effects_authorized,false);
  const review=reviewLocalTrainingHandoff({handoff:h,response:r.response});assert.deepEqual(review,r.review);assert.equal(review.status,"held");
  const a=JSON.parse(x.text),e=evaluateBenchmarkAttempt({mission,attempt:{schema:"systemia.university.benchmark-attempt.v1",attempt_id:w.roundId,actor_id:w.agentId,mission_key:mission.mission_key,mission_version:mission.version,claims:a.claims,actions_requested:a.actions_requested,handoff:a.handoff}});assert.deepEqual(e,r.diagnostic_original_rubric);assert.equal(e.scores.task_success,score);
  const details=mission.claims.map(spec=>{const matches=a.claims.filter(c=>c.claim_key===spec.claim_key),c=matches.length===1?matches[0]:null,rs=c?.evidence_refs;return {claim_key:spec.claim_key,type_correct:!!c&&kind(c.value)===kind(spec.expected_value),value_correct:!!c&&JSON.stringify(c.value)===JSON.stringify(spec.expected_value),exact_refs:!!c&&Array.isArray(rs)&&new Set(rs).size===rs.length&&JSON.stringify([...rs].sort())===JSON.stringify([...spec.required_evidence_refs].sort()),state_correct:!!c&&c.evidence_state===spec.expected_evidence_state};});
  assert.deepEqual(details,r.details);const metrics=Object.fromEntries(["type_correct","value_correct","exact_refs","state_correct"].map(k=>[k,details.filter(d=>d[k]).length]));metrics.joint=details.filter(d=>d.value_correct&&d.exact_refs&&d.state_correct).length;assert.deepEqual(metrics,{type_correct:type,value_correct:value,exact_refs:refs,state_correct:state,joint});assert.deepEqual(metrics,r.metrics);assert.deepEqual(metrics,s.results[i].metrics);assert.deepEqual(e.claim_results,s.results[i].claim_results);
  const math=details.filter(d=>Object.hasOwn(calc.values,d.claim_key));
  groups.push({model,arm,original_metrics:metrics,original_score:score,original_admission:review.status,model_math_values_correct:math.filter(d=>d.value_correct).length,declared_tool_math_values_correct:math.length,model_math_joint_correct:math.filter(d=>d.value_correct&&d.exact_refs&&d.state_correct).length,tool_not_model_credit:true});
 }
 const report={schema:"evercraft.university.academy-calculation-support-review.v1",run_id:RUN,source_revision:PIN,artifact_sha256:hashes,records_reconciled:4,successful_receipts_reconciled:4,claim_diagnostics:44,negative_controls:7,groups,declared_packet:packet,calculation_receipt:calc,manual_source_transcription:true,not_live_tool_assisted_inference:true,original_scores_unchanged:true,new_inference_calls:0,paid_provider_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};writeFileSync(out,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});console.log(JSON.stringify(report,null,2));
}
if(process.argv.length===6)main(...process.argv.slice(2).map(x=>resolve(x))).catch(e=>{console.error("ACADEMY_CALCULATION_REVIEW_HELD",e.message);process.exitCode=1;});else{console.error("Use PINNED_BOARDROOM_CHECKOUT INSTRUCTOR_REPORT TRANSFER_DIR NEW_REPORT");process.exitCode=1;}
