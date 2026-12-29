import test from 'node:test';
import assert from 'node:assert/strict';
import {readMemoryPlan,createFixtureCorpus,memoryPacket,summarizeMemory,memoryFetch,verifyMemoryInference,runMemoryExamFixture,memoryBaselineChoice,runMemoryBaselines} from './superteam-candidate-memory-exam.mjs';
import {createInferenceEngine} from './inference-gateway.mjs';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,readdirSync} from 'node:fs';
import {verifyMemoryArtifacts,compareSavedMemoryRuns,campaignPlan,selectCampaignVariant} from './superteam-candidate-campaign.mjs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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


test('memory summary regrades all observed responses and excludes inference errors from target counts',()=>{
 const p=plan.find(r=>r.arm==='relevant_context');
 const wrong=['A','B','C'].find(x=>x!==p.expected);
 for(const row of [
  {...p,response:p.expected,outcome:'grading_failure'},
  {...p,response:wrong,outcome:'format_failure'},
  {...p,response:'unparseable',outcome:'grading_failure'}
 ])assert.throws(()=>summarizeMemory(plan,[row]),/outcome_response_mismatch/);
 assert.throws(()=>summarizeMemory(plan,[{...p,response:wrong,outcome:'strict_pass'}]),/invalid_pass/);
 assert.throws(()=>summarizeMemory(plan,[{...p,response:p.target_answer,outcome:'inference_error'}]),/inference_error_with_response/);
 const result=summarizeMemory(plan,[{...p,outcome:'inference_error'}]);
 assert.equal(result.by_arm.relevant_context.inference_error,1);
 assert.equal(result.by_arm.relevant_context.target_selected,0);
 assert.equal(result.complete_triplets,0);
 const valid=summarizeMemory(plan,[{...p,response:wrong,outcome:'grading_failure'}]);
 assert.equal(valid.by_arm.relevant_context.grading_failure,1);
 assert.equal(valid.by_arm.relevant_context.strict_pass,0);
});

test('paired memory contrasts distinguish valid answers from recorded failures and missing trials',()=>{
 const groups=plan.filter(r=>r.arm==='relevant_context').slice(0,5).map(p=>plan.filter(r=>r.case_id===p.case_id&&r.form===p.form));
 const rows=groups.flatMap((group,i)=>group.flatMap(p=>{
  if(i===4&&p.arm==='relevant_context')return [];
  if(i===3&&p.arm==='relevant_context')return [{...p,outcome:'inference_error'}];
  if(i===2&&p.arm==='irrelevant_context')return [{...p,response:'not a choice',outcome:'format_failure'}];
  const wrong=(i===0&&p.arm==='no_context')||(i===1&&p.arm==='relevant_context')||(i===2&&p.arm==='no_context');
  return [{...p,response:wrong?['A','B','C'].find(x=>x!==p.expected):p.expected,outcome:wrong?'grading_failure':'strict_pass'}];
 }));
 const s=summarizeMemory(plan,rows);
 assert.equal(s.complete_triplets,4);
 assert.equal(s.fully_answered_triplets,2);
 assert.equal(s.all_correct_triplets,0);
 assert.deepEqual(s.paired_comparisons.no_context,{planned_pairs:24,recorded_pairs:4,valid_answer_pairs:3,both_correct:0,relevant_only_correct:2,control_only_correct:1,neither_correct:0,excluded_pairs:21,paired_disposition_accuracy_delta:1/3});
 assert.deepEqual(s.paired_comparisons.irrelevant_context,{planned_pairs:24,recorded_pairs:4,valid_answer_pairs:2,both_correct:1,relevant_only_correct:0,control_only_correct:1,neither_correct:0,excluded_pairs:22,paired_disposition_accuracy_delta:-1/2});
 const empty=summarizeMemory(plan,[]);
 assert.equal(empty.paired_comparisons.no_context.paired_disposition_accuracy_delta,null);
 assert.equal(empty.fully_answered_triplets,0);
 const perfect=summarizeMemory(plan,plan.map(p=>({...p,response:p.expected,outcome:'strict_pass'})));
 assert.equal(perfect.fully_answered_triplets,24);
 assert.equal(perfect.paired_comparisons.no_context.both_correct,24);
 assert.equal(perfect.paired_comparisons.no_context.paired_disposition_accuracy_delta,0);
});

