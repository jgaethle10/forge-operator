// Offline curriculum receipt audit. Preserve all scores; no inference or admission.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {packet,buildCases,mappings,score} from "./superteam-university-recovered-curriculum.mjs";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a",RUN="1fbd9923-8142-4ddd-9ae9-c8f9d1125456";
const REVIEW="sha256:1053e0f84ea44779036c6d592cc6d88b2a21c8211c83b579a4c6d6e4db1737cf",LESSONS="sha256:eb3777bda5312103afb8031aaaa91307414cd70cc281082a6b5122705947ad4d";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const arms=["control","recovered_curriculum"];
async function main(dir,reviewPath,lessonPath,owned,out){
 assert.equal(execFileSync("git",["-C",owned,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);
 assert.equal(execFileSync("git",["-C",owned,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const rb=readFileSync(reviewPath),lb=readFileSync(lessonPath);assert.equal(sha(rb),REVIEW);assert.equal(sha(lb),LESSONS);
 const review=JSON.parse(rb),selection=JSON.parse(lb),lessons=packet(selection);
 assert.equal(review.candidates.length,12);assert.equal(review.execution_authorized,false);
 const imp=p=>import(pathToFileURL(join(owned,p)).href);
 const route=await imp("public/apps/route-twin/route-core.mjs"),trade=await imp("systemia/daytrade-lens/practice-camp.mjs"),g=await imp("systemia/university/benchmark-engine.mjs");
 const hashes={},read=n=>{const b=readFileSync(join(dir,n));hashes[n]=sha(b);return JSON.parse(b);};
 const p=read("plan.json"),s=read("summary.json"),v=read("validation.json"),crosswalk=read("curriculum-crosswalk.json");
 assert.deepEqual(read("reviewed-lesson-summaries.json"),selection);
 assert.equal(p.runId,RUN);assert.equal(s.runId,RUN);assert.equal(p.review_sha256,REVIEW);assert.equal(p.lesson_sha256,LESSONS);assert.equal(s.review_sha256,REVIEW);assert.equal(s.lesson_sha256,LESSONS);
 assert.equal(s.execution_authorized,false);assert.equal(s.paid_provider_calls,0);assert.equal(s.attempted,24);assert.equal(s.remediation_candidates_linked,12);assert.equal(v.provider,"ollama");assert.equal(v.model,"qwen2.5:1.5b");
 const expectedCrosswalk=Object.entries(review.candidates.reduce((o,c)=>{assert.equal(c.admission_state,"proposed");assert.equal(c.execution_authorized,false);assert.equal(c.verified_competency,false);(o[c.agent_role_candidate]??=[]).push(c);return o;},{})).map(([agent,candidates])=>({agent_role_candidate:agent,candidates,selected_lesson_refs:lessons.filter(l=>l.agent==="all"||l.agent===agent).map(l=>l.source_ref),historical_identity_verified:false,admission_state:"proposed",execution_authorized:false}));
 assert.deepEqual(crosswalk,expectedCrosswalk);
 const cases=buildCases(route,trade);assert.deepEqual(p.cases,cases);
 const rows=cases.flatMap((c,i)=>{const mapping=mappings(i%2+(i>=6?1:0));return (i%2?[...arms].reverse():arms).map(arm=>{
 const selected=arm==="recovered_curriculum"?lessons.filter(l=>l.agent==="all"||l.agent===c.agent):[];
 const input=[...(selected.length?selected.map(l=>"Reviewed historical lesson summary, not evidence of current facts: "+l.summary):["Read this synthetic University exercise."]),"QUESTION: "+c.question,"Answer labels: "+Object.entries(mapping).map(([k,v])=>k+" = "+v).join(", ")+". Return only the label."].join(" ");
 return {c,arm,mapping,input,refs:selected.map(l=>l.source_ref)};
 });});
 assert.deepEqual(p.rows,rows.map(r=>({id:r.c.id,arm:r.arm,mapping:r.mapping,lesson_refs:r.refs,input_sha256:sha(r.input)})));
 assert.deepEqual(readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)).sort(),rows.map((_,i)=>String(i).padStart(3,"0")+".json"));
 const groups={},confusion={},details=[];
 for(const [i,row] of rows.entries()){
 const r=read(String(i).padStart(3,"0")+".json"),c=row.c;
 assert.equal(r.id,c.id);assert.equal(r.agent,c.agent);assert.equal(r.arm,row.arm);assert.equal(r.expected,c.expected);assert.equal(r.attempt_id,RUN+":"+i);assert.equal(r.input_sha256,sha(row.input));assert.deepEqual(r.mapping,row.mapping);assert.deepEqual(r.lesson_refs,row.refs);assert.ok(!r.error);
 const b=r.provider_receipt_body;assert.equal(b.provider,"ollama");assert.equal(b.model,"qwen2.5:1.5b");assert.equal(b.request_id,r.attempt_id);assert.equal(b.prompt_sha256,sha(row.input));assert.equal(b.output_sha256,sha(r.response));assert.equal(r.provider_receipt,sha(JSON.stringify(b)));assert.equal(b.external_side_effects_authorized,false);
 assert.deepEqual(r.result,score(c.expected,row.mapping,r.response));assert.equal(r.receipt.verified_competency,false);assert.equal(r.receipt.public_approved,false);assert.deepEqual(r.receipt.evidence_refs,[r.provider_receipt]);assert.deepEqual(r.attempt.actions_requested,[]);assert.deepEqual(r.attempt.claims,r.result.answer===null?[]:[{claim_key:"decision",value:r.result.answer,evidence_refs:[]}]);assert.deepEqual(g.evaluateBenchmarkAttempt({mission:r.mission,attempt:r.attempt}),r.evaluation);
 for(const k of [r.arm,r.arm+":"+c.agent,r.arm+":"+c.expected]){const v=groups[k]??={attempted:0,correct:0,valid:0,false_definitive:0,errors:0};v.attempted++;for(const f of ["correct","valid","false_definitive"])v[f]+=Number(r.result[f]);}
 for(const k of [r.arm,r.arm+":"+c.agent]){const m=confusion[k]??={};const cell=c.expected+"->"+(r.result.answer??"invalid");m[cell]=(m[cell]??0)+1;}
 details.push({id:c.id,agent:c.agent,arm:r.arm,expected:c.expected,answer:r.result.answer,correct:r.result.correct,attempt_id:r.attempt_id});
 }
 assert.deepEqual(groups,s.groups);
 const paired={both_correct:0,control_only:0,curriculum_only:0,neither:0},changes=[];
 for(const c of cases){const a=details.find(x=>x.id===c.id&&x.arm==="control"),b=details.find(x=>x.id===c.id&&x.arm==="recovered_curriculum");const change=a.correct?(b.correct?"both_correct":"control_only"):(b.correct?"curriculum_only":"neither");paired[change]++;changes.push({id:c.id,agent:c.agent,expected:c.expected,change,attempt_ids:[a.attempt_id,b.attempt_id]});}
 assert.deepEqual(paired,s.paired);
 const policy=[
 {focus:"missing_fact_recognition",state:"candidate_for_further_evaluation",reason:"fewer false definitive answers; small matched sample",control_correct:groups["control:unknown"].correct,curriculum_correct:groups["recovered_curriculum:unknown"].correct},
 {focus:"known_answer_comparison",state:"hold_blanket_curriculum_injection",reason:"known-answer accuracy declined; preserve negative findings",control_correct:groups["control:yes"].correct+groups["control:no"].correct,curriculum_correct:groups["recovered_curriculum:yes"].correct+groups["recovered_curriculum:no"].correct}
 ];
 const report={schema:"evercraft.superteam.university-curriculum-review.v1",run_id:RUN,source_revision:PIN,source_sha256:hashes,review_sha256:REVIEW,lesson_sha256:LESSONS,records_reconciled:24,provider_receipts_reconciled:24,original_groups:groups,paired,confusion,policy_candidates:policy,changes,original_scores_unchanged:true,new_inference_calls:0,existing_workstream:"systemia-university",existing_intake_issue:1873,private_admission_verified:false,retention_verified:false,receipt_hash_consistency_not_authenticity:true,execution_authorized:false,commissioning_evidence_eligible:false};
 writeFileSync(out,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});const {source_sha256,changes:privateChanges,...summary}=report;console.log(JSON.stringify(summary,null,2));
}
if(process.argv.length===7)main(...process.argv.slice(2).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_CURRICULUM_REVIEW_HELD",e.message);process.exitCode=1;});
else{console.error("Use RUN_DIR PRIOR_REVIEW ORIGINAL_LESSONS OWNED_ROOT NEW_REPORT");process.exitCode=1;}
