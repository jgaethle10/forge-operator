import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {projectNextAction,makePlanningGoal,runPromptForgeTick,readPromptForgeSession} from './durable-planning.mjs';
const hash=x=>'sha256:'+createHash('sha256').update(JSON.stringify(x)).digest('hex');
const now=new Date('2026-12-19T03:00:00Z');
const action={work_key:'codegeist:review',lane_key:'engineering',action_key:'inspect_source',authority:'source_review_required',evidence_ref:'source:github:issue:2738',dispatch_authorized:false};
const report={schema:'evercraft.kaidance.next-action.v1',status:'handoff_candidate',observed_at:now.toISOString(),current_next_action:action,decision_ref:hash({action:action.work_key,action_key:action.action_key,evidence:action.evidence_ref,authority:action.authority}),execution_performed:false,adapter_dispatched:false,checkout_mutations:0,publication_actions:0,customer_contacts:0,code_changes:0};
const draft={summary:'Review source evidence only.',next_questions:['Which test failed?'],acceptance_criteria:['Record actual test receipt.']};
function fixture(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'pf-plan-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const config=path.join(home,'.config/evercraft'),out=path.join(home,'kaidance-company-heartbeat');
 fs.mkdirSync(config,{recursive:true,mode:0o700});fs.mkdirSync(out,{mode:0o700});
 const tokenFile=path.join(config,'token');fs.writeFileSync(tokenFile,'x'.repeat(40),{mode:0o600});
 const policy=path.join(config,'prompt-forge-local-planning.json');
 const p={schema:'evercraft.prompt-forge.local-planning-policy.v1',enabled:true,decision_ref:report.decision_ref,expected_model:'local-test',token_file:tokenFile,expires_at:'2026-12-19T04:00:00Z'};
 fs.writeFileSync(policy,JSON.stringify(p),{mode:0o600});
 const calls=[];
 const mock=async(url,opts)=>{
  calls.push({url,opts});assert.equal(opts.redirect,'error');assert.equal(opts.headers.authorization,'Bearer '+'x'.repeat(40));
  if(url.endsWith('/health'))return Response.json({ok:true,service:'raven-inference-gateway',provider:'ollama',model:'local-test',loopback_only:true,local_only_constraint_supported:true,external_side_effects_authorized:false});
  assert.equal(url,'http://127.0.0.1:4322/v1/infer');
  const request=JSON.parse(opts.body);assert.equal(request.constraints.local_only,true);assert.equal(request.constraints.no_external_actions,true);
  return Response.json({status:'completed',provider:'ollama',model:'local-test',base44_used:false,external_side_effects_authorized:false,provider_receipt:'sha256:'+'a'.repeat(64),text:JSON.stringify(draft)});
 };
 const args={home,companyOutDir:out,report,now,tick:1,fetchImpl:mock};
 const dir=path.join(out,'prompt-forge',report.decision_ref.slice(7));
 return {args,p,policy,calls,dir};
}
test('bind only current non-executing review projection; no authority from draft',()=>{
 const c=projectNextAction(report,now);const g=makePlanningGoal(c,now);
 assert.equal(g.tasks.length,2);assert.deepEqual(g.tasks[1].dependency_keys,['draft-plan']);
 assert.throws(()=>projectNextAction({...report,decision_ref:'sha256:'+'0'.repeat(64)},now));
 assert.throws(()=>projectNextAction({...report,adapter_dispatched:true},now));
 assert.throws(()=>projectNextAction(report,new Date('2026-12-19T03:10:00Z')));
 assert.throws(()=>projectNextAction({...report,current_next_action:{...action,dispatch_authorized:true}},now));
});
test('default-off, CI and duplicate tick never call model',async t=>{
 const f=fixture(t);assert.equal((await runPromptForgeTick({...f.args,githubActions:true})).status,'not_admitted');
 assert.equal((await runPromptForgeTick({...f.args,companyDuplicate:true})).status,'not_admitted');
 fs.unlinkSync(f.policy);assert.equal((await runPromptForgeTick(f.args)).status,'not_admitted');assert.equal(f.calls.length,0);
});
test('durable two-turn planning resumes from private goal across ticks; no replay',async t=>{
 const f=fixture(t);
 assert.equal((await runPromptForgeTick(f.args)).status,'session_created');assert.equal(f.calls.length,0);
 assert.equal((await runPromptForgeTick({...f.args,tick:2})).status,'draft_recorded');
 assert.equal((await runPromptForgeTick({...f.args,tick:2})).status,'tick_already_claimed');
 assert.equal((await runPromptForgeTick({...f.args,tick:3})).status,'draft_recorded');
 assert.equal((await runPromptForgeTick({...f.args,tick:4})).status,'planning_complete');
 const requests=f.calls.filter(x=>x.url.endsWith('/infer'));assert.equal(requests.length,2);
 assert.match(JSON.parse(requests[1].opts.body).input,/Review source evidence only/);
 const goal=JSON.parse(fs.readFileSync(path.join(f.dir,'goal.json'),'utf8'));
 assert.equal(goal.status,'complete');assert.deepEqual(goal.tasks.map(x=>x.attempt),[1,1]);
 const result=JSON.parse(fs.readFileSync(path.join(f.dir,'critique-plan.json'),'utf8'));
 assert.equal(result.execution_authorized,false);assert.equal(result.independent_verification,false);
});
test('uncertain inference holds instead of retry; hosted provider denied',async t=>{
 const f=fixture(t);
 assert.equal((await runPromptForgeTick(f.args)).status,'session_created');
 const fail=async(url,opts)=>{if(url.endsWith('/infer'))throw Error('ambiguous');return f.args.fetchImpl(url,opts)};
 assert.equal((await runPromptForgeTick({...f.args,tick:2,fetchImpl:fail})).status,'reconciliation_required');
 assert.equal((await runPromptForgeTick({...f.args,tick:3})).status,'reconciliation_required');
 const goal=JSON.parse(fs.readFileSync(path.join(f.dir,'goal.json'),'utf8'));
 assert.equal(goal.tasks[0].recovery_hold.auto_replay_allowed,false);
});
test('owner can pause by disabling policy, with no state reset or calls',async t=>{
 const f=fixture(t);await runPromptForgeTick(f.args);
 fs.writeFileSync(f.policy,JSON.stringify({...f.p,enabled:false}));
 assert.equal((await runPromptForgeTick({...f.args,tick:2})).status,'policy_hold');assert.equal(f.calls.length,0);
 fs.writeFileSync(f.policy,JSON.stringify(f.p));
 assert.equal((await runPromptForgeTick({...f.args,tick:3})).status,'draft_recorded');
});
test('hosted health never permits an inference request',async t=>{
 const f=fixture(t);await runPromptForgeTick(f.args);let calls=0;
 const hosted=async()=>{calls++;return Response.json({ok:true,service:'raven-inference-gateway',provider:'openai',model:'local-test',loopback_only:true,local_only_constraint_supported:true,external_side_effects_authorized:false})};
 assert.equal((await runPromptForgeTick({...f.args,tick:2,fetchImpl:hosted})).status,'reconciliation_required');assert.equal(calls,1);
});

