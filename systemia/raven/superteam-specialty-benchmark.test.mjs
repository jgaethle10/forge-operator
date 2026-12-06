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
