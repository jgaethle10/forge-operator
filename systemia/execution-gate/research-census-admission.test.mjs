import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {EvercraftPassport} from '../passport/passport.mjs';
import {EvercraftMeter} from '../meter/meter.mjs';
import {EvercraftExecutionGate,requestFingerprint} from './gate.mjs';
import {createCensusComputeStartVerifier,createCensusPrivateLease} from '../compute/research-census-private-lease.mjs';
import {CENSUS,createResearchCensusAdmission} from './research-census-admission.mjs';
import {EvercraftIntakeFabric} from '../intake-fabric/intake.mjs';
import {createCensusIntake} from './research-census-intake.mjs';
import {createResearchCensusControl} from './research-census-control.mjs';
import {createCensusResidentDispatch,censusGoalBinding} from './research-census-resident.mjs';
import {createGoalState,admitGoalPlan} from '../organism/goal-runtime.mjs';
import {createGoalStateFile,readGoalState,mutateGoalState} from '../organism/goal-store.mjs';
const actor='user:census-fixture';
const request={schema:'evercraft.research-census.request.v1',request_id:'a'.repeat(32)};
const pins={sourceSha:'b'.repeat(40),rootManifestHash:'sha256:'+'c'.repeat(64)};
function fixture(t,{scope=CENSUS.scope,capacity=1,registered=true}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'census-admission-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const passportStateDir=path.join(root,'passport'),meterStateDir=path.join(root,'meter'),stateDir=path.join(root,'gate');
 const routeLedgerPath=path.join(root,'routes.json');
 fs.writeFileSync(routeLedgerPath,JSON.stringify({schema:'evercraft.direct-door-readiness.v2',universal_fallback:{remote_mcp:'https://example.invalid/mcp'},products:[{slug:CENSUS.dispatcher,name:'fixture',state:'fixture_internal',direct_callable:false,preferred_route:registered?{mode:'registered_internal',registered_dispatcher:CENSUS.dispatcher}:{remote_mcp:'https://example.invalid/mcp'}}]}));
 const passport=new EvercraftPassport({stateDir:passportStateDir}),meter=new EvercraftMeter({stateDir:meterStateDir});
 const starts_at=new Date(Date.now()-60000).toISOString(),ends_at=new Date(Date.now()+3600000).toISOString();
 passport.issueGrant({grant_id:'grant_census',idempotency_key:'grant:census',subject_ref:actor,issuer_ref:'fixture:identity',product:CENSUS.product,scopes:[scope,CENSUS.read_scope,CENSUS.cancel_scope],resource_refs:[CENSUS.resource],starts_at,ends_at,authority_state:'verified_identity_authority',authority_receipt_ref:'fixture:grant'});
 if(capacity)meter.registerEntitlement({entitlement_id:'ent_census',idempotency_key:'ent:census',subject_ref:actor,product:CENSUS.product,metric:CENSUS.metric,limit:capacity,starts_at,ends_at,authority_state:'authoritative_verified',authority_receipt_ref:'fixture:owned-capacity'});
 const gate=new EvercraftExecutionGate({stateDir,passportStateDir,meterStateDir,routeLedgerPath});
 const resolvePrincipal=async session=>session==='verified-fixture'?{subject_ref:actor,expires_at:ends_at}:null;
 const admit=createResearchCensusAdmission({gate,resolvePrincipal,...pins});
 return {gate,meter,passport,passportStateDir,root,admit,resolvePrincipal,control:createResearchCensusControl({gate,resolvePrincipal})};
}
test('fixed Census request prepares real Passport permit and Meter reservation, never dispatch',async t=>{
 const f=fixture(t),r=await f.admit(request,'verified-fixture');
 assert.equal(r.status,'prepared');assert.equal(r.dispatch_allowed,false);assert.equal(r.execution_performed,false);
 const lease=f.gate.getLease(r.lease_id);assert.equal(lease.state,'prepared');assert.equal(lease.scope,CENSUS.scope);
 assert.equal(lease.request_fingerprint,r.request_fingerprint);assert.equal(lease.raw_request_stored,false);
 const meter=f.meter.getEntitlementState('ent_census');assert.equal(meter.reserved,1);assert.equal(meter.used,0);
 const retry=await f.admit(request,'verified-fixture');assert.equal(retry.status,'already_recorded');assert.equal(retry.lease_id,r.lease_id);
 assert.equal(f.meter.getEntitlementState('ent_census').reserved,1);
});
test('anonymous and arbitrary caller shell/path/root/source/actor fields never prepare',async t=>{
 const f=fixture(t);
 assert.equal((await f.admit(request,null)).reason,'authentication_required');
 for(const extra of [{shell:'ls'},{path:'/tmp'},{root_ids:['other']},{source_sha:'x'},{actor_ref:actor},{authorized:true}]){
  assert.equal((await f.admit({...request,...extra},'verified-fixture')).reason,'invalid_request');
 }
 assert.equal(f.meter.getEntitlementState('ent_census').reserved,0);
});
test('missing Passport scope and missing capacity fail closed',async t=>{
 const a=fixture(t,{scope:'research.other'});
 assert.equal((await a.admit(request,'verified-fixture')).reason,'scope_denied');
 const b=fixture(t,{capacity:0});
 assert.equal((await b.admit(request,'verified-fixture')).status,'held');
});
test('unregistered internal route cannot fall back to public MCP',async t=>{
 const f=fixture(t,{registered:false});
 assert.equal((await f.admit(request,'verified-fixture')).status,'held');
 assert.equal(f.meter.getEntitlementState('ent_census').reserved,0);
});
test('same request identity with changed trusted source pin cannot reuse reservation',async t=>{
 const f=fixture(t);assert.equal((await f.admit(request,'verified-fixture')).status,'prepared');
 const changed=createResearchCensusAdmission({gate:f.gate,resolvePrincipal:f.resolvePrincipal,...pins,sourceSha:'d'.repeat(40)});
 assert.equal((await changed(request,'verified-fixture')).reason,'request_identity_conflict');
 assert.equal(f.meter.getEntitlementState('ent_census').reserved,1);
});
test('concurrent retry reserves once, a different request cannot exceed the quota',async t=>{
 const f=fixture(t);
 const results=await Promise.all([f.admit(request,'verified-fixture'),f.admit(request,'verified-fixture')]);
 assert.equal(results.filter(r=>r.status==='prepared').length,1);assert.equal(results.filter(r=>r.status==='already_recorded').length,1);
 assert.equal((await f.admit({...request,request_id:'e'.repeat(32)},'verified-fixture')).status,'held');
 assert.equal(f.meter.getEntitlementState('ent_census').reserved,1);
});

