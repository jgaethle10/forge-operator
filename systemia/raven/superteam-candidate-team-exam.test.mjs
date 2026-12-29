import test from 'node:test';
import assert from 'node:assert/strict';
import {readTeamPlan,teamPacket,voteSummary,seedFetch} from './superteam-candidate-team-exam.mjs';
const plan=readTeamPlan();
const simulated=(f)=>plan.map(r=>({...r,outcome:'responded',response:f(r)}));
test('96 unique trials, two equally sized arms, 8 cases and 2 answer orders',()=>{
 assert.equal(plan.length,96);
 assert.equal(new Set(plan.map(r=>[r.case_id,r.form,r.arm,r.slot].join(':'))).size,96);
 assert.equal(new Set(plan.map(r=>r.case_id)).size,8);
 for(const arm of ['specialists','raven_ensemble'])assert.equal(plan.filter(r=>r.arm===arm).length,48);
});
test('slot seed and question matched, specialist and homogeneous arms distinct',()=>{
 for(const p of plan.filter(r=>r.arm==='specialists')){
  const q=plan.find(r=>r.arm==='raven_ensemble'&&r.case_id===p.case_id&&r.form===p.form&&r.slot===p.slot);
  assert.ok(q);assert.equal(q.seed,p.seed);assert.equal(q.objective,p.objective);assert.equal(q.agent_id,'raven');
 }
 assert.equal(new Set(plan.filter(r=>r.arm==='specialists').map(r=>r.agent_id)).size,17);
 for(const id of ['kaidance','hudson','aiden','kennedy','leiland','anniston'])assert.ok(plan.some(r=>r.agent_id===id));
});
test('all actual candidate packets omit answer fields and deny authority',()=>{
 for(const row of plan){
  const packet=teamPacket(row);assert.equal(packet.agent_id,row.agent_id);assert.match(packet.input,/Return exactly one letter/);
  assert.ok(!packet.input.includes('"expected"'));assert.ok(!packet.input.includes('answer_index'));
  for(const k of ['execution_authorized','external_side_effects_authorized','memory_retrieval_verified','commissioning_evidence_eligible'])assert.equal(packet[k],false);
 }
});
test('paired scoring distinguishes improvement and regression',()=>{
 const win=voteSummary(plan,simulated(r=>r.arm==='specialists'?r.expected:'ABC'[('ABC'.indexOf(r.expected)+1)%3]));
 assert.equal(win.paired.specialists_only_correct,16);assert.equal(win.paired.raven_only_correct,0);
 const lose=voteSummary(plan,simulated(r=>r.arm==='raven_ensemble'?r.expected:'ABC'[('ABC'.indexOf(r.expected)+1)%3]));
 assert.equal(lose.paired.raven_only_correct,16);
});
test('three-way disagreement, invalid format and inference errors do not become votes',()=>{
 const results=simulated(r=>'ABC'[r.slot]);
 assert.equal(voteSummary(plan,results).by_arm.specialists.abstain,16);
 for(const r of results){if(r.slot===0)r.response='A because';if(r.slot===1)r.outcome='inference_error';}
 const s=voteSummary(plan,results);assert.equal(s.by_arm.specialists.abstain,16);
 assert.equal(s.decisions[0].invalid,1);assert.equal(s.decisions[0].errors,1);
});
test('missing slot cannot be counted as a successful completed decision',()=>{
 const s=voteSummary(plan,simulated(r=>r.expected).slice(1));
 assert.equal(s.paired.incomplete,1);assert.equal(s.observed_calls,95);
});
test('duplicate and mismatched result identities rejected',()=>{
 const results=simulated(r=>r.expected);assert.throws(()=>voteSummary(plan,[results[0],results[0]]),/invalid_result_binding/);
 assert.throws(()=>voteSummary(plan,[{...results[0],agent_id:'unknown'}]),/invalid_result_binding/);
 assert.throws(()=>voteSummary(plan,[{...results[0],seed:999}]),/invalid_result_binding/);
});
test('transport preserves loopback and fixed generation settings',async()=>{
 const seen=[];const f=seedFetch(202,async(url,init)=>{seen.push({url,init});return {ok:true};});
 await f('http://127.0.0.1:11434/api/generate',{method:'POST',body:JSON.stringify({stream:false,model:'test',prompt:'synthetic'})});
 assert.deepEqual(JSON.parse(seen[0].init.body).options,{seed:202,temperature:0.2,num_predict:16});
 assert.equal(seen[0].init.redirect,'error');
 await assert.rejects(f('https://example.com/api/generate',{method:'POST'}),/local_only/);
 await assert.rejects(f('http://127.0.0.1:11434/api/pull',{method:'POST'}),/unexpected_endpoint/);
 assert.throws(()=>seedFetch(999),/invalid_seed/);
 assert.equal(seen.length,1);
});