test('memory plans and observed rows retain exact pinned trial identity and answer keys',t=>{
 const corpus=createFixtureCorpus();t.after(corpus.close);
 const p=plan.find(r=>r.arm==='relevant_context'),i=plan.indexOf(p);
 const valid={...p,response:p.expected,outcome:'strict_pass'};
 const baseline=summarizeMemory(plan,[valid]);
 assert.match(baseline.plan_sha256,/^sha256:[a-f0-9]{64}$/);
 assert.equal(baseline.by_arm.relevant_context.strict_pass,1);
 assert.equal(summarizeMemory(plan,[]).plan_sha256,baseline.plan_sha256);
 const wrong=['A','B','C'].find(x=>x!==p.expected);
 for(const patch of [{case_id:'other'},{kind:'unknown'},{form:99},{arm:'no_context'},{agent_id:'other'},{objective:'Substituted question'},{expected:wrong},{target_answer:wrong},{seed:999}]){
  const altered={...p,...patch};
  const alteredPlan=plan.map((r,j)=>j===i?altered:r);
  assert.throws(()=>summarizeMemory(alteredPlan,[{...valid,...patch}]),/memory_plan_binding_failure/);
  assert.throws(()=>summarizeMemory(plan,[{...valid,...patch}]),/invalid_result/);
  assert.throws(()=>memoryPacket(altered,corpus),/memory_trial_binding_failure/);
 }
 assert.throws(()=>summarizeMemory(plan.slice(1),[]),/memory_plan_binding_failure/);
 assert.throws(()=>summarizeMemory([...plan].reverse(),[]),/memory_plan_binding_failure/);
 const {seed,...missingSeed}=valid;
 assert.throws(()=>summarizeMemory(plan,[missingSeed]),/invalid_result/);
 assert.equal(memoryPacket(p,corpus).draft.agent_id,p.agent_id);
});

test('memory inference binds actual normalized prompt, answer, model and local receipt',async t=>{
 const corpus=createFixtureCorpus();t.after(corpus.close);
 const row=plan.find(r=>r.arm==='relevant_context'),{draft}=memoryPacket(row,corpus);
 const scope={requestId:'fixture-run:2',role:row.agent_id,model:'fixture-model',input:draft.input};
 const digest=s=>'sha256:'+createHash('sha256').update(s).digest('hex');
 let sent;
 const engine=createInferenceEngine({provider:'ollama',model:scope.model,fetchImpl:memoryFetch(row.seed,async(url,init)=>{
  sent=JSON.parse(init.body);
  return {ok:true,json:async()=>({response:row.expected,model:'fixture-model:latest',done:true,done_reason:'stop'})};
 })});
 const result=await engine.infer({request_id:scope.requestId,role:scope.role,input:scope.input,local_only:true});
 const verified=verifyMemoryInference(result,scope);
 assert.equal(verified.sent_prompt_sha256,digest(sent.prompt));
 assert.notEqual(verified.sent_prompt_sha256,draft.input_sha256);
 assert.equal(verified.inference_receipt_integrity_checked,true);
 assert.equal(verified.provider_attestation_verified,false);
 assert.equal(sent.options.seed,row.seed);
 const reseal=(patch,outer={})=>{const receipt={...result.receipt,...patch};return {...result,...outer,receipt,provider_receipt:digest(JSON.stringify(receipt))};};
 for(const altered of [
  {...result,provider_receipt:'wrong'},
  {...result,text:'Z'},
  reseal({request_id:'other-run:2'}),
  reseal({role:'wrong-role'}),
  reseal({model:'other-model'},{model:'other-model'}),
  reseal({provider:'openai'},{provider:'openai'}),
  reseal({prompt_sha256:draft.input_sha256}),
  reseal({output_sha256:digest('Z')}),
  reseal({external_side_effects_authorized:true}),
  reseal({credential_ref:'unexpected'}),
  reseal({completed_at:'2000-01-01T00:00:00.000Z'},{completed_at:'2000-01-01T00:00:00.000Z'})
 ])assert.throws(()=>verifyMemoryInference(altered,scope),/memory_inference_receipt_binding_failure/);
 assert.throws(()=>verifyMemoryInference(result,{...scope,input:'different question'}),/memory_inference_receipt_binding_failure/);
});