test('authenticated status is redacted and cancellation releases unstarted reservation once',async t=>{
 const f=fixture(t);const p=await f.admit(request,'verified-fixture');
 assert.equal(p.status,'prepared');
 assert.deepEqual(await f.control.status(request,'verified-fixture'),{status:'recorded',lease_state:'prepared',execution_verified:false,receipt_available:false});
 assert.equal((await f.control.cancel(request,'verified-fixture')).status,'cancelled');
 assert.equal((await f.control.cancel(request,'verified-fixture')).status,'cancelled');
 assert.equal(f.meter.getEntitlementState('ent_census').reserved,0);
 assert.equal(f.gate.getLease(p.lease_id).state,'cancelled');
});
test('private control rejects anonymous, cross-actor and injected lease identifiers',async t=>{
 const f=fixture(t);await f.admit(request,'verified-fixture');
 for(const op of ['status','cancel']){
  assert.equal((await f.control[op](request,null)).status,'unavailable');
  assert.equal((await f.control[op]({...request,lease_id:'injected'},'verified-fixture')).status,'unavailable');
  const foreign=createResearchCensusControl({gate:f.gate,resolvePrincipal:async()=>({subject_ref:'user:other',expires_at:new Date(Date.now()+60000).toISOString()})});
  assert.equal((await foreign[op](request,{})).status,'unavailable');
 }
 assert.equal(f.meter.getEntitlementState('ent_census').reserved,1);
});
test('started leases cannot be cancelled and completion claims do not expose unverified evidence',async t=>{
 const f=fixture(t),p=await f.admit(request,'verified-fixture');
 const start=f.gate.startExecution({lease_id:p.lease_id,idempotency_key:'fixture:start',start_evidence_ref:'fixture:not-host-execution'});
 assert.equal(start.state,'started');
 assert.equal((await f.control.cancel(request,'verified-fixture')).status,'not_cancellable');
 f.gate.completeExecution({lease_id:p.lease_id,idempotency_key:'fixture:complete',outcome_evidence_ref:'private:fixture-artifact',outcome_state:'fixture'});
 const observed=await f.control.status(request,'verified-fixture');
 assert.deepEqual(observed,{status:'recorded',lease_state:'completed',execution_verified:false,receipt_available:false});
});

