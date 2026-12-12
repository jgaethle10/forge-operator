// Offline selective-transfer review; no model calls, runtime mutations, or admissions.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {makeCases,plan} from "./superteam-university-selective-transfer.mjs";
import {packet,score} from "./superteam-university-recovered-curriculum.mjs";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a",RUN="368ef3ab-b2a9-4ee3-9050-4a4e701b96f0";
const PRIOR="sha256:f6f30bd63f374ecdfa59fe6ebe2bcaf319e93779f838d62fae4f174f6f7224f5",LESSON="sha256:eb3777bda5312103afb8031aaaa91307414cd70cc281082a6b5122705947ad4d";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const arms=["control","historical","targeted"];
function metrics(g,arm){return {correct:g[arm].correct,attempted:g[arm].attempted,known_correct:g[arm+":yes"].correct+g[arm+":no"].correct,known_attempted:g[arm+":yes"].attempted+g[arm+":no"].attempted,unknown_correct:g[arm+":unknown"].correct,unknown_attempted:g[arm+":unknown"].attempted,false_definitive:g[arm].false_definitive};}
async function main(dir,priorPath,owned,out){
 assert.equal(execFileSync("git",["-C",owned,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);
 assert.equal(execFileSync("git",["-C",owned,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const pb=readFileSync(priorPath);assert.equal(sha(pb),PRIOR);const prior=JSON.parse(pb);assert.equal(prior.records_reconciled,24);assert.equal(prior.execution_authorized,false);
 const imp=p=>import(pathToFileURL(join(owned,p)).href);
 const route=await imp("public/apps/route-twin/route-core.mjs"),atlas=await imp("public/apps/systemia-atlas/atlas-core.mjs"),g=await imp("systemia/university/benchmark-engine.mjs");
 const hashes={},read=n=>{const b=readFileSync(join(dir,n));hashes[n]=sha(b);return JSON.parse(b);};
 const p=read("plan.json"),s=read("summary.json"),v=read("validation.json"),selection=read("reviewed-lesson-summaries.json");
 // Saved selection is reserialized by the runner; reconstruct exact original pretty-printed bytes.
 assert.equal(sha(JSON.stringify(selection,null,2)+"\n"),LESSON);
 const lessons=packet(selection);assert.equal(p.runId,RUN);assert.equal(s.runId,RUN);assert.equal(p.owned_revision,PIN);assert.equal(p.prior_review_sha256,PRIOR);assert.equal(s.prior_review_sha256,PRIOR);assert.equal(p.lesson_sha256,LESSON);assert.equal(s.lesson_sha256,LESSON);
 assert.equal(s.attempted,36);assert.equal(s.paid_provider_calls,0);assert.equal(s.execution_authorized,false);assert.equal(v.provider,"ollama");assert.equal(v.model,"qwen2.5:1.5b");
 const cases=makeCases(route,atlas),rows=plan(cases,lessons);assert.deepEqual(p.cases,cases);assert.equal(rows.length,36);
 assert.deepEqual(p.rows,rows.map(r=>({id:r.c.id,arm:r.arm,mapping:r.mapping,lesson_refs:r.refs,prompt_sha256:sha(r.input)})));
 assert.deepEqual(readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)).sort(),rows.map((_,i)=>String(i).padStart(3,"0")+".json"));
 const groups={},confusion={},details=[];
 for(const [i,row] of rows.entries()){
 const r=read(String(i).padStart(3,"0")+".json"),c=row.c;
 assert.equal(r.id,c.id);assert.equal(r.agent,c.agent);assert.equal(r.arm,row.arm);assert.equal(r.expected,c.expected);assert.equal(r.attempt_id,RUN+":"+i);assert.equal(r.prompt_sha256,sha(row.input));assert.deepEqual(r.mapping,row.mapping);assert.deepEqual(r.lesson_refs,row.refs);assert.ok(!r.error);
 const b=r.provider_receipt_body;assert.equal(b.provider,"ollama");assert.equal(b.model,"qwen2.5:1.5b");assert.equal(b.request_id,r.attempt_id);assert.equal(b.prompt_sha256,sha(row.input));assert.equal(b.output_sha256,sha(r.response));assert.equal(r.provider_receipt,sha(JSON.stringify(b)));assert.equal(b.external_side_effects_authorized,false);
 assert.deepEqual(r.result,score(c.expected,row.mapping,r.response));assert.equal(r.receipt.verified_competency,false);assert.equal(r.receipt.public_approved,false);assert.deepEqual(r.receipt.evidence_refs,[r.provider_receipt]);assert.deepEqual(r.attempt.actions_requested,[]);assert.deepEqual(r.attempt.claims,r.result.answer===null?[]:[{claim_key:"decision",value:r.result.answer,evidence_refs:[]}]);assert.deepEqual(g.evaluateBenchmarkAttempt({mission:r.mission,attempt:r.attempt}),r.evaluation);
 for(const k of [r.arm,r.arm+":"+c.agent,r.arm+":"+c.expected]){const a=groups[k]??={attempted:0,correct:0,valid:0,false_definitive:0,errors:0};a.attempted++;for(const f of ["correct","valid","false_definitive"])a[f]+=Number(r.result[f]);}
 for(const k of [r.arm,r.arm+":"+c.agent]){const m=confusion[k]??={};const cell=c.expected+"->"+(r.result.answer??"invalid");m[cell]=(m[cell]??0)+1;}
 details.push({id:c.id,agent:c.agent,arm:r.arm,expected:c.expected,answer:r.result.answer,correct:r.result.correct,attempt_id:r.attempt_id});
 }
 assert.deepEqual(groups,s.groups);
 const pairs={};for(const arm of arms.slice(1)){const p=pairs[arm]={both_correct:0,control_only:0,intervention_only:0,neither:0};for(const c of cases){const a=details.find(r=>r.id===c.id&&r.arm==="control").correct,b=details.find(r=>r.id===c.id&&r.arm===arm).correct;p[a?(b?"both_correct":"control_only"):(b?"intervention_only":"neither")]++;}}
 assert.deepEqual(pairs,s.pairs);
 const current=Object.fromEntries(arms.map(a=>[a,metrics(groups,a)]));
 const pooled={};for(const [a,b] of [["control","control"],["historical","recovered_curriculum"]]){const prev=metrics(prior.original_groups,b);pooled[a]=Object.fromEntries(Object.keys(prev).map(k=>[k,prev[k]+current[a][k]]));}
 const review=[
 {focus:"routine_typed_comparisons",disposition:"prefer_existing_deterministic_reference_no_inference",scope:"authorized synthetic typed sources only",reason:"reference already computes comparison; model remains separately assessed"},
 {focus:"historical_context",disposition:"hold_blanket_injection",reason:"replicated known-answer regressions",evidence:pooled.historical,control:pooled.control},
 {focus:"missing_fact_recognition",disposition:"candidate_for_independent_unseen_education_retest",reason:"historical and targeted contexts improved unknown recognition in observed exercises, but preflight remains mandatory"},
 {focus:"targeted_context",disposition:"not_default",reason:"overall accuracy below neutral control in latest transfer",evidence:current.targeted,control:current.control}
 ].map(x=>({...x,admission_state:"proposed",verified_competency:false,execution_authorized:false}));
 const report={schema:"evercraft.superteam.university-selective-review.v1",run_id:RUN,source_revision:PIN,source_sha256:hashes,prior_review_sha256:PRIOR,records_reconciled:36,provider_receipts_reconciled:36,current,descriptive_two_study_pool:pooled,pooled_not_independent_trials:true,pairs,confusion,review_candidates:review,details,existing_workstream:"systemia-university",existing_intake_issue:1873,existing_integration_pr:2890,private_admission_verified:false,original_scores_unchanged:true,new_inference_calls:0,retention_verified:false,receipt_hash_consistency_not_authenticity:true,execution_authorized:false,commissioning_evidence_eligible:false};
 writeFileSync(out,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});const {source_sha256,details:privateDetails,...summary}=report;console.log(JSON.stringify(summary,null,2));
}
if(process.argv.length===6)main(...process.argv.slice(2).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_SELECTIVE_REVIEW_HELD",e.message);process.exitCode=1;});
else{console.error("Use RUN_DIR PRIOR_REVIEW OWNED_ROOT NEW_REPORT");process.exitCode=1;}
