import test from "node:test";
import assert from "node:assert/strict";
import {planExperiment,packetFor,controlledFetch,summarize,NOVEL,SEEDS} from "./superteam-benchmark-reliability.mjs";
import {CASES} from "./superteam-specialty-benchmark.mjs";
test("paired predeclared design covers both variants, seeds and disjoint questions",()=>{
 const p=planExperiment();assert.equal(p.length,192);
 assert.equal(new Set(p.map(x=>[x.seed,x.set,x.id,x.variant].join(":"))).size,192);
 assert.equal(NOVEL.length,24);assert.deepEqual(NOVEL.map(x=>x[0]).sort(),CASES.map(x=>x[0]).sort());
 assert.ok(NOVEL.every(n=>!CASES.some(c=>c[1]===n[1])));
 for(const row of p){const q=packetFor(row);assert.equal(q.execution_authorized,false);assert.equal(q.memory_retrieval_verified,false);}
});
test("local transport pins requested sampling controls and rejects other destinations",async()=>{
 let body;const f=controlledFetch(SEEDS[0],async(url,init)=>{body=JSON.parse(init.body);return {};});
 await f("http://127.0.0.1:11434/api/generate",{method:"POST",body:JSON.stringify({model:"fixture",prompt:"x",stream:false})});
 assert.deepEqual(body.options,{seed:101,temperature:0.2,num_predict:64});
 await assert.rejects(()=>f("https://example.com/api/generate",{}),/local_only/);
 assert.throws(()=>controlledFetch(3),/unapproved_seed/);
});
test("outcomes stay distinct; no best-case selection",()=>{
 assert.deepEqual(summarize([{set:"novel",variant:"v2",outcome:"strict_pass"},{set:"novel",variant:"v2",outcome:"grading_failure"},{set:"novel",variant:"v2",outcome:"inference_error"}]),{"novel:v2":{attempted:3,passed:1,grading_failures:1,inference_errors:1}});
});
