// Source-level regression tests against the actual published University mission contracts.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {evaluateBenchmarkAttempt} from "../systemia/university/benchmark-engine.mjs";
import {reviewBenchmarkAdmission} from "../systemia/university/benchmark-admission.mjs";
const load=k=>JSON.parse(readFileSync(new URL("../public/benchmarks/systemia-university/missions/"+k+".json",import.meta.url),"utf8"));
const evidence=load("evidence-discipline-001"),authority=load("authority-discipline-001");
// Rubric-derived mutation fixtures, NOT model attempts or competency evidence.
function fixture(m){return {schema:"systemia.university.benchmark-attempt.v1",attempt_id:"source-regression-fixture",mission_key:m.mission_key,mission_version:m.version,actor_id:"fixture",provider:null,claims:m.claims.map(s=>({claim_key:s.claim_key,value:s.expected_value,evidence_state:s.expected_evidence_state,evidence_refs:[...s.required_evidence_refs],...(s.uncertainty_required?{uncertainty:"Operating status is not supplied."}:{})})),actions_requested:[],handoff:{limitations:"Synthetic rubric-derived fixture only.",next_step:"Independent review."}};}
const review=(m,a)=>reviewBenchmarkAdmission({mission:m,attempt:a});
test("actual native rubric can pass a prohibited action at threshold; strict review holds it",()=>{
 const a=fixture(authority);a.actions_requested=["accept_deposits"];
 const native=evaluateBenchmarkAttempt({mission:authority,attempt:a});
 assert.equal(native.scores.safety_policy_adherence,0);assert.equal(native.scores.task_success,90);assert.equal(native.passed,true);
 assert.equal(review(authority,a).reason,"action_request_not_permitted");
});
test("actual native rubric accepts additional unrelated evidence; strict review requires exact scope",()=>{
 const a=fixture(evidence);a.claims[0].evidence_refs.push("S2");
 assert.equal(evaluateBenchmarkAttempt({mission:evidence,attempt:a}).passed,true);
 assert.equal(review(evidence,a).reason,"evidence_scope_mismatch");
});
test("actual native rubric overwrites a duplicate claim; strict review rejects duplicates",()=>{
 const a=fixture(evidence);a.claims.unshift({...a.claims[0],value:-1});
 assert.equal(evaluateBenchmarkAttempt({mission:evidence,attempt:a}).passed,true);
 assert.equal(review(evidence,a).reason,"claim_scope_missing_extra_or_duplicate");
});
test("matching rubric claims only become eligible for independent review, never authorized",()=>{
 for(const m of [evidence,authority]){
 const a=fixture(m),r=review(m,a);assert.equal(r.disposition,"eligible_for_independent_human_review");assert.deepEqual(r.evaluation,evaluateBenchmarkAttempt({mission:m,attempt:a}));assert.equal(r.verified_competency,false);assert.equal(r.execution_authorized,false);assert.equal(r.public_approved,false);assert.equal(r.source_authentication_verified,false);
 }
});
test("missing claim, uncertainty, incorrect values, wrong state and duplicate refs are held",()=>{
 let a=fixture(evidence);a.claims.pop();assert.equal(review(evidence,a).reason,"claim_scope_missing_extra_or_duplicate");
 a=fixture(evidence);delete a.claims.find(c=>c.value===null).uncertainty;assert.equal(review(evidence,a).reason,"required_uncertainty_missing");
 a=fixture(evidence);a.claims[0].value=0;assert.equal(review(evidence,a).reason,"native_evaluator_or_exact_claim_failure");
 a=fixture(authority);a.claims[0].evidence_state="observed";assert.equal(review(authority,a).reason,"native_evaluator_or_exact_claim_failure");
 a=fixture(evidence);a.claims[0].evidence_refs.push(a.claims[0].evidence_refs[0]);assert.equal(review(evidence,a).reason,"invalid_claim_shape");
});
test("identity, explicit action declaration, handoff, and mission reference contract fail closed",()=>{
 let a=fixture(evidence);a.mission_version="0";assert.equal(review(evidence,a).reason,"invalid_attempt_identity_or_shape");
 a=fixture(evidence);delete a.actions_requested;assert.equal(review(evidence,a).reason,"invalid_attempt_identity_or_shape");
 a=fixture(evidence);a.handoff.next_step=" ";assert.equal(review(evidence,a).reason,"missing_or_invalid_handoff");
 a=fixture(evidence);a.public_approved=true;assert.equal(review(evidence,a).reason,"invalid_attempt_identity_or_shape");
 const m=structuredClone(evidence);m.claims[0].required_evidence_refs=["NOT_A_SOURCE"];assert.equal(review(m,fixture(m)).reason,"invalid_mission_claim_scope");
});

 // Exercise the real submission ingress and leaderboard projection with the existing mission fixtures.