test('multiple interfaces read one stable private session without starting work',async t=>{
 const f=fixture(t),ref={companyOutDir:f.args.companyOutDir,decisionRef:report.decision_ref};
 await runPromptForgeTick(f.args);
 const initial=readPromptForgeSession(ref);
 assert.equal(initial.session_status,'ready');
 assert.equal(initial.turns.every(x=>x.draft===null),true);
 await runPromptForgeTick({...f.args,tick:2});
 const a=readPromptForgeSession(ref),b=readPromptForgeSession(ref);
 assert.deepEqual(a,b);assert.equal(a.turns[0].draft.summary,draft.summary);
 assert.equal(a.turns[1].draft,null);
 assert.equal(a.execution_authorized,false);
 assert.equal(a.transport_authentication_required,true);
 assert.equal(f.calls.filter(x=>x.url.endsWith('/infer')).length,1);
 await runPromptForgeTick({...f.args,tick:3});
 const done=readPromptForgeSession(ref);
 assert.equal(done.session_status,'complete');assert.ok(done.revision>a.revision);
 assert.equal(done.turns.every(x=>x.status==='complete'&&x.draft!==null),true);
 assert.equal(done.planning_only,true);
 assert.equal(JSON.stringify(done).includes(f.p.token_file),false);
});
test('private projection rejects a tampered draft or unbound session key',async t=>{
 const f=fixture(t),ref={companyOutDir:f.args.companyOutDir,decisionRef:report.decision_ref};
 await runPromptForgeTick(f.args);await runPromptForgeTick({...f.args,tick:2});
 assert.throws(()=>readPromptForgeSession({...ref,decisionRef:'../../outside'}));
 const file=path.join(f.dir,'draft-plan.json');
 const saved=JSON.parse(fs.readFileSync(file,'utf8'));saved.draft.summary='altered';
 fs.writeFileSync(file,JSON.stringify(saved));
 assert.throws(()=>readPromptForgeSession(ref),/session_draft_receipt_hold/);
});

