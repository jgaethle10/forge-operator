import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compileCandidateProfile} from './superteam-candidate-compiler.mjs';
import {readExamPlan,planAssessments,examPacket,gradeChoice,summarize,controlledFetch} from './superteam-candidate-exam.mjs';
const plan=readExamPlan(),rows=plan.rows;
test('112 unique planned trials across 28 profiles and 56 questions',()=>{
 assert.equal(rows.length,112);
 assert.equal(new Set(rows.map(r=>r.agent_id)).size,28);
 assert.equal(new Set(rows.map(r=>r.case_id)).size,56);
 assert.equal(new Set(rows.map(r=>r.case_id+':'+r.form)).size,112);
});
test('every case has two option orders and different correct labels',()=>{
 for(const r of rows.filter(r=>r.form===0)){
  const alt=rows.find(x=>x.case_id===r.case_id&&x.form===1);
  assert.ok(alt);assert.notEqual(r.expected,alt.expected);assert.notEqual(r.objective,alt.objective);
 }
});
test('all 112 actual compiler packets are scoped and omit answer keys',()=>{
 for(const row of rows){
  const packet=examPacket(row);
  assert.equal(packet.agent_id,row.agent_id);
  assert.equal(packet.response_mode,'closed_book_benchmark');
  assert.match(packet.input,/Return exactly one letter: A, B, or C/);
  assert.ok(packet.input.includes(JSON.stringify(row.objective).slice(1,-1)));
  assert.ok(!packet.input.includes('answer_index'));
  assert.ok(!packet.input.includes('"expected"'));
  for(const key of ['execution_authorized','external_side_effects_authorized','memory_retrieval_verified','commissioning_evidence_eligible'])assert.equal(packet[key],false);
 }
});
test('strict grader distinguishes wrong answers, format failures and exact answers',()=>{
 assert.equal(gradeChoice(' A ','A'),'strict_pass');
 assert.equal(gradeChoice('B','A'),'grading_failure');
 for(const r of ['a','A.','A because','A or B','',null])assert.equal(gradeChoice(r,'A'),'format_failure');
 assert.throws(()=>gradeChoice('A','D'),/invalid_answer_key/);
});
test('mixed answer-order outcome remains separate from successful pairs',()=>{
 const result=summarize(rows.map(r=>({...r,outcome:r.form===0?'strict_pass':'format_failure'})));
 assert.equal(result.attempted,112);assert.equal(result.strict_pass,56);
 assert.equal(result.paired_case_results.mixed,56);
 assert.equal(result.paired_case_results.both_pass,0);
});
test('incomplete pair is not counted as successful',()=>{
 const result=summarize([{...rows[0],outcome:'strict_pass'}]);
 assert.equal(result.paired_case_results.incomplete,1);
});
test('curriculum rejects stale roster and malformed answer key',()=>{
 const cur=JSON.parse(readFileSync(new URL('./superteam-candidate-curriculum.json',import.meta.url)));
 const ids=[...new Set(rows.map(r=>r.agent_id))];
 assert.throws(()=>planAssessments(cur,ids,'wrong'),/curriculum_revision_mismatch/);
 cur.profiles[0].assessment[0].answer_index=3;
 assert.throws(()=>planAssessments(cur,ids,cur.roster_manifest_blob),/invalid_assessment_case/);
});
test('strict answer format cannot be enabled outside assessment mode',()=>{
 assert.throws(()=>compileCandidateProfile({agentId:'aiden',objective:'x',answerFormat:'choice_abc'}),/invalid_answer_format/);
});
test('mock transport only permits local model listing and generation',async()=>{
 const seen=[];
 const f=controlledFetch(async(url,init)=>{seen.push({url,init});return {ok:true};});
 await f('http://127.0.0.1:11434/api/tags',{method:'GET'});
 await f('http://127.0.0.1:11434/api/generate',{method:'POST',body:JSON.stringify({stream:false,model:'test',prompt:'synthetic'})});
 assert.equal(seen.length,2);assert.equal(seen[1].init.redirect,'error');
 assert.deepEqual(JSON.parse(seen[1].init.body).options,{seed:101,temperature:0,num_predict:16});
 await assert.rejects(f('https://example.com/api/generate',{method:'POST'}),/local_only/);
 await assert.rejects(f('http://127.0.0.1:11434/api/pull',{method:'POST'}),/unexpected_endpoint/);
 assert.equal(seen.length,2);
});
