import test from "node:test";
import assert from "node:assert/strict";
import {buildQaAssignments,suiteCommand} from "./parallel-qa-proof.mjs";
const revision="a".repeat(40);
test("13 deterministic logical assignments with bounded workers",()=>{const a=buildQaAssignments({revision}),b=buildQaAssignments({revision});assert.deepEqual(a,b);assert.equal(a.assignments.length,13);assert.equal(a.physical_workers,3);assert.equal(new Set(a.assignments.map(x=>x.idempotency_key)).size,13);});
test("revision change changes assignment identity",()=>{assert.notEqual(buildQaAssignments({revision}).assignments[0].idempotency_key,buildQaAssignments({revision:"b".repeat(40)}).assignments[0].idempotency_key);});
test("arbitrary paths commands and duplicate suites rejected",()=>{for(const suites of [["../../secret"],["node --eval x"],["worksheet","worksheet"],[]])assert.throws(()=>buildQaAssignments({revision,suites,workers:1}));assert.throws(()=>suiteCommand("../anything"));});
test("concurrency bounded to four actual workers",()=>{for(const workers of [0,5,10000,2.5])assert.throws(()=>buildQaAssignments({revision,workers}));assert.throws(()=>buildQaAssignments({revision,suites:["worksheet"],workers:2}));});
test("fixed argv no shell or caller code",()=>{const c=suiteCommand("worksheet");assert.equal(c.file,process.execPath);assert.deepEqual(c.args.slice(0,2),["--test","--test-reporter=tap"]);assert.match(c.args[2],/systemia[\\/]insurance-property[\\/]worksheet\.test\.mjs$/);});