test('policy revocation during gateway preflight prevents new inference',async t=>{
 const f=fixture(t);
 await runPromptForgeTick(f.args);
 const pause=async(url,opts)=>{
  if(url.endsWith('/health')){
   fs.writeFileSync(f.policy,JSON.stringify({...f.p,enabled:false}));
   return f.args.fetchImpl(url,opts);
  }
  assert.fail('inference must not start after policy changes');
 };
 assert.equal((await runPromptForgeTick({...f.args,tick:2,fetchImpl:pause})).status,'reconciliation_required');
 assert.equal(fs.existsSync(path.join(f.dir,'draft-plan.intent.json')),false);
 assert.equal(f.calls.filter(x=>x.url.endsWith('/infer')).length,0);
 const view=readPromptForgeSession({companyOutDir:f.args.companyOutDir,decisionRef:report.decision_ref});
 assert.equal(view.turns[0].reconciliation_required,true);
});

import {startRavenInferenceGateway,createInferenceEngine} from '../raven/inference-gateway.mjs';
test('actual Raven HTTP gateway and durable planning interoperate with simulated local Ollama only',async t=>{
 const f=fixture(t),providerCalls=[];
 const gateway=await startRavenInferenceGateway({port:0,controlToken:'x'.repeat(40),provider:'ollama',model:'local-test',
  fetchImpl:async(url,init)=>{
   assert.equal(url,'http://127.0.0.1:11434/api/generate');
   const request=JSON.parse(init.body);
   assert.equal(request.model,'local-test');assert.equal(request.stream,false);
   providerCalls.push(request.prompt);
   return Response.json({model:'local-test',response:JSON.stringify(draft),done:true,done_reason:'stop'});
  }});
 try{
  const calls=[];
  // Only the synthetic harness substitutes an ephemeral loopback port.
  // Production still uses its existing fixed 4322 endpoint.
  const fetchImpl=async(url,init)=>{
   assert.ok(url.startsWith('http://127.0.0.1:4322/'));
   calls.push(url);
   return fetch(gateway.url+new URL(url).pathname,init);
  };
  const tick=n=>runPromptForgeTick({...f.args,tick:n,fetchImpl});
  assert.equal((await tick(1)).status,'session_created');
  assert.equal((await tick(2)).status,'draft_recorded');
  assert.equal((await tick(3)).status,'draft_recorded');
  assert.equal((await tick(4)).status,'planning_complete');
  assert.equal(calls.filter(x=>x.endsWith('/infer')).length,2);
  assert.equal(providerCalls.length,2);
  assert.match(providerCalls[1],/Review source evidence only/);
  const result=readPromptForgeSession({companyOutDir:f.args.companyOutDir,decisionRef:report.decision_ref});
  assert.equal(result.session_status,'complete');
  assert.equal(result.execution_authorized,false);
  assert.ok(result.turns.every(x=>x.status==='complete'&&x.receipt_ref.startsWith('prompt-forge:sha256:')));
  const rejected=await fetch(gateway.url+'/v1/infer',{method:'POST',headers:{authorization:'Bearer '+'x'.repeat(40),'content-type':'application/json'},
   body:JSON.stringify({schema:'evercraft.raven.inference.request.v1',request_id:'fixture-denied',role:'prompt-forge-planning',input:'fixture',constraints:{internal_analysis_only:true,no_external_actions:true,no_credential_return:true}})});
  assert.equal(rejected.status,409);
  assert.equal((await rejected.json()).blocked_reason,'prompt_forge_local_only_required');
  assert.equal(providerCalls.length,2);
 }finally{await gateway.close();}
});
test('Raven independently denies Prompt Forge hosted inference even without a client guard',async()=>{
 let calls=0;
 for(const provider of ['openai','gemini']){
  const engine=createInferenceEngine({provider,model:'fixture-model',fetchImpl:async()=>{calls++;throw Error('must not reach provider')}});
  await assert.rejects(engine.infer({request_id:'fixture',role:'prompt-forge-planning',input:'fixture'}),/prompt_forge_local_only_required/);
  await assert.rejects(engine.infer({request_id:'fixture',role:'prompt-forge-planning',input:'fixture',local_only:true}),/inference_local_provider_required/);
 }
 assert.equal(calls,0);
});
