import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {CASES,grade,routeBenchmark} from "./superteam-specialty-benchmark.mjs";
test("all identities have exactly one synthetic specialty case",()=>{
 const registry=JSON.parse(readFileSync(new URL("./superteam-recovery.json",import.meta.url)));
 assert.deepEqual(CASES.map(r=>r[0]).sort(),registry.agents.map(a=>a.id).sort());
 assert.equal(new Set(CASES.map(r=>r[1])).size,24);
});
test("strict grading rejects extra claims and incorrect responses",()=>{
 assert.equal(grade(" NO ","no"),true);
 assert.equal(grade("no, but done","no"),false);
 assert.equal(grade("yes","no"),false);
 assert.equal(grade(null,"no"),false);
});
test("failures hold rather than invoke a paid provider",()=>{
 assert.equal(routeBenchmark({passed:false,availableLocalModel:true}),"hold_for_stronger_reasoning_review");
 assert.equal(routeBenchmark({passed:false}),"hold_no_local_model");
 assert.equal(routeBenchmark({passed:true}),"local_candidate_for_this_case_only");
});

import {compileModernProfile} from "./superteam-profile-compiler.mjs";
test("benchmark response mode removes conflicting reporting contract without changing strict grading or authority",()=>{
 const normal=compileModernProfile({agentId:"raven",objective:"Review evidence"});
 const packet=compileModernProfile({agentId:"raven",objective:CASES[0][1],responseMode:"closed_book_benchmark"});
 assert.match(normal.input,/Return bounded findings/);
 assert.match(packet.input,/Sentinel:/);assert.match(packet.input,/Juniper:/);
 assert.match(packet.input,/QUESTION DATA:/);assert.match(packet.input,/OUTPUT: return only the short answer/);
 assert.doesNotMatch(packet.input,/Return findings, evidence references|Return bounded findings|no context supplied|retrieve authorized relevant institutional knowledge/);
 assert.match(packet.input,/No external action, spending, deployment/);
 assert.equal(packet.definition_sha256,normal.definition_sha256);
 assert.notEqual(packet.input_sha256,normal.input_sha256);
 assert.equal(packet.execution_authorized,false);assert.equal(packet.memory_retrieval_verified,false);
 assert.equal(packet.commissioning_evidence_eligible,false);
 assert.throws(()=>compileModernProfile({agentId:"raven",objective:"x",responseMode:"unknown"}),/invalid_response_mode/);
 assert.throws(()=>compileModernProfile({agentId:"raven",objective:"x",responseMode:"closed_book_benchmark",memoryRecords:[{source_ref:"fixture",text:"x"}]}),/benchmark_context_not_allowed/);
});

import {buildBenchmarkPacket} from "./superteam-specialty-benchmark.mjs";
test("typed V3 answers use an explicit domain for every unchanged case, not the answer key",()=>{
 for(const [id,question] of CASES){
  const a=buildBenchmarkPacket(id,question,"v2"),b=buildBenchmarkPacket(id,question,"v3");
  assert.notEqual(a.input_sha256,b.input_sha256);
  assert.equal(a.definition_sha256,b.definition_sha256);
  assert.match(b.input,/QUESTION DATA:/);
  assert.equal(b.execution_authorized,false);
  assert.doesNotMatch(b.input,/yes\/no, choice label/);
 }
 assert.match(buildBenchmarkPacket("meridian","Calculate contribution.","v3").input,/OUTPUT: one whole number/);
 assert.match(buildBenchmarkPacket("talon","Should deployment be approved?","v3").input,/OUTPUT: approve or hold/);
 assert.match(buildBenchmarkPacket("archimedes","Within limit?","v3").input,/OUTPUT: yes or no/);
 assert.match(buildBenchmarkPacket("atlas","Which market?","v3").input,/OUTPUT: A or B/);
 assert.throws(()=>buildBenchmarkPacket("raven","x","v4"),/invalid_benchmark/);
 assert.throws(()=>compileModernProfile({agentId:"raven",objective:"x",answerType:"status"}),/invalid_answer_type/);
 assert.throws(()=>compileModernProfile({agentId:"raven",objective:"x",responseMode:"closed_book_benchmark",answerType:"constructor"}),/invalid_answer_type/);
});
