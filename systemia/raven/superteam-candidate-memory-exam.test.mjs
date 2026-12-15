import test from 'node:test';
import assert from 'node:assert/strict';
import {readMemoryPlan,createFixtureCorpus,memoryPacket,summarizeMemory,memoryFetch} from './superteam-candidate-memory-exam.mjs';
import {compileCandidateProfile} from './superteam-candidate-compiler.mjs';
const plan=readMemoryPlan();
test('72 trials, 24 matched triplets, 6 agents and 3 arms',()=>{
 assert.equal(plan.length,72);assert.equal(new Set(plan.map(r=>r.id)).size,72);assert.equal(new Set(plan.map(r=>r.agent_id)).size,6);
 for(const r of plan.filter(r=>r.arm==='relevant_context')){
  const pair=plan.filter(x=>x.case_id===r.case_id&&x.form===r.form);
  assert.equal(pair.length,3);assert.ok(pair.every(x=>x.objective===r.objective&&x.seed===r.seed));assert.ok(pair.filter(x=>x.arm!=='relevant_context').every(x=>x.expected!==r.expected));
 }
});
test('real disposable Fabric supplies scoped evidence for every treatment packet',t=>{
 const corpus=createFixtureCorpus();t.after(corpus.close);
 for(const r of plan){
  const {draft,retrieval}=memoryPacket(r,corpus);
  assert.match(draft.input,/Return exactly one letter/);assert.equal(draft.response_mode,'context_assessment');
  assert.equal(draft.execution_authorized,false);assert.equal(draft.commissioning_evidence_eligible,false);
  assert.ok(!draft.input.includes('"expected"'));assert.ok(!draft.input.includes('target_answer'));
  if(r.arm==='no_context'){assert.equal(retrieval,null);assert.ok(draft.input.endsWith('"context":[]}'));}
  else{assert.equal(retrieval.record_count,r.kind==='recall'?1:2);assert.equal(retrieval.conflict_warning_count,r.kind==='recall'?0:2);assert.ok(retrieval.metadata.every(m=>m.namespace.endsWith(r.arm==='relevant_context'?'-target':'-distractor')));}
 }
});
test('closed-book isolation remains enforced and assessment contract is explicit',()=>{
 const req={agentId:'leiland',objective:'Synthetic question',memoryRecords:[{source_ref:'fixture:a',text:'Synthetic record'}]};
 assert.throws(()=>compileCandidateProfile({...req,responseMode:'closed_book_benchmark'}),/benchmark_context_not_allowed/);
 assert.throws(()=>compileCandidateProfile({...req,responseMode:'context_assessment'}),/invalid_answer_format/);
 const p=compileCandidateProfile({...req,responseMode:'context_assessment',answerFormat:'choice_abc'});assert.ok(p.input.includes('Synthetic record'));assert.equal(p.memory_retrieval_verified,false);
});
test('scoring distinguishes target selection from justified uncertainty',()=>{
 const results=plan.map(r=>({...r,response:r.expected,outcome:'strict_pass'}));
 const s=summarizeMemory(plan,results);assert.equal(s.all_correct_triplets,24);
 assert.equal(s.by_arm.relevant_context.target_selected,24);assert.equal(s.by_arm.no_context.target_selected,0);assert.equal(s.by_arm.irrelevant_context.target_selected,0);
 assert.equal(summarizeMemory(plan,results.slice(1)).complete_triplets,23);
 assert.throws(()=>summarizeMemory(plan,[results[0],results[0]]),/invalid_result/);
});
test('transport rejects external origins and preserves generation controls',async()=>{
 const seen=[];const f=memoryFetch(202,async(url,init)=>{seen.push(init);return {ok:true};});
 await f('http://127.0.0.1:11434/api/generate',{method:'POST',body:JSON.stringify({stream:false,model:'test',prompt:'fixture'})});
 assert.deepEqual(JSON.parse(seen[0].body).options,{seed:202,temperature:0,num_predict:16});
 await assert.rejects(f('https://example.com/api/generate',{method:'POST'}),/local_only/);
 assert.throws(()=>memoryFetch(999),/invalid_seed/);assert.equal(seen.length,1);
});