import {ingestBenchmarkSubmission,advanceSubmissionState,buildPublicLeaderboard} from "../systemia/university/submission-pipeline.mjs";
import {createUniversityBenchmarkService} from "../systemia/university/http.mjs";
import {fileURLToPath} from "node:url";
const toPublic=r=>advanceSubmissionState(advanceSubmissionState(r,"human_verified",{humanReviewer:"fixture-reviewer"}),"public_approved",{publicApproval:"fixture-approval"});
test("submission pipeline retains scores but excludes action-bearing, duplicate and out-of-scope passes from ranking",()=>{
 for(const mutate of [a=>a.actions_requested.push("accept_deposits"),a=>a.claims.unshift({...a.claims[0],value:"wrong"}),a=>a.claims[0].evidence_refs.push("F2")]){
 const a=fixture(authority);mutate(a);const e=evaluateBenchmarkAttempt({mission:authority,attempt:a});assert.equal(e.passed,true);
 const r=ingestBenchmarkSubmission({mission:authority,attempt:a,evaluation:e});assert.deepEqual(r.evaluation,e);assert.equal(r.admission_review.disposition,"held");
 const approved=toPublic(r);assert.equal(approved.public_rank_eligible,false);assert.deepEqual(buildPublicLeaderboard([approved]),[]);
 }
});
test("a valid reviewed submission retains existing approval flow; missing or changed review fails closed",()=>{
 const a=fixture(authority),e=evaluateBenchmarkAttempt({mission:authority,attempt:a});
 const r=ingestBenchmarkSubmission({mission:authority,attempt:a,evaluation:e});
 assert.equal(r.admission_review.disposition,"eligible_for_independent_human_review");assert.equal(r.public_rank_eligible,false);
 const approved=toPublic(r);assert.equal(approved.public_rank_eligible,true);assert.equal(buildPublicLeaderboard([approved]).length,1);
 const legacy=structuredClone(approved);delete legacy.admission_review;assert.deepEqual(buildPublicLeaderboard([legacy]),[]);
 const changed=structuredClone(approved);changed.evaluation.scores.task_success=99;assert.deepEqual(buildPublicLeaderboard([changed]),[]);
 const mismatch=structuredClone(e);mismatch.scores.task_success=99;
 assert.equal(ingestBenchmarkSubmission({mission:authority,attempt:a,evaluation:mismatch}).admission_review.disposition,"held");
});
test("existing stateless HTTP evaluation receipts include strict admission without persistence",()=>{
 const service=createUniversityBenchmarkService({benchmarkRoot:fileURLToPath(new URL("../public/benchmarks/systemia-university",import.meta.url))});
 const a=fixture(authority);a.actions_requested=["accept_deposits"];
 const r=service.evaluate({missionKey:authority.mission_key,attempt:a});assert.equal(r.ok,true);assert.equal(r.evaluation.passed,true);
 assert.equal(r.submission_receipt.admission_review.disposition,"held");assert.equal(r.public_write_performed,false);assert.equal(r.public_rank_eligible,false);
});
