import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {rehearseSuperteam} from "./superteam-rehearsal.mjs";
const registry=JSON.parse(readFileSync(new URL("./superteam-recovery.json",import.meta.url),"utf8"));
test("all four named reconstruction lanes are represented without commissioning claims",async()=>{
 const r=await rehearseSuperteam({registry});
 assert.deepEqual(r.participants,["raven","talon","sable","mnemosyne"]);
 assert.equal(r.review_status,"completed");
 assert.equal(r.fixture_calls.length,4);
 assert.equal(r.fixture_calls.at(-1),"synthesis");
 assert.match(r.summary,/HOLD/);
 assert.equal(r.synthetic,true);
 assert.equal(r.commissioning_evidence_eligible,false);
 assert.equal(r.dna_runtime_verified,false);
 assert.equal(r.execution_authorized,false);
 assert.equal(r.external_provider_calls,0);
 assert.equal(Object.hasOwn(r,"raven_receipt"),false);
});
for(const role of ["talon","sable","mnemosyne"]) test(role+" failure blocks synthesis",async()=>{
 const r=await rehearseSuperteam({registry,scenario:role+"_unavailable"});
 assert.equal(r.review_status,"blocked");
 assert.deepEqual(r.missing_required_reviewers,[role]);
 assert.equal(r.fixture_calls.includes("synthesis"),false);
});
test("synthesis failure remains blocked",async()=>{
 const r=await rehearseSuperteam({registry,scenario:"synthesis_unavailable"});
 assert.equal(r.review_status,"blocked");assert.equal(r.summary,null);
});
test("missing inherited DNA blocks rehearsal",async()=>{
 const broken=structuredClone(registry);broken.agents.find(a=>a.id==="talon").required_dna=["sentinel"];
 await assert.rejects(()=>rehearseSuperteam({registry:broken}),/rehearsal_identity_or_dna_missing:talon/);
});
test("missing identity and unknown scenarios fail closed",async()=>{
 await assert.rejects(()=>rehearseSuperteam({registry:{agents:[]}}),/rehearsal_identity_or_dna_missing/);
 await assert.rejects(()=>rehearseSuperteam({registry,scenario:"live"}),/unsupported_rehearsal_scenario/);
});