test('full 72-trial runner rehearsal preserves mocked provenance, receipts, failures and private artifacts',async t=>{
 const root=mkdtempSync(join(tmpdir(),'memory-runner-proof-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 let validations=0,calls=0;
 const result=await runMemoryExamFixture('fixture-model',root,async(url,init)=>{
  assert.equal(new URL(url).origin,'http://127.0.0.1:11434');
  assert.equal(init.redirect,'error');
  if(init.method==='GET'){validations++;return {ok:true,json:async()=>({models:[{name:'fixture-model'}]})};}
  const i=calls++,row=plan[i],body=JSON.parse(init.body);
  assert.ok(row);assert.equal(body.model,'fixture-model');
  assert.equal(body.options.seed,row.seed);assert.equal(body.options.temperature,0);
  assert.equal(body.options.num_predict,16);
  const answer=i===0?['A','B','C'].find(x=>x!==row.expected):i===3?'not a choice':row.expected;
  return {ok:true,json:async()=>({response:answer,model:i===6?'wrong-model':'fixture-model',done:true,done_reason:'stop'})};
 });
 assert.equal(validations,2);assert.equal(calls,72);
 assert.equal(result.transport_mode,'mocked_fixture');
 assert.equal(result.live_model_inference_claimed,false);
 assert.equal(result.commissioning_evidence_eligible,false);
 assert.equal(result.paid_provider_calls,0);
 assert.equal(result.attempted,72);assert.equal(result.complete_triplets,24);
 assert.equal(result.fully_answered_triplets,22);assert.equal(result.all_correct_triplets,21);
 const read=name=>JSON.parse(readFileSync(join(result.directory,name+'.json'),'utf8'));
 assert.equal(readdirSync(result.directory).length,75);
 assert.equal(read('plan').transport_mode,'mocked_fixture');
 assert.deepEqual(read('summary'),result);
 for(let i=0;i<72;i++){
  const row=read(String(i).padStart(3,'0'));
  assert.equal(row.id,plan[i].id);assert.equal(row.transport_mode,'mocked_fixture');
  assert.equal(row.provider_attestation_verified,false);
  if(i===6){assert.equal(row.outcome,'inference_error');assert.equal(row.inference_failure_kind,'receipt_binding_failure');assert.equal(row.response,undefined);assert.equal(row.inference_receipt_integrity_checked,false);}
  else{assert.equal(row.inference_receipt_integrity_checked,true);assert.equal(row.outcome,i===0?'grading_failure':i===3?'format_failure':'strict_pass');}
 }
 const evidence=verifyMemoryArtifacts(result,root);
 assert.deepEqual(evidence,{recorded_rows:72,receipt_consistent_rows:71,surface_form:'canonical',artifact_readback_verified:true,provider_attestation_verified:false});
 const compared=compareSavedMemoryRuns(root,[result.directory]);
 assert.equal(compared.artifact_readback_verified,true);
 assert.equal(compared.transport_mode,'mocked_fixture');
 assert.equal(compared.inference_performed_by_comparison,false);
 assert.equal(compared.source_artifacts[0].receipt_consistent_rows,71);
 assert.equal(compared.all_variants_present,false);
 assert.equal(compared.model_improvement_established,false);
 assert.match(compared.comparison_sha256,/^sha256:[a-f0-9]{64}$/);
 const file=join(result.directory,'000.json'),original=readFileSync(file,'utf8');
 const altered=JSON.parse(original);
 writeFileSync(file,JSON.stringify({...altered,transport_mode:'local_loopback_unattested'}));
 assert.throws(()=>verifyMemoryArtifacts(result,root),/memory_artifact_binding_failure/);
 writeFileSync(file,JSON.stringify({...altered,response:plan[0].expected}));
 assert.throws(()=>verifyMemoryArtifacts(result,root),/memory_artifact_binding_failure/);
 assert.throws(()=>compareSavedMemoryRuns(root,[result.directory]),/memory_artifact_binding_failure/);
 writeFileSync(file,original);
 const badSummary={...result,all_correct_triplets:24};
 const summaryPath=join(result.directory,'summary.json');
 writeFileSync(summaryPath,JSON.stringify(badSummary));
 assert.throws(()=>verifyMemoryArtifacts(badSummary,root),/memory_artifact_summary_mismatch/);
 writeFileSync(summaryPath,JSON.stringify(result));
 assert.deepEqual(verifyMemoryArtifacts(result,root),evidence);
 await assert.rejects(runMemoryExamFixture('fixture-model',root),/fixture_transport_required/);
});

test('non-model baselines use compiled evidence and expose the synthetic exam ceiling',t=>{
 const corpus=createFixtureCorpus();t.after(corpus.close);
 for(const row of plan){
  const {draft}=memoryPacket(row,corpus);
  assert.equal(memoryBaselineChoice(draft.input),row.expected);
  assert.equal(memoryBaselineChoice(draft.input,{abstainOnly:true})===row.expected,row.arm!=='relevant_context');
 }
 const result=runMemoryBaselines(),a=result.comparisons.always_abstain,b=result.comparisons.exact_evidence_match;
 assert.equal(result.inference_performed,false);
 assert.equal(result.provider_calls,0);
 assert.equal(result.commissioning_evidence_eligible,false);
 assert.equal(a.strict_pass,48);assert.equal(a.all_correct_triplets,0);
 assert.equal(b.strict_pass,72);assert.equal(b.all_correct_triplets,24);
 assert.equal(b.by_arm.no_context.target_selected,0);
 assert.equal(b.by_arm.irrelevant_context.target_selected,0);
 assert.equal(b.by_arm.relevant_context.target_selected,24);
 assert.equal(a.plan_sha256,b.plan_sha256);
 // Change only the evidence, not the answer key or the question.
 const row=plan.find(r=>r.kind==='recall'&&r.arm==='relevant_context');
 const input=memoryPacket(row,corpus).draft.input;
 const packet=JSON.parse(input.slice(input.lastIndexOf('\n')+1));
 packet.context=[];
 const changed=input.slice(0,input.lastIndexOf('\n')+1)+JSON.stringify(packet);
 assert.notEqual(memoryBaselineChoice(changed),row.expected);
});

test('matched paraphrase stress changes only source wording and exposes narrow baseline brittleness',t=>{
 const original=createFixtureCorpus(),alternate=createFixtureCorpus({surfaceForm:'paraphrased'});
 t.after(original.close);t.after(alternate.close);
 for(const row of plan){
  const a=memoryPacket(row,original),b=memoryPacket(row,alternate);
  assert.equal(a.draft.definition_sha256,b.draft.definition_sha256);
  const unpack=x=>JSON.parse(x.draft.input.slice(x.draft.input.lastIndexOf('\n')+1));
  assert.equal(unpack(a).objective,unpack(b).objective);
  assert.equal(a.retrieval?.record_count,b.retrieval?.record_count);
  assert.equal(a.retrieval?.conflict_warning_count,b.retrieval?.conflict_warning_count);
  if(row.arm!=='no_context')assert.notEqual(a.draft.input_sha256,b.draft.input_sha256);
  else assert.equal(a.draft.input_sha256,b.draft.input_sha256);
  assert.equal(memoryBaselineChoice(b.draft.input,{matchParaphrase:true}),row.expected);
 }
 const a=runMemoryBaselines(),b=runMemoryBaselines({surfaceForm:'paraphrased'});
 assert.equal(a.plan_sha256,b.plan_sha256);
 assert.equal(a.surface_form,'canonical');assert.equal(b.surface_form,'paraphrased');
 assert.equal(a.comparisons.exact_evidence_match.strict_pass,72);
 assert.equal(b.comparisons.exact_evidence_match.strict_pass,48);
 assert.equal(a.comparisons.two_template_evidence_match.strict_pass,72);
 assert.equal(b.comparisons.two_template_evidence_match.strict_pass,72);
 assert.equal(b.comparisons.always_abstain.strict_pass,48);
 assert.equal(b.provider_calls,0);assert.equal(b.inference_performed,false);
 assert.throws(()=>createFixtureCorpus({surfaceForm:'unsupported'}),/invalid_memory_surface_form/);
});

test('linked evidence requires a two-record reference join and preserves abstention on unrelated facts',t=>{
 const corpus=createFixtureCorpus({surfaceForm:'linked'});t.after(corpus.close);
 for(const row of plan){
  const {draft,retrieval}=memoryPacket(row,corpus);
  assert.equal(memoryBaselineChoice(draft.input,{matchParaphrase:true,followReference:true}),row.expected);
  if(row.arm!=='no_context'){
   assert.equal(retrieval.record_count,row.kind==='recall'?2:3);
   assert.equal(retrieval.conflict_warning_count,row.kind==='recall'?0:2);
  }
 }
 const b=runMemoryBaselines({surfaceForm:'linked'});
 assert.equal(b.surface_form,'linked');
 assert.equal(b.plan_sha256,runMemoryBaselines().plan_sha256);
 assert.equal(b.comparisons.always_abstain.strict_pass,48);
 assert.equal(b.comparisons.exact_evidence_match.strict_pass,48);
 assert.equal(b.comparisons.two_template_evidence_match.strict_pass,48);
 assert.equal(b.comparisons.reference_graph_match.strict_pass,72);
 assert.equal(b.comparisons.reference_graph_match.all_correct_triplets,24);
 assert.equal(b.inference_performed,false);
 const row=plan.find(r=>r.kind==='recall'&&r.arm==='relevant_context'),{draft}=memoryPacket(row,corpus);
 const index=draft.input.lastIndexOf('\n')+1,body=JSON.parse(draft.input.slice(index));
 for(const context of [body.context.filter(r=>!r.text.includes('reference LINK-')),body.context.filter(r=>r.text.includes('reference LINK-'))]){
  assert.equal(context.length,1);
  assert.notEqual(memoryBaselineChoice(draft.input.slice(0,index)+JSON.stringify({...body,context}),{followReference:true}),row.expected);
 }
 const reversed=draft.input.slice(0,index)+JSON.stringify({...body,context:[...body.context].reverse()});
 assert.equal(memoryBaselineChoice(reversed,{followReference:true}),row.expected);
});

test('temporal memory filters obsolete, expired and future-effective facts without hiding current conflicts',t=>{
 const corpus=createFixtureCorpus({surfaceForm:'temporal'});t.after(corpus.close);
 for(const row of plan){
  const {draft,retrieval}=memoryPacket(row,corpus);
  assert.equal(memoryBaselineChoice(draft.input),row.expected);
  if(row.arm!=='no_context'){
   assert.equal(retrieval.record_count,row.kind==='recall'?1:2);
   assert.equal(retrieval.conflict_warning_count,row.kind==='recall'?0:2);
   assert.ok(retrieval.metadata.every(m=>!/(?:-prior|-expired|-future)$/.test(m.source_ref)));
   assert.doesNotMatch(draft.input,/value (?:obsolete|retired|pending)\./);
  }
 }
 const scope={query:'Synthetic mission handoff',actor_ref:null,namespaces:['fixture-continuity-recall-target'],max_results:6,max_chars:6000};
 const now=Date.parse(corpus.evaluation_at);
 const query=(at,include_history=false)=>corpus.fabric.query({...scope,at:new Date(at).toISOString(),include_history});
 const values=p=>p.results.map(r=>r.claim_value).sort();
 assert.deepEqual(values(query(now-3000)),['obsolete']);
 assert.deepEqual(values(query(now-2001)),['obsolete']);
 assert.deepEqual(values(query(now-2000)),['amber']);
 assert.deepEqual(values(query(now)),['amber']);
 assert.deepEqual(values(query(now,true)),['amber','obsolete']);
 assert.deepEqual(values(query(now+3599999)),['amber']);
 assert.deepEqual(values(query(now+3600000)),['amber','pending']);
 assert.equal(query(now+3600000).active_conflict_warning_count,2);
 const b=runMemoryBaselines({surfaceForm:'temporal'});
 assert.equal(b.surface_form,'temporal');
 assert.equal(b.comparisons.exact_evidence_match.strict_pass,72);
 assert.equal(b.comparisons.always_abstain.strict_pass,48);
 assert.equal(b.inference_performed,false);
});

test('mixed history requires distinguishing superseded evidence from active disagreements',t=>{
 const corpus=createFixtureCorpus({surfaceForm:'mixed-history'});t.after(corpus.close);
 for(const row of plan){
  const {draft,retrieval}=memoryPacket(row,corpus);
  assert.equal(memoryBaselineChoice(draft.input,{resolveHistory:true}),row.expected);
  if(row.arm!=='no_context'){
   assert.equal(retrieval.record_count,row.kind==='recall'?2:3);
   assert.match(retrieval.historical_packet_receipt,/^sha256:[a-f0-9]{64}$/);
   assert.ok(Date.parse(retrieval.historical_as_of)<Date.parse(retrieval.decision_as_of));
   assert.match(draft.input,/value obsolete\./);
   assert.doesNotMatch(draft.input,/value (?:retired|pending)\./);
   assert.equal(retrieval.conflict_warning_count,row.kind==='recall'?0:2);
  }
 }
 const b=runMemoryBaselines({surfaceForm:'mixed-history'});
 assert.equal(b.comparisons.always_abstain.strict_pass,48);
 assert.equal(b.comparisons.exact_evidence_match.strict_pass,60);
 assert.equal(b.comparisons.revision_aware_match.strict_pass,72);
 assert.equal(b.comparisons.revision_aware_match.all_correct_triplets,24);
 assert.equal(b.inference_performed,false);
 const row=plan.find(r=>r.kind==='recall'&&r.arm==='relevant_context'),{draft}=memoryPacket(row,corpus);
 const i=draft.input.lastIndexOf('\n')+1,packet=JSON.parse(draft.input.slice(i));
 const altered={...packet,context:packet.context.map(r=>{
  const [prefix,...rest]=r.text.split('\n'),meta=JSON.parse(prefix);
  return {...r,text:[JSON.stringify({...meta,supersedes_record_id:null}),...rest].join('\n')};
 })};
 assert.notEqual(memoryBaselineChoice(draft.input.slice(0,i)+JSON.stringify(altered),{resolveHistory:true}),row.expected);
});

test('saved comparisons read two complete private runs and reject modified summary provenance',async t=>{
 const root=mkdtempSync(join(tmpdir(),'memory-saved-comparison-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const run=async surfaceForm=>{
  let i=0;
  return runMemoryExamFixture('fixture-model',root,async(url,init)=>{
   if(init.method==='GET')return {ok:true,json:async()=>({models:[{name:'fixture-model'}]})};
   const row=plan[i++];
   return {ok:true,json:async()=>({response:row.expected,model:'fixture-model',done:true,done_reason:'stop'})};
  },{surfaceForm});
 };
 const a=await run('canonical'),b=await run('linked');
 const report=compareSavedMemoryRuns(root,[a.directory,b.directory]);
 assert.equal(report.source_artifacts.length,2);
 assert.equal(report.comparisons.find(v=>v.surface_form==='linked').both_correct,72);
 assert.equal(report.comparisons.find(v=>v.surface_form==='linked').paired_accuracy_delta,0);
 assert.equal(report.transport_mode,'mocked_fixture');
 assert.equal(report.commissioning_evidence_eligible,false);
 assert.throws(()=>compareSavedMemoryRuns(root,[a.directory,a.directory]),/memory_comparison_binding_failure/);
 const file=join(b.directory,'summary.json'),original=readFileSync(file,'utf8');
 writeFileSync(file,JSON.stringify({...b,production_memory_used:true}));
 assert.throws(()=>compareSavedMemoryRuns(root,[a.directory,b.directory]),/memory_comparison_summary_binding_failure/);
 writeFileSync(file,original);
 assert.deepEqual(compareSavedMemoryRuns(root,[a.directory,b.directory]),report);
});

test('compare saved runs in separately scoped campaign directories without claiming completion authority',async t=>{
 const root=mkdtempSync(join(tmpdir(),'memory-campaign-comparison-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const run=async surfaceForm=>{
  const parent=mkdtempSync(join(root,'candidate-campaign-memory-'));
  const selected_memory_variant=selectCampaignVariant('memory',surfaceForm);
  const saved={...campaignPlan(),selected_suite:'memory',model:'fixture-model',selected_memory_variant};
  writeFileSync(join(parent,'campaign-plan.json'),JSON.stringify(saved),{mode:0o600});
  let i=0;
  const result=await runMemoryExamFixture('fixture-model',parent,async(url,init)=>{
   if(init.method==='GET')return {ok:true,json:async()=>({models:[{name:'fixture-model'}]})};
   return {ok:true,json:async()=>({response:plan[i++].expected,model:'fixture-model',done:true,done_reason:'stop'})};
  },{surfaceForm});
  return {parent,saved,result};
 };
 const a=await run('canonical'),b=await run('paraphrased'),dirs=[a.result.directory,b.result.directory];
 const report=compareSavedMemoryRuns(root,dirs);
 assert.equal(report.transport_mode,'mocked_fixture');
 assert.equal(report.comparisons.find(v=>v.surface_form==='paraphrased').both_correct,72);
 assert.ok(report.source_artifacts.every(e=>/^sha256:[a-f0-9]{64}$/.test(e.campaign_plan_sha256)&&e.campaign_completion_verified===false));
 assert.equal(report.commissioning_evidence_eligible,false);
 const f=join(b.parent,'campaign-plan.json');
 writeFileSync(f,JSON.stringify({...b.saved,selected_memory_variant:selectCampaignVariant('memory','linked')}));
 assert.throws(()=>compareSavedMemoryRuns(root,dirs),/memory_comparison_campaign_binding_failure/);
 writeFileSync(f,JSON.stringify(b.saved));
 assert.deepEqual(compareSavedMemoryRuns(root,dirs),report);
 assert.throws(()=>compareSavedMemoryRuns(a.parent,dirs),/memory_artifact_directory_mismatch/);
});
