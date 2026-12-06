import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {planFullTeamRehearsal,rehearseFullTeam} from "./superteam-full-rehearsal.mjs";
const registry=JSON.parse(readFileSync(new URL("./superteam-recovery.json",import.meta.url),"utf8"));
test("full roster accounted for once, bounded groups, no identity invention",()=>{
 const p=planFullTeamRehearsal(registry);
 assert.equal(p.participants.length,26);assert.equal(new Set(p.participants).size,26);
 assert.equal(p.groups.length,3);assert.ok(p.groups.every(g=>g.roles.length===8));
 assert.equal(p.groups.flatMap(g=>g.roles).length,24);
 assert.ok(p.groups.flatMap(g=>g.roles).find(r=>r.reviewer_id==="tempo").formal_role_pending);
 assert.equal(p.execution_authorized,false);
});
test("all 24 specialist fixtures and three Raven syntheses complete",async()=>{
 const r=await rehearseFullTeam({registry});
 assert.equal(r.review_status,"completed");assert.equal(r.fixture_calls.length,27);
 assert.equal(new Set(r.fixture_calls.filter(x=>x.identity!=="raven").map(x=>x.identity)).size,24);
 assert.equal(r.external_provider_calls,0);assert.equal(r.commissioning_evidence_eligible,false);
 assert.ok(r.groups.every(g=>g.synthesis_completed));
});
for(const id of registry.agents.map(a=>a.id))test("failure of "+id+" blocks full team completion",async()=>{
 const r=await rehearseFullTeam({registry,unavailable:[id]});
 assert.equal(r.review_status,"blocked");assert.ok(r.missing_participants.includes(id));
 if(id==="systemia")assert.equal(r.fixture_calls.length,0);
});
test("missing DNA or roster member rejects before review",()=>{
 const r=structuredClone(registry);r.agents[0].required_dna=["sentinel"];
 assert.throws(()=>planFullTeamRehearsal(r),/missing_dna/);
 r.agents.pop();assert.throws(()=>planFullTeamRehearsal(r),/roster_mismatch/);
});
test("invalid failure fixture rejects",async()=>{await assert.rejects(()=>rehearseFullTeam({registry,unavailable:["unknown"]}),/invalid_failure_fixture/);});
