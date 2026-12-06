import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const load=n=>JSON.parse(readFileSync(new URL(n,import.meta.url),"utf8"));
const r=load("./superteam-recovery.json"),d=load("./superteam-modern-profiles.json");
test("one modern profile per tracked identity",()=>{
 assert.equal(d.profiles.length,26);
 assert.deepEqual(d.profiles.map(p=>p.agent_id).sort(),r.agents.map(a=>a.id).sort());
 assert.equal(new Set(d.profiles.map(p=>p.mandate)).size,26);
});
test("every profile has both inherited DNA requirements and remains uncommissioned",()=>{
 for(const p of d.profiles){assert.deepEqual(p.required_dna,["sentinel","juniper"]);assert.equal(p.execution_authorized,false);assert.equal(p.identity_binding_verified,false);assert.equal(p.definition_origin,"modern_reconstruction_2026-12-06");assert.ok(p.mandate);}
});
test("historical uncertainties survive modern commissioning drafts",()=>{
 for(const id of ["tempo","lattice"])assert.match(d.profiles.find(p=>p.agent_id===id).mandate,/historical formal title remains unknown/);
 assert.equal(r.reconstruction_policy.live_execution_authorized,false);
 assert.ok(d.common_instructions.some(s=>s.startsWith("Sentinel:")));
 assert.ok(d.common_instructions.some(s=>s.startsWith("Juniper:")));
});