async function residentFixture(t,{admitted=true,capacity=true,readback=true,changeDuringAdmission=false,allocationBudgetOverride,cleanupMode='valid'}={}){
 const f=fixture(t),root=fs.mkdtempSync(path.join(os.tmpdir(),'census-goal-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const filePath=path.join(root,'goal.json'),grantId='grant_census';
 const binding=censusGoalBinding({request,actor,grantId,...pins});
 await createGoalStateFile(filePath,admitGoalPlan({state:createGoalState({goalKey:'fixture-goal',missionKey:'fixture-mission',objective:'candidate inventory',contextRefs:binding.contextRefs}),plan:[binding.plan]}));
 const counts={scanner:0,readback:0,capacity:0,finalize:[]};
 let changed=false;
 const h=c=>'sha256:'+c.repeat(64);
 const dispatch=createCensusResidentDispatch({gate:f.gate,...pins,
  verifyAdmission:async()=>{
   if(changeDuringAdmission&&!changed){
    changed=true;
    await mutateGoalState(filePath,state=>({...state,revision:state.revision+1,context_refs:[]}));
   }
   return admitted;
  },
  reserveOwnedCapacity:async identity=>{counts.capacity++;return {...identity,budget:allocationBudgetOverride??identity.budget,approved:capacity,resource_limits_enforced:true,network_disabled:true,source_read_only:true,zero_spend:true,allocation_receipt_ref:h('1'),expires_at:new Date(Date.now()+300000).toISOString(),finalize:async outcome=>{counts.finalize.push(outcome.state);
   if(outcome.state!=='completed')return;
   assert.equal(f.gate.getLease(binding.leaseId).state,'started');
   if(cleanupMode==='throw')throw Error('fixture release uncertain');
   return {...identity,allocation_receipt_ref:h('1'),verification_receipt_ref:outcome.receipt_ref,
    descendant_cleanup_verified:cleanupMode!=='descendants',capacity_released:cleanupMode!=='release',
    cleanup_receipt_ref:h('6'),...(cleanupMode==='identity'?{attempt_key:'wrong'}:{})};
  },run:async()=>{
   counts.scanner++;const state=await readGoalState(filePath);
   assert.equal(state.tasks[0].status,'executing');assert.equal(state.tasks[0].attempt_key,identity.attempt_key);
   assert.equal(f.gate.getLease(binding.leaseId).state,'started');
   return {...identity,receipt_ref:h('2'),output_sha256:h('3'),input_manifest_sha256:h('4')};
  }};},
  verifyIndependentReadback:async identity=>{counts.readback++;return {...identity,verified:readback,output_sha256:h('3'),input_manifest_sha256:h('4'),verification_receipt_ref:h('5')};}
 });
 return {...f,binding,filePath,counts,run:()=>dispatch({filePath,request,actor,grantId})};
}
test('resident prepares only after durable goal claim and completes only after independent fixture readback',async t=>{
 const f=await residentFixture(t);
 assert.equal(f.gate.getLease(f.binding.leaseId),null);
 assert.equal((await f.run()).status,'verified_candidate_inventory');
 assert.equal((await readGoalState(f.filePath)).tasks[0].status,'complete');
 assert.equal(f.gate.getLease(f.binding.leaseId).state,'completed');
 assert.equal(f.counts.scanner,1);assert.equal(f.counts.readback,1);assert.deepEqual(f.counts.finalize,['completed']);
 assert.equal((await f.run()).status,'held');assert.equal(f.counts.scanner,1);
});
test('resident denies missing admission and unverified resource allocation before scanner start',async t=>{
 const a=await residentFixture(t,{admitted:false});assert.equal((await a.run()).status,'held');assert.equal(a.counts.scanner,0);
 const b=await residentFixture(t,{capacity:false});assert.equal((await b.run()).status,'held');assert.equal(b.counts.scanner,0);
 assert.equal(b.gate.getLease(b.binding.leaseId),null);
});
test('resident retains unknown outcome on failed independent readback and never repeats attempt',async t=>{
 const f=await residentFixture(t,{readback:false});assert.equal((await f.run()).status,'held');
 assert.equal(f.gate.getLease(f.binding.leaseId).state,'started');
 assert.equal((await readGoalState(f.filePath)).tasks[0].recovery_hold.auto_replay_allowed,false);
 assert.deepEqual(f.counts.finalize,['unknown']);assert.equal((await f.run()).status,'held');assert.equal(f.counts.scanner,1);
});
test('resident concurrent attempts cannot launch scanner twice',async t=>{
 const f=await residentFixture(t);await Promise.all([f.run(),f.run()]);assert.equal(f.counts.scanner,1);
});

test('resident holds a goal changed during asynchronous admission before durable claim or capacity reservation',async t=>{
 const f=await residentFixture(t,{changeDuringAdmission:true});
 assert.equal((await f.run()).status,'held');
 const state=await readGoalState(f.filePath);
 assert.equal(state.tasks[0].attempt,0);
 assert.equal(state.tasks[0].status,'pending');
 assert.equal(f.counts.capacity,0);assert.equal(f.counts.scanner,0);
 assert.equal(f.gate.getLease(f.binding.leaseId),null);
 assert.equal(f.meter.getEntitlementState('ent_census').reserved,0);
});
 
function intakeFixture(t,{write=true}={}){
 const f=fixture(t),adapterActor='adapter:census-fixture',admissionReader='systemia:admission-fixture';
 const starts_at=new Date(Date.now()-60000).toISOString(),ends_at=new Date(Date.now()+3600000).toISOString();
 function grant(subject,scopes){f.passport.issueGrant({grant_id:'grant:'+subject,idempotency_key:'grant:'+subject,subject_ref:subject,issuer_ref:'fixture:identity',product:'evercraft-intake',scopes,starts_at,ends_at,authority_state:'verified_identity_authority',authority_receipt_ref:'fixture:grant'});}
 if(write)grant(adapterActor,['intake.write.agent']);
 grant(admissionReader,['intake.read','intake.admit']);
 const intake=new EvercraftIntakeFabric({stateDir:path.join(f.root,'intake'),passportStateDir:f.passportStateDir});
 const api=createCensusIntake({intake,gate:f.gate,...pins,adapterActor,admissionReader,resolvePrincipal:async context=>context==='verified-fixture'?{subject_ref:actor,expires_at:ends_at,identity_receipt_ref:'sha256:'+'e'.repeat(64)}:null});
 const binding=censusGoalBinding({request,actor,grantId:'grant_census',...pins});
 const candidateId='candidate_'+binding.leaseId;
 const accept=()=>intake.decideAdmission({candidate_id:candidateId,actor_ref:admissionReader,idempotency_key:'accept-fixture',decision:'accept',mission_ref:binding.leaseId,reason:'fixture admission',evidence_ref:'fixture:review',admitted_priority:'normal'});
 return {...f,api,intake,binding,candidateId,accept,admissionReader};
}
test('private Census intake creates an inert candidate once with no lease or Meter reservation',async t=>{
 const f=intakeFixture(t);
 const a=await f.api.submit(request,'verified-fixture');assert.equal(a.status,'received_for_admission');assert.equal(a.execution_authorized,false);
 const b=await f.api.submit(request,'verified-fixture');assert.equal(b.duplicate,true);
 assert.equal(f.gate.getLease(f.binding.leaseId),null);assert.equal(f.meter.getEntitlementState('ent_census').reserved,0);
 assert.equal(await f.api.acceptedPlan({request,actor,grantId:'grant_census'}),null);
 f.accept();
 const p=await f.api.acceptedPlan({request,actor,grantId:'grant_census'});
 assert.equal(p.mission_key,f.binding.leaseId);assert.equal(p.execution_authorized,false);
 const verify=f.api.verifyAdmission;
 assert.equal(await verify({mission_key:p.mission_key,goal_key:p.goal_key,work_key:p.plan[0].work_key,actor,grant_id:'grant_census',request_fingerprint:f.binding.fingerprint,request}),true);
 assert.equal(await verify({mission_key:p.mission_key,goal_key:p.goal_key,work_key:p.plan[0].work_key,actor,grant_id:'grant_census',request_fingerprint:'sha256:'+'a'.repeat(64),request}),false);
 assert.equal(f.gate.getLease(f.binding.leaseId),null);
});
test('private Census intake denies unauthenticated callers, injected content and missing adapter grant',async t=>{
 const f=intakeFixture(t);
 assert.equal((await f.api.submit(request,null)).status,'held');
 assert.equal((await f.api.submit({...request,command:'ls'},'verified-fixture')).status,'held');
 assert.equal(f.intake.getCandidate(f.candidateId,{actor_ref:f.admissionReader}),null);
 const n=intakeFixture(t,{write:false});
 assert.equal((await n.api.submit(request,'verified-fixture')).status,'held');
 assert.equal(n.intake.getCandidate(n.candidateId,{actor_ref:n.admissionReader}),null);
});

const {createCensusGoalCheckpoint}=await import('./research-census-goal-checkpoint.mjs');
test('accepted Intake packet stages one canonical goal and repeated staging never resets state',async t=>{
 const f=intakeFixture(t),privateGoalDir=path.join(f.root,'goals');fs.mkdirSync(privateGoalDir,{mode:0o700});
 const stage=createCensusGoalCheckpoint({privateGoalDir,intakeApi:f.api,...pins});
 const args={request,actor,grantId:'grant_census'};
 await f.api.submit(request,'verified-fixture');
 assert.equal((await stage(args)).status,'held');assert.deepEqual(fs.readdirSync(privateGoalDir),[]);
 f.accept();
 assert.equal((await stage(args)).status,'goal_staged');
 const filePath=path.join(privateGoalDir,f.binding.leaseId+'.goal.json');
 const original=fs.readFileSync(filePath,'utf8');
 assert.equal((await stage(args)).status,'goal_already_exists');
 assert.equal(fs.readFileSync(filePath,'utf8'),original);
 assert.equal(f.gate.getLease(f.binding.leaseId),null);assert.equal(f.meter.getEntitlementState('ent_census').reserved,0);
});
test('accepted Intake goal passes real resident admission check before fixture execution',async t=>{
 const f=intakeFixture(t),privateGoalDir=path.join(f.root,'goals');fs.mkdirSync(privateGoalDir,{mode:0o700});
 const stage=createCensusGoalCheckpoint({privateGoalDir,intakeApi:f.api,...pins});
 const args={request,actor,grantId:'grant_census'};
 await f.api.submit(request,'verified-fixture');f.accept();await stage(args);
 const filePath=path.join(privateGoalDir,f.binding.leaseId+'.goal.json');
 const h=c=>'sha256:'+c.repeat(64);let runs=0;
 const dispatch=createCensusResidentDispatch({gate:f.gate,...pins,verifyAdmission:f.api.verifyAdmission,
 reserveOwnedCapacity:async identity=>({...identity,approved:true,resource_limits_enforced:true,network_disabled:true,source_read_only:true,zero_spend:true,allocation_receipt_ref:h('1'),expires_at:new Date(Date.now()+300000).toISOString(),finalize:async outcome=>({...identity,allocation_receipt_ref:h('1'),verification_receipt_ref:outcome.receipt_ref,descendant_cleanup_verified:true,capacity_released:true,cleanup_receipt_ref:h('6')}),run:async()=>{runs++;return {...identity,receipt_ref:h('2'),output_sha256:h('3'),input_manifest_sha256:h('4')};}}),
 verifyIndependentReadback:async identity=>({...identity,verified:true,output_sha256:h('3'),input_manifest_sha256:h('4'),verification_receipt_ref:h('5')})});
 assert.equal((await dispatch({...args,filePath})).status,'verified_candidate_inventory');assert.equal(runs,1);
 const finished=fs.readFileSync(filePath,'utf8');
 assert.equal((await stage(args)).goal_state,'complete');assert.equal(fs.readFileSync(filePath,'utf8'),finished);
 assert.equal((await dispatch({...args,filePath})).status,'held');assert.equal(runs,1);
});
test('goal checkpoint rejects unsafe storage and existing unrelated goal',async t=>{
 const f=intakeFixture(t),privateGoalDir=path.join(f.root,'goals');fs.mkdirSync(privateGoalDir,{mode:0o700});
 const stage=createCensusGoalCheckpoint({privateGoalDir,intakeApi:f.api,...pins});
 const args={request,actor,grantId:'grant_census'};
 await f.api.submit(request,'verified-fixture');f.accept();
 const file=path.join(privateGoalDir,f.binding.leaseId+'.goal.json');
 fs.writeFileSync(file,'{"goal_key":"unrelated"}',{mode:0o600});
 assert.equal((await stage(args)).status,'held');assert.equal(fs.readFileSync(file,'utf8'),'{"goal_key":"unrelated"}');
 fs.chmodSync(privateGoalDir,0o755);
 assert.equal((await stage(args)).status,'held');
});

const {createCensusGoalControl}=await import('./research-census-goal-control.mjs');
async function lifecycleFixture(t,{verified=true}={}){
 const f=intakeFixture(t),privateGoalDir=path.join(f.root,'goals');fs.mkdirSync(privateGoalDir,{mode:0o700});
 const stage=createCensusGoalCheckpoint({privateGoalDir,intakeApi:f.api,...pins});
 const args={request,actor,grantId:'grant_census'};
 await f.api.submit(request,'verified-fixture');f.accept();await stage(args);
 const filePath=path.join(privateGoalDir,f.binding.leaseId+'.goal.json');
 const h=c=>'sha256:'+c.repeat(64);let runs=0,reads=0,allowReadback=true;
 const verify=async identity=>{reads++;return {...identity,verified:verified&&allowReadback,output_sha256:h('3'),input_manifest_sha256:h('4'),verification_receipt_ref:h('5'),private_path:'/private/evidence'}};
 const dispatch=createCensusResidentDispatch({gate:f.gate,...pins,verifyAdmission:f.api.verifyAdmission,
 reserveOwnedCapacity:async identity=>({...identity,approved:true,resource_limits_enforced:true,network_disabled:true,source_read_only:true,zero_spend:true,allocation_receipt_ref:h('1'),expires_at:new Date(Date.now()+300000).toISOString(),finalize:async outcome=>({...identity,allocation_receipt_ref:h('1'),verification_receipt_ref:outcome.receipt_ref,descendant_cleanup_verified:true,capacity_released:true,cleanup_receipt_ref:h('6')}),run:async()=>{runs++;return {...identity,receipt_ref:h('2'),output_sha256:h('3'),input_manifest_sha256:h('4')};}}),
 verifyIndependentReadback:verify});
 const controls=createCensusGoalControl({gate:f.gate,privateGoalDir,resolvePrincipal:f.resolvePrincipal,verifyIndependentReadback:verify,...pins});
 return {...f,privateGoalDir,controls,stage,args,filePath,run:()=>dispatch({...args,filePath}),counts:()=>({runs,reads}),invalidate:()=>{allowReadback=false}};
}
test('queued cancellation is durable and prevents execution and restaging',async t=>{
 const f=await lifecycleFixture(t);
 assert.equal((await f.controls.status(request,'verified-fixture')).goal_state,'pending');
 assert.equal((await f.controls.cancelQueued(request,'verified-fixture')).status,'cancelled');
 assert.equal((await f.controls.cancelQueued(request,'verified-fixture')).status,'cancelled');
 assert.equal((await f.controls.status(request,'verified-fixture')).goal_state,'cancelled');
 assert.equal((await f.stage(f.args)).status,'goal_already_exists');
 assert.equal((await f.run()).status,'held');assert.equal(f.counts().runs,0);
 assert.equal(f.gate.getLease(f.binding.leaseId),null);
});
test('queued cancellation and dispatch race never both cancel and run',async t=>{
 const f=await lifecycleFixture(t);
 const [cancel,run]=await Promise.all([f.controls.cancelQueued(request,'verified-fixture'),f.run()]);
 assert.ok(!(cancel.status==='cancelled'&&f.counts().runs>0));
 assert.ok(f.counts().runs<=1);
 if(cancel.status==='cancelled')assert.equal(run.status,'held');
});
test('receipt retrieval requires complete goal and matching gate and revalidates private evidence',async t=>{
 const f=await lifecycleFixture(t);
 assert.equal((await f.controls.receipt(request,'verified-fixture')).status,'unavailable');
 assert.equal((await f.run()).status,'verified_candidate_inventory');
 assert.equal((await f.controls.cancelQueued(request,'verified-fixture')).status,'not_cancellable');
 const result=await f.controls.receipt(request,'verified-fixture');
 assert.equal(result.execution_verified,true);assert.equal(result.output_sha256,'sha256:'+'3'.repeat(64));
 assert.equal(Object.hasOwn(result,'private_path'),false);assert.equal(f.counts().reads,2);
 f.invalidate();assert.equal((await f.controls.receipt(request,'verified-fixture')).status,'unavailable');
});
test('private goal controls reject anonymous, injected and cross-actor requests',async t=>{
 const f=await lifecycleFixture(t);
 const foreign=createCensusGoalControl({gate:f.gate,privateGoalDir:f.privateGoalDir,resolvePrincipal:async()=>({subject_ref:'user:other',expires_at:new Date(Date.now()+60000).toISOString()}),verifyIndependentReadback:async()=>{throw Error('must not call')},...pins});
 for(const op of ['status','cancelQueued','receipt']){
  assert.equal((await f.controls[op](request,null)).status,'unavailable');
  assert.equal((await f.controls[op]({...request,goal_key:f.binding.leaseId},'verified-fixture')).status,'unavailable');
  assert.equal((await foreign[op](request,{})).status,'unavailable');
 }
 assert.equal((await f.controls.status(request,'verified-fixture')).goal_state,'pending');
});

const {observeCensusCommissioning}=await import('./research-census-commissioning-preflight.mjs');
test('commissioning preflight observes fixed local source digest and no execution authority',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'census-preflight-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const configDir=path.join(home,'.config/evercraft');fs.mkdirSync(configDir,{recursive:true,mode:0o700});
 const scanner=path.join(home,'evercraft-research-census.py');fs.writeFileSync(scanner,'# fixture: not executed\n',{mode:0o600});
 const config=path.join(configDir,'research-courier.json');
 fs.writeFileSync(config,JSON.stringify({wing:'nextgen-research',baseUrl:'https://fabric.systemiacommandcenters.com/api/internal/wing-courier',receiveTokenFile:'/private/token',receiverPrivateKeyFile:'/private/key',receiverSigningKeyFile:'/private/sign',destinationDir:path.join(home,'.local/share/evercraft/research-courier/custody'),senderVerifyPublicKeys:{'systemia-research':'/private/peer'}}),{mode:0o600});
 let observed=0;
 const r=await observeCensusCommissioning({home,wing:'nextgen-research',expectedRelease:pins.sourceSha,notBefore:Date.now()-1000,
 releaseObserver:()=>({status:'release_binding_observed'}),
 receiverObserver:async x=>{observed++;assert.equal(x.authorizeNetworkCheck,false);return {authenticatedRouteReady:false};}});
 assert.equal(r.status,'observation_only_not_commissioned');assert.match(r.scanner_sha256,/^sha256:[a-f0-9]{64}$/);
 assert.equal(r.scanner_reviewed,false);assert.equal(r.execution_authorized,false);assert.equal(r.host_changed,false);
 assert.equal(r.receiver_status,'network_check_not_requested');assert.equal(observed,1);
 assert.equal(JSON.stringify(r).includes('/private/'),false);assert.equal(JSON.stringify(r).includes(home),false);
 fs.unlinkSync(scanner);fs.symlinkSync(config,scanner);
 const z=await observeCensusCommissioning({home,wing:'nextgen-research',expectedRelease:pins.sourceSha,notBefore:Date.now()-1000,releaseObserver:()=>({status:'held'}),receiverObserver:async()=>({})});
 assert.equal(z.scanner_status,'held_missing_or_unsafe');assert.equal(z.scanner_sha256,null);
});
test('commissioning preflight refuses other wings and missing config without network call',async t=>{
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'census-preflight-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 let calls=0;const args={home,expectedRelease:pins.sourceSha,notBefore:Date.now()-1000,authorizeNetworkCheck:true,releaseObserver:()=>({status:'held'}),receiverObserver:async()=>{calls++;}};
 assert.equal((await observeCensusCommissioning({...args,wing:'fallen'})).status,'invalid_preflight');
 const r=await observeCensusCommissioning({...args,wing:'nextgen-research'});assert.equal(r.research_config_status,'held_missing_or_unsafe');assert.equal(calls,0);
});

// Exact physical profile participates in the request fingerprint and the
// resident's allocation equality gate. Fixture checks are not host enforcement.
test('census pins the physically commissioned memory, CPU and task ceilings',()=>{
 assert.equal(CENSUS.budget.max_memory_bytes,536870912);
 assert.equal(CENSUS.budget.cpu_quota_millicores,750);
 assert.equal(CENSUS.budget.max_tasks,32);
 assert.equal(CENSUS.budget.wall_seconds,120);
 assert.equal(CENSUS.budget.cpu_seconds,90);
});
test('resident holds absent or expanded physical ceilings before prepare or scanner invocation',async t=>{
 const {max_memory_bytes,...omitted}=CENSUS.budget;
 for(const allocationBudgetOverride of [omitted,{...CENSUS.budget,max_memory_bytes:1073741824},{...CENSUS.budget,cpu_quota_millicores:1000},{...CENSUS.budget,max_tasks:64}]){
  const f=await residentFixture(t,{allocationBudgetOverride});
  assert.equal((await f.run()).status,'held');assert.equal(f.counts.capacity,1);assert.equal(f.counts.scanner,0);
  assert.equal(f.gate.getLease(f.binding.leaseId),null);assert.equal(f.meter.getEntitlementState('ent_census').reserved,0);
  assert.deepEqual(f.counts.finalize,['not_dispatched']);
 }
});


test('resident holds uncertain release, surviving descendants or mismatched cleanup without replay',async t=>{
 for(const cleanupMode of ['throw','descendants','release','identity']){
  const f=await residentFixture(t,{cleanupMode});
  assert.equal((await f.run()).status,'held',cleanupMode);
  assert.equal(f.gate.getLease(f.binding.leaseId).state,'started');
  assert.equal((await readGoalState(f.filePath)).tasks[0].recovery_hold.auto_replay_allowed,false);
  assert.deepEqual(f.counts.finalize,['completed']);
  assert.equal((await f.run()).status,'held');
  assert.equal(f.counts.scanner,1);
 }
});

test('Compute start verifier reads real Gate and matches exact allocation evidence',async t=>{
 const f=fixture(t),p=await f.admit(request,'verified-fixture');
 const identity={lease_id:p.lease_id,request_fingerprint:p.request_fingerprint,mission_key:p.lease_id,
  goal_key:p.lease_id,work_key:CENSUS.capability,attempt_key:p.lease_id+':attempt:1',attempt:1,
  node:CENSUS.node,source_sha:pins.sourceSha,root_manifest_sha256:pins.rootManifestHash};
 const allocation='sha256:'+'1'.repeat(64),verify=createCensusComputeStartVerifier(f.gate);
 assert.equal(verify({...identity,allocation_receipt_ref:allocation}),false);
 const s=f.gate.startExecution({lease_id:p.lease_id,idempotency_key:'compute-start-fixture',
  start_evidence_ref:requestFingerprint({request:{...identity,allocation}})});
 assert.equal(s.state,'started');
 assert.equal(f.gate.getLease(p.lease_id).authorization_grant_id,'grant_census');
 assert.equal(verify({...identity,allocation_receipt_ref:allocation}),true);
 assert.equal(verify({...identity,allocation_receipt_ref:'sha256:'+'2'.repeat(64)}),false);
 assert.equal(verify({...identity,attempt_key:'wrong',allocation_receipt_ref:allocation}),false);
});

test('accepted private goal traverses real Gate and Compute lease with synthetic physical bindings',async t=>{
 const f=intakeFixture(t),privateGoalDir=path.join(f.root,'goals'),privateStateDir=path.join(f.root,'compute-private');
 fs.mkdirSync(privateGoalDir,{mode:0o700});fs.mkdirSync(privateStateDir,{mode:0o700});
 const args={request,actor,grantId:'grant_census'};
 await f.api.submit(request,'verified-fixture');f.accept();
 const stage=createCensusGoalCheckpoint({privateGoalDir,intakeApi:f.api,...pins});
 assert.equal((await stage(args)).status,'goal_staged');
 const filePath=path.join(privateGoalDir,f.binding.leaseId+'.goal.json'),leases=new Map();
 const h=c=>'sha256:'+c.repeat(64),events=[];
 const compute=createCensusPrivateLease({leases,nodeId:'evercraft-node002-nextgen',zeroCost:true,bindings:{
  privateStateDir,
  verifyAdmission:async x=>f.api.verifyAdmission({mission_key:x.mission_key,goal_key:x.goal_key,work_key:x.work_key,
   actor,grant_id:args.grantId,request_fingerprint:x.request_fingerprint,request}),
  verifyStart:createCensusComputeStartVerifier(f.gate),
  reservePhysical:async x=>{events.push('reserve');assert.equal(f.gate.getLease(f.binding.leaseId),null);
   assert.equal(fs.readdirSync(privateStateDir).length,1);
   return {...x,approved:true,resource_limits_enforced:true,network_disabled:true,source_read_only:true,zero_spend:true,
    allocation_receipt_ref:h('1'),expires_at:new Date(Date.now()+300000).toISOString()};},
  runPhysical:async x=>{events.push('run');assert.equal(f.gate.getLease(f.binding.leaseId).state,'started');
   assert.equal(f.meter.getEntitlementState('ent_census').used,1);
   return {...x,receipt_ref:h('2'),output_sha256:h('3'),input_manifest_sha256:h('4')};},
  finalizePhysical:async x=>{events.push('release');assert.equal(f.gate.getLease(f.binding.leaseId).state,'started');
   return {...x,capacity_released:true,descendant_cleanup_verified:true,cleanup_receipt_ref:h('6'),
    verification_receipt_ref:x.outcome.receipt_ref};}
 }});
 const dispatch=createCensusResidentDispatch({gate:f.gate,...pins,verifyAdmission:f.api.verifyAdmission,
  reserveOwnedCapacity:compute.reserve,verifyIndependentReadback:async x=>{events.push('readback');
   return {...x,verified:true,output_sha256:h('3'),input_manifest_sha256:h('4'),verification_receipt_ref:h('5')};}});
 assert.equal((await dispatch({...args,filePath})).status,'verified_candidate_inventory');
 assert.deepEqual(events,['reserve','run','readback','release']);
 assert.equal(leases.size,0);assert.deepEqual(fs.readdirSync(privateStateDir),[]);
 assert.equal(f.gate.getLease(f.binding.leaseId).state,'completed');
 assert.equal(f.gate.getLease(f.binding.leaseId).authorization_grant_id,'grant_census');
 assert.equal((await dispatch({...args,filePath})).status,'held');
 assert.deepEqual(events,['reserve','run','readback','release']);
 await compute.close();
});
