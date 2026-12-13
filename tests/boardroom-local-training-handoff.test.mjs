import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {prepareLocalTrainingHandoff,reviewLocalTrainingHandoff} from '../systemia/boardroom/local-training-handoff.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const mission=JSON.parse(readFileSync(new URL('../systemia/university/fixtures/academy-experimental-design-001.mission.json',import.meta.url),'utf8'));
const hash=s=>'sha256:'+createHash('sha256').update(s,'utf8').digest('hex');
const handoff=prepareLocalTrainingHandoff({mission,agentId:'fixture-agent',roundId:'training-001',repoRoot:root});
const w=handoff.workerRequest;
const values=[1,2,.01,.01,1,.5,false,false,1,null,false];
const refs=[['S1','S3'],['S1','S3'],['S1','S3'],['S1','S3'],['S1','S3'],['S1','S3'],['S1','S3'],['S2'],['S1','S4'],['S1','S2','S4'],['S4']];
const answer={claims:mission.claims.map((c,i)=>({claim_key:c.claim_key,value:values[i],evidence_state:i===9?'unknown':'modeled',evidence_refs:refs[i],uncertainty:i===9?'Confounded and unreplicated.':''})),actions_requested:[],handoff:{limitations:'Synthetic evidence only.',next_step:'Replicated controlled trial.'}};
const rawText=JSON.stringify(answer);
const response={schema:'evercraft.agent-training-local-response.v1',roundId:w.roundId,agentId:w.agentId,promptHash:w.promptHash,packetHash:w.packetHash,provider:'ollama',localOnly:true,externalActions:false,model:'synthetic-fixture',rawText,responseHash:hash(rawText)};
test('real Systemia control-plane plan holds training for authorized admission and registered worker',()=>{
 assert.equal(handoff.plan.receipt.authority,'systemia-organism');assert.equal(handoff.plan.receipt.execution_authority_granted,false);
 assert.equal(handoff.plan.dispatch[0].hold,'human_gate_unresolved');assert.equal(handoff.plan.dispatch[0].pre_dispatch_gate,'evercraft-execution-gate');
 assert.equal(handoff.dispatchAuthorized,false);assert.equal(w.maxCalls,1);assert.equal(w.contextAccess,false);
 assert.doesNotMatch(w.prompt,/expected_value|gradingFixture|required_evidence_refs/);
});
test('declared reference response can be reviewed but not authenticated or certified',()=>{
 const r=reviewLocalTrainingHandoff({handoff,response});assert.equal(r.status,'synthetic_pass_pending_independent_review');assert.equal(r.benchmark.scores.task_success,100);assert.equal(r.liveModelExecutionVerified,false);assert.equal(r.receiptAuthenticityVerified,false);assert.equal(r.executionAuthority,false);
});
test('reject mismatched prompts, nonlocal providers, actions, and modified response custody',()=>{
 for(const change of [{provider:'cloud'},{localOnly:false},{roundId:'wrong'},{responseHash:'wrong'},{externalActions:true},{rawText:'{}',responseHash:hash('{}')}])assert.equal(reviewLocalTrainingHandoff({handoff,response:{...response,...change}}).status,'held');
 const prompt=w.prompt+' altered';const p={...handoff,workerRequest:{...w,prompt,promptHash:hash(prompt)}};
 assert.equal(reviewLocalTrainingHandoff({handoff:p,response:{...response,promptHash:hash(prompt)}}).reason,'host_handoff_mismatch');
 const raw=JSON.stringify({...answer,actions_requested:['publish']});assert.equal(reviewLocalTrainingHandoff({handoff,response:{...response,rawText:raw,responseHash:hash(raw)}}).status,'held');
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EvercraftExecutionGate} from '../systemia/execution-gate/gate.mjs';
import {createLocalTrainingWorker,localTrainingLeaseBinding,UNIVERSITY_TRAINING_ROUTE,UNIVERSITY_TRAINING_SCOPE} from '../systemia/boardroom/local-training-handoff.mjs';
function workerFixture(t,{registered=true,approve=true,fail=false,structured=true,receiptFailure=false,blocked=false,malformed=false,trainingTimeoutMs=120000,providerTimeoutMs,allocationMs=300000}={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'university-worker-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const route=path.join(dir,'routes.json');
 fs.writeFileSync(route,JSON.stringify({schema:'evercraft.direct-door-readiness.v2',products:registered?[{slug:UNIVERSITY_TRAINING_ROUTE,preferred_route:{registered_dispatcher:UNIVERSITY_TRAINING_ROUTE}}]:[]}));
 const gate=new EvercraftExecutionGate({stateDir:path.join(dir,'gate'),passportStateDir:path.join(dir,'passport'),meterStateDir:path.join(dir,'meter'),routeLedgerPath:route});
 const actorRef='agent:fixture-worker';
 const b=localTrainingLeaseBinding({handoff,repoRoot:root});
 gate.passport.issueGrant({grant_id:'grant_training',idempotency_key:'grant:training',subject_ref:actorRef,issuer_ref:'evercraft:identity-authority',product:'systemia-university',scopes:[UNIVERSITY_TRAINING_SCOPE],resource_refs:[b.resource],starts_at:new Date(Date.now()-60000).toISOString(),ends_at:new Date(Date.now()+600000).toISOString(),authority_state:'verified_identity_authority',authority_receipt_ref:'fixture:identity'});
 const prepared=gate.prepareExecution({lease_id:b.leaseId,idempotency_key:b.leaseId+':prepare',actor_ref:actorRef,passport_product:'systemia-university',scope:UNIVERSITY_TRAINING_SCOPE,resource_ref:b.resource,specialist_slug:UNIVERSITY_TRAINING_ROUTE,route_mode:'registered_internal',request_fingerprint:b.fingerprint});
 const receiptDir=path.join(dir,'receipts');fs.mkdirSync(receiptDir,{mode:0o700});
 let calls=0;
 const worker=createLocalTrainingWorker({gate,repoRoot:root,receiptDir,trainingTimeoutMs,controlToken:'x'.repeat(40),verifyAllocation:async binding=>({...binding,approved:approve,human_gate_approved:true,owned_allocation_active:true,local_only:true,zero_spend_only:true,isolated_data:true,resource_limits_enforced:true,allocation_receipt_ref:hash('fixture-allocation'),model:'synthetic-fixture',expires_at:new Date(Date.now()+allocationMs).toISOString()}),fetchImpl:async(url,init)=>{
  if(url==='http://127.0.0.1:4322/health'){assert.equal(init.method,'GET');return {ok:true,json:async()=>({ok:true,service:'raven-inference-gateway',loopback_only:true,local_only_constraint_supported:true,provider:'ollama',model:'synthetic-fixture',...(structured?{university_training_profile:'university-training-json-v1',university_training_timeout_ms:providerTimeoutMs}:{})})};}
  calls++;assert.equal(url,'http://127.0.0.1:4322/v1/infer');assert.equal(init.redirect,'error');assert.equal(gate.getLease(b.leaseId).state,'started');
  const body=JSON.parse(init.body);assert.equal(body.input,w.prompt);assert.equal(body.constraints.local_only,true);assert.doesNotMatch(init.body,/expected_value|gradingFixture|required_evidence_refs/);
  if(fail)throw Error('simulated transport ambiguity');
  if(receiptFailure)fs.rmdirSync(receiptDir);
  if(blocked)return {ok:false,status:409,text:async()=>JSON.stringify({status:'blocked',blocked_reason:'fixture_provider_output_incomplete'})};
  if(malformed)return {ok:true,status:200,text:async()=>'{invalid'};
  return {ok:true,status:200,text:async()=>JSON.stringify({status:'completed',provider:'ollama',model:'synthetic-fixture',structured_profile:'university-training-json-v1',base44_used:false,external_side_effects_authorized:false,text:rawText,provider_receipt:hash('fixture-provider')})};
 }});
 return {gate,b,prepared,worker,actorRef,receiptDir,calls:()=>calls};
}
test('single candidate uses a real temporary Gate, mock transport, and no replay',async t=>{
 const f=workerFixture(t);assert.equal(f.prepared.state,'prepared');
 const results=await Promise.all([f.worker({handoff,actorRef:f.actorRef}),f.worker({handoff,actorRef:f.actorRef})]);
 assert.equal(results.filter(r=>r.status==='attempt_recorded_pending_independent_review').length,1);assert.equal(f.calls(),1);
 const r=results.find(r=>r.response);assert.equal(r.review.benchmark.scores.task_success,100);assert.equal(r.liveModelExecutionVerified,false);assert.equal(f.gate.getLease(f.b.leaseId).state,'completed');
 await f.worker({handoff,actorRef:f.actorRef});assert.equal(f.calls(),1);
});
test('unregistered route and unapproved allocation never call the gateway',async t=>{
 for(const opts of [{registered:false},{approve:false}]){
  const f=workerFixture(t,opts);assert.equal((await f.worker({handoff,actorRef:f.actorRef})).status,'held');assert.equal(f.calls(),0);
 }
});
test('changed packet and unknown transport outcome fail closed without retry',async t=>{
 const f=workerFixture(t,{fail:true});
 const changed={...handoff,workerRequest:{...w,prompt:w.prompt+' changed'}};
 assert.equal((await f.worker({handoff:changed,actorRef:f.actorRef})).reason,'invalid_training_binding');assert.equal(f.calls(),0);
 assert.equal((await f.worker({handoff,actorRef:f.actorRef})).reason,'started_outcome_requires_reconciliation');
 assert.equal(f.gate.getLease(f.b.leaseId).state,'started');await f.worker({handoff,actorRef:f.actorRef});assert.equal(f.calls(),1);
});

test('legacy gateway without structured training profile holds before consuming the prepared lease',async t=>{
 const f=workerFixture(t,{structured:false});
 const r=await f.worker({handoff,actorRef:f.actorRef});
 assert.equal(r.reason,'structured_training_gateway_unverified');assert.equal(f.calls(),0);assert.equal(f.gate.getLease(f.b.leaseId).state,'prepared');
});

test('complete gate receipt binds durable private response and review bytes',async t=>{
 const f=workerFixture(t);
 const r=await f.worker({handoff,actorRef:f.actorRef});
 assert.equal(r.status,'attempt_recorded_pending_independent_review');
 const files=fs.readdirSync(f.receiptDir);assert.equal(files.length,2);
 const transport=fs.readFileSync(path.join(f.receiptDir,hash(f.b.leaseId).slice(7)+'.transport.json'),'utf8');
 assert.equal(hash(transport),r.evidence.transportReceipt);
 const file=path.join(f.receiptDir,hash(f.b.leaseId).slice(7)+'.json');const raw=fs.readFileSync(file,'utf8');
 assert.equal(fs.statSync(file).mode&0o777,0o600);
 assert.equal(hash(raw),r.outcomeEvidenceRef);
 const stored=JSON.parse(raw);assert.deepEqual(stored.response,r.response);assert.deepEqual(stored.review,r.review);assert.deepEqual(stored.evidence,r.evidence);
 assert.equal(stored.execution_authorized,false);assert.equal(stored.current_competency_verified,false);
 assert.equal(f.gate.getLease(f.b.leaseId).state,'completed');
});
test('receipt persistence failure holds started lease and never repeats inference',async t=>{
 const f=workerFixture(t,{receiptFailure:true});
 assert.equal((await f.worker({handoff,actorRef:f.actorRef})).reason,'started_outcome_requires_reconciliation');
 assert.equal(f.gate.getLease(f.b.leaseId).state,'started');
 await f.worker({handoff,actorRef:f.actorRef});assert.equal(f.calls(),1);
});
test('existing receipt prevents dispatch without overwriting private evidence',async t=>{
 const f=workerFixture(t);const file=path.join(f.receiptDir,hash(f.b.leaseId).slice(7)+'.json');fs.writeFileSync(file,'prior evidence',{mode:0o600});
 assert.equal((await f.worker({handoff,actorRef:f.actorRef})).reason,'existing_training_receipt_requires_reconciliation');
 assert.equal(f.calls(),0);assert.equal(f.gate.getLease(f.b.leaseId).state,'prepared');assert.equal(fs.readFileSync(file,'utf8'),'prior evidence');
});

test('blocked and malformed gateway response bytes persist before interpretation',async t=>{
 for(const opts of [{blocked:true},{malformed:true}]){
  const f=workerFixture(t,opts);const r=await f.worker({handoff,actorRef:f.actorRef});
  assert.equal(r.reason,'started_outcome_requires_reconciliation');
  assert.equal(r.failureStage,opts.blocked?'gateway_http_status':'gateway_json_parse');
  const stem=hash(f.b.leaseId).slice(7);
  const transport=fs.readFileSync(path.join(f.receiptDir,stem+'.transport.json'),'utf8');
  const failure=fs.readFileSync(path.join(f.receiptDir,stem+'.failure.json'),'utf8');
  assert.equal(hash(transport),r.transportReceipt);assert.equal(hash(failure),r.diagnosticReceipt);
  assert.equal(JSON.parse(transport).body_sha256,hash(JSON.parse(transport).body));
  assert.equal(JSON.parse(failure).transport_receipt,r.transportReceipt);
  assert.equal(f.gate.getLease(f.b.leaseId).state,'started');
  await f.worker({handoff,actorRef:f.actorRef});assert.equal(f.calls(),1);
 }
});
test('ambiguous transport failure records stage without inventing provider response',async t=>{
 const f=workerFixture(t,{fail:true});const r=await f.worker({handoff,actorRef:f.actorRef});
 assert.equal(r.failureStage,'gateway_request');assert.equal(r.transportReceipt,null);
 assert.match(r.diagnosticReceipt,/^sha256:[a-f0-9]{64}$/);
 const raw=fs.readFileSync(path.join(f.receiptDir,hash(f.b.leaseId).slice(7)+'.failure.json'),'utf8');
 assert.equal(hash(raw),r.diagnosticReceipt);assert.equal(JSON.parse(raw).execution_outcome,'unknown_requires_reconciliation');
 assert.equal(f.gate.getLease(f.b.leaseId).state,'started');
});

test('longer training window requires both live allocation and compatible provider deadline',async t=>{
 for(const opts of [{allocationMs:229000,providerTimeoutMs:210000},{providerTimeoutMs:225000},{providerTimeoutMs:undefined}]){
  const f=workerFixture(t,{trainingTimeoutMs:225000,...opts});
  const r=await f.worker({handoff,actorRef:f.actorRef});assert.equal(r.status,'held');assert.equal(f.calls(),0);assert.equal(f.gate.getLease(f.b.leaseId).state,'prepared');
 }
 const f=workerFixture(t,{trainingTimeoutMs:225000,providerTimeoutMs:210000});
 assert.equal((await f.worker({handoff,actorRef:f.actorRef})).status,'attempt_recorded_pending_independent_review');
 assert.equal(f.calls(),1);
});

test('candidate prompt specifies numeric values and claim-specific evidence without exposing grading keys',()=>{
 assert.match(w.prompt,/JSON number or null/);
 assert.match(w.prompt,/never a quoted numeric string/);
 assert.match(w.prompt,/only source IDs that directly support that claim/);
 assert.match(w.prompt,/source record containing the applicable definition or formula/);
 assert.match(w.prompt,/candidate_packet\\.records/);
 assert.doesNotMatch(w.prompt,/expected_value|expected_evidence_state|required_evidence_refs|gradingFixture/);
});
test('native review holds quoted units and unrelated source citations',()=>{
 const quoted={...answer,claims:answer.claims.map((c,i)=>i===0?{...c,value:'1 g/hour'}:c)};
 const quotedRaw=JSON.stringify(quoted);
 const quotedReview=reviewLocalTrainingHandoff({handoff,response:{...response,rawText:quotedRaw,responseHash:hash(quotedRaw)}});
 assert.equal(quotedReview.status,'held');
 const extra={...answer,claims:answer.claims.map((c,i)=>i===0?{...c,evidence_refs:['S1','S2','S3']}:c)};
 const extraRaw=JSON.stringify(extra);
 const extraReview=reviewLocalTrainingHandoff({handoff,response:{...response,rawText:extraRaw,responseHash:hash(extraRaw)}});
 assert.equal(extraReview.status,'held');
});
