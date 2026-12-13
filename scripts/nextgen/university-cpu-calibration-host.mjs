// Trusted owner-local one-shot commissioning client. Never loads production
// Passport, credentials or route state. No reusable public dispatcher.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
process.umask(0o077);
const [source,round,ipc]=process.argv.slice(2);
const pin='b843c71af7aa73941e87dd861f1a75a0b1d6bf10';
const digest='65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b';
const sha=b=>'sha256:'+createHash('sha256').update(b).digest('hex');
const read=p=>{const s=fs.lstatSync(p);assert.ok(s.isFile()&&s.uid===process.getuid()&&!(s.mode&0o077)&&s.size<=100000);return fs.readFileSync(p)};
const json=p=>JSON.parse(read(p));
const ctl=(...a)=>execFileSync('/usr/bin/systemctl',['--user',...a],{encoding:'utf8',timeout:5000}).trim();
const store=path.join(round,'execution');
const privateDir=dir=>{assert.equal(fs.realpathSync(dir),dir);const s=fs.lstatSync(dir);assert.ok(s.isDirectory()&&s.uid===process.getuid()&&!(s.mode&0o077));};
privateDir(source);
assert.equal(execFileSync('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),pin);
const {EvercraftExecutionGate}=await import(pathToFileURL(source+'/systemia/execution-gate/gate.mjs').href);
const {prepareLocalTrainingHandoff,createLocalTrainingWorker,localTrainingLeaseBinding}=await import(pathToFileURL(source+'/systemia/boardroom/local-training-handoff.mjs').href);
const original=path.join(path.dirname(round),'institutional-training-calibration-001');
privateDir(original);privateDir(path.join(original,'execution'));
const prior=json(path.join(original,'commissioning.json'));
const priorOutcomeBytes=read(path.join(original,'execution/outcome.json'));
const priorOutcome=JSON.parse(priorOutcomeBytes);
const priorCleanup=json(path.join(original,'execution/cleanup.json'));
assert.equal(prior.round_id,'commissioning-training-calibration-001');
assert.equal(priorOutcome.lease_id,prior.lease_id);assert.equal(priorOutcome.gate_state,'completed');
assert.equal(priorOutcome.gateway_post_attempts,1);assert.equal(priorOutcome.private_grant_revoked,true);
assert.equal(priorCleanup.temporary_service_stopped,true);assert.equal(priorCleanup.production_process_unchanged,true);
assert.equal(priorOutcome.outcome_evidence_ref,'sha256:b92f78a9f8555574d8a6bf188cc5bbaf547ccd5b0e113d58dca01ccd11d236e3');
const fixture=fs.readFileSync(path.join(source,'systemia/university/fixtures/academy-experimental-design-001.mission.json'));
assert.equal(sha(fixture),prior.parent_mission_sha256);
const full=JSON.parse(fixture);
const selected=full.claims.filter(c=>c.claim_key==='a_rate_g_per_hour');
assert.equal(selected.length,1);
const mission={...full,mission_key:'academy-rate-calibration-001',title:'Academy rate calibration: one synthetic calculation',purpose:'Single-claim throughput calibration only; not a full Academy assessment.',claims:selected};
const fresh=prepareLocalTrainingHandoff({mission,agentId:'research-candidate',roundId:'commissioning-cpu-calibration-002',repoRoot:source});
const freshBinding=localTrainingLeaseBinding({handoff:fresh,repoRoot:source});
const expected={schema:'evercraft.university.commissioning-preparation.v1',release:pin,round_id:fresh.workerRequest.roundId,mission_sha256:sha(JSON.stringify(mission)),parent_mission_sha256:sha(fixture),packet_hash:fresh.workerRequest.packetHash,prompt_hash:fresh.workerRequest.promptHash,request_fingerprint:freshBinding.fingerprint,lease_id:freshBinding.leaseId,resource_ref:freshBinding.resource,prior_round_id:prior.round_id,prior_outcome_sha256:sha(priorOutcomeBytes),calibration_only:true,cpu_quota_percent:200,execution_authorized:false};
assert.notEqual(expected.lease_id,prior.lease_id);assert.notEqual(expected.request_fingerprint,prior.request_fingerprint);
if(ipc==='--prepare'){
 if(!fs.existsSync(round)){
  fs.mkdirSync(round,{mode:0o700});
  persist(path.join(round,'handoff.private.json'),fresh);
  persist(path.join(round,'commissioning.json'),expected);
 }
 privateDir(round);
 assert.ok(!fs.existsSync(store),'comparison already claimed; do not replay');
 assert.deepEqual(json(path.join(round,'commissioning.json')),expected);
 assert.deepEqual(json(path.join(round,'handoff.private.json')).workerRequest,fresh.workerRequest);
 assert.deepEqual(json(path.join(round,'handoff.private.json')).prepared,fresh.prepared);
 console.log(JSON.stringify(expected,null,2));
 process.exit(0);
}
for(const dir of [round,store,ipc])privateDir(dir);
const approvalBytes=read(path.join(store,'approval.json'));
const approval=JSON.parse(approvalBytes);
const allocationBytes=read(path.join(store,'allocation.json'));
const a=JSON.parse(allocationBytes);
const c=json(path.join(round,'commissioning.json'));
const handoff=json(path.join(round,'handoff.private.json'));
assert.deepEqual(c,expected);
assert.deepEqual(handoff.workerRequest,fresh.workerRequest);
assert.deepEqual(handoff.prepared,fresh.prepared);
assert.equal(handoff.dispatchAuthorized,false);
const b=localTrainingLeaseBinding({handoff,repoRoot:source});
const w=b.canonical.workerRequest;
assert.equal(w.roundId,'commissioning-cpu-calibration-002');
assert.equal(w.agentId,'research-candidate');
assert.equal(b.fingerprint,expected.request_fingerprint);
assert.equal(w.packetHash,c.packet_hash);assert.equal(w.promptHash,c.prompt_hash);
for(const o of [approval,a,c]){assert.equal(o.lease_id,b.leaseId);assert.equal(o.round_id,w.roundId);assert.equal(o.request_fingerprint,b.fingerprint)}
assert.equal(approval.schema,'evercraft.university.owner-local-commissioning-approval.v1');
assert.equal(approval.uid,process.getuid());assert.equal(approval.scope,'one synthetic local inference');assert.equal(approval.production_authority,false);
assert.equal(approval.source,pin);assert.equal(a.source,pin);assert.equal(a.model_digest,digest);assert.equal(approval.model_digest,digest);
assert.equal(a.scope,'private_owner_local_commissioning_only');
assert.ok(Date.now()/1000-approval.approved_at>=0&&Date.now()/1000-approval.approved_at<90);
assert.equal(a.cpu_quota_percent,200);assert.equal(a.model,'qwen2.5:1.5b');assert.equal(a.structured_profile,'university-training-json-v1');
assert.equal(a.private_network_observed,true);assert.equal(a.unauthorized_request_blocked,true);
assert.ok(/^evercraft-university-round-[a-f0-9]{32}\.service$/.test(a.unit));
assert.ok(a.group.startsWith('/')&&path.basename(a.group)===a.unit&&!a.group.split('/').includes('..'));
const leaf=path.join('/sys/fs/cgroup',a.group);
const readKernel=p=>fs.readFileSync(p,'utf8').trim();
function verifyPhysical(){
 const state=()=>Object.fromEntries(ctl('show',a.unit,'-p','ActiveState','-p','MainPID','-p','ControlGroup','-p','InvocationID').split('\n').map(x=>x.split('=')));
 const x=state();
 assert.equal(x.ActiveState,'active');assert.equal(x.MainPID,String(a.worker_pid));assert.equal(x.ControlGroup,a.group);assert.equal(x.InvocationID,a.invocation_id);
 for(const pid of [a.worker_pid,a.provider_pid]){assert.ok(Number.isSafeInteger(pid)&&pid>1);assert.equal(readKernel('/proc/'+pid+'/cgroup'),'0::'+a.group);}
 assert.equal(readKernel(leaf+'/memory.max'),'3221225472');assert.equal(readKernel(leaf+'/memory.swap.max'),'0');assert.equal(readKernel(leaf+'/pids.max'),'64');
 const [q,p]=readKernel(leaf+'/cpu.max').split(' ').map(Number);assert.ok(q===2*p&&q>0);
 assert.ok(readKernel(leaf+'/cgroup.events').split('\n').includes('populated 1'));assert.deepEqual(state(),x);
 assert.ok(Date.parse(new Date(a.expires_at*1000).toISOString())>Date.now()+230000);
}
verifyPhysical();
const socket=path.join(ipc,'g.sock');const ss=fs.lstatSync(socket);
assert.ok(ss.isSocket()&&ss.uid===process.getuid()&&!(ss.mode&0o077));
const token=read(path.join(ipc,'control.token')).toString();assert.match(token,/^[a-f0-9]{64}$/);
function persist(file,data){
 const fd=fs.openSync(file,'wx',0o600);
 try{fs.writeFileSync(fd,JSON.stringify(data)+'\n');fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 const d=fs.openSync(path.dirname(file),'r');try{fs.fsyncSync(d)}finally{fs.closeSync(d)}
}
const route=path.join(store,'routes.json');
persist(route,{schema:'evercraft.direct-door-readiness.v2',products:[{slug:'university-training',preferred_route:{registered_dispatcher:'university-training'},direct_callable:false}],scope:'private_owner_local_commissioning_only'});
for(const name of ['gate','passport','meter','receipts'])fs.mkdirSync(path.join(store,name),{mode:0o700});
const gate=new EvercraftExecutionGate({stateDir:path.join(store,'gate'),passportStateDir:path.join(store,'passport'),meterStateDir:path.join(store,'meter'),routeLedgerPath:route});
const actor='agent:owner-local-commissioning-worker',issuer='owner:local-terminal:'+process.getuid();
const grantId='grant:'+sha(b.leaseId).slice(7);
const grant=gate.passport.issueGrant({grant_id:grantId,idempotency_key:grantId,subject_ref:actor,issuer_ref:issuer,product:'systemia-university',scopes:['university.training.synthetic'],resource_refs:[b.resource],starts_at:new Date(Date.now()-1000).toISOString(),ends_at:new Date(a.expires_at*1000).toISOString(),authority_state:'manual_authorized',authority_receipt_ref:sha(approvalBytes),purpose:'one owner-approved synthetic local assessment',max_delegation_depth:0});
assert.equal(grant.state,'granted');
let posts=0,allocationVerified=false,privateGrantVerified=false,result=null,revoked=false;
const auth=()=>gate.passport.authorize({subject_ref:actor,product:'systemia-university',scope:'university.training.synthetic',resource_ref:b.resource});
function unixFetch(url,init={}){
 const u=new URL(url);
 assert.equal(u.origin,'http://127.0.0.1:4322');
 assert.ok((u.pathname==='/health'&&init.method==='GET')||(u.pathname==='/v1/infer'&&init.method==='POST'));
 if(init.method==='POST'){
  assert.equal(posts,0);
  // The native Gate must have consumed the single-use permit before dispatch.
  assert.equal(gate.getLease(b.leaseId).state,'started');
  assert.equal(auth().grant_id,grantId);
  verifyPhysical();
  posts++;
 }
 return new Promise((resolve,reject)=>{
  const req=http.request({socketPath:socket,path:u.pathname,method:init.method,headers:{...init.headers,connection:'close'},agent:false,signal:init.signal},res=>{
   let size=0;const chunks=[];
   res.on('data',chunk=>{size+=chunk.length;if(size>100000){req.destroy(Error('response_bound'));return}chunks.push(chunk)});
   res.on('error',reject);res.on('end',()=>resolve(new Response(Buffer.concat(chunks),{status:res.statusCode})));
  });
  req.on('error',reject);req.end(init.body);
 });
}
try{
 const authorized=auth();
 assert.equal(authorized.decision,'allow');assert.equal(authorized.grant_id,grantId);
 privateGrantVerified=true;
 const prepared=gate.prepareExecution({lease_id:b.leaseId,idempotency_key:b.leaseId+':prepare',actor_ref:actor,passport_product:'systemia-university',scope:'university.training.synthetic',resource_ref:b.resource,specialist_slug:'university-training',route_mode:'registered_internal',request_fingerprint:b.fingerprint});
 assert.equal(prepared.state,'prepared');assert.equal(prepared.duplicate??false,false);
 const worker=createLocalTrainingWorker({gate,repoRoot:source,receiptDir:path.join(store,'receipts'),controlToken:token,fetchImpl:unixFetch,trainingTimeoutMs:225000,verifyAllocation:async binding=>{
  verifyPhysical();assert.equal(auth().grant_id,grantId);
  assert.equal(binding.lease_id,b.leaseId);assert.equal(binding.actor_ref,actor);assert.equal(binding.request_fingerprint,b.fingerprint);assert.equal(binding.round_id,w.roundId);assert.equal(binding.agent_id,w.agentId);assert.equal(binding.provider,'ollama');
  allocationVerified=true;
  return {...binding,approved:true,human_gate_approved:true,owned_allocation_active:true,local_only:true,zero_spend_only:true,isolated_data:true,resource_limits_enforced:true,allocation_receipt_ref:sha(allocationBytes),model:a.model,expires_at:new Date(a.expires_at*1000).toISOString()};
 }});
 result=await worker({handoff,actorRef:actor});
 if(result.status==='attempt_recorded_pending_independent_review'){
  assert.equal(posts,1);assert.equal(gate.getLease(b.leaseId).state,'completed');
  const bytes=read(path.join(store,'receipts',sha(b.leaseId).slice(7)+'.json'));
  assert.equal(sha(bytes),result.outcomeEvidenceRef);
 }else if(gate.getLease(b.leaseId)?.state==='prepared'&&posts===0){
  gate.cancelExecution({lease_id:b.leaseId,idempotency_key:b.leaseId+':cancel',reason:'commissioning_held_before_dispatch'});
 }
}catch(e){
 result={status:'held',reason:'commissioning_client_error',error_type:e?.name||'Error'};
 if(gate.getLease(b.leaseId)?.state==='prepared'&&posts===0){
  try{gate.cancelExecution({lease_id:b.leaseId,idempotency_key:b.leaseId+':cancel',reason:'commissioning_held_before_dispatch'})}catch{}
 }
}finally{
 const revocation=gate.passport.revokeGrant({grant_id:grantId,idempotency_key:grantId+':revoke',actor_ref:issuer,authority_state:'manual_authorized',authority_receipt_ref:sha(approvalBytes),reason:'single commissioning window closed'});
 revoked=revocation.state==='revoked'&&gate.passport.getGrantState(grantId).active===false;
 const outcome={schema:'evercraft.university.owner-local-round-outcome.v1',round_id:w.roundId,lease_id:b.leaseId,status:result?.status||'held',reason:result?.reason||null,gate_state:gate.getLease(b.leaseId)?.state||null,gateway_post_attempts:posts,allocation_verified:allocationVerified,private_grant_verified:privateGrantVerified,private_grant_revoked:revoked,review_status:result?.review?.status||null,benchmark_scores:result?.review?.benchmark?.scores||null,failure_stage:result?.failureStage||null,error_type:result?.errorType||result?.error_type||null,transport_receipt:result?.transportReceipt||result?.evidence?.transportReceipt||null,diagnostic_receipt:result?.diagnosticReceipt||null,outcome_evidence_ref:result?.outcomeEvidenceRef||null,gate_receipt:result?.gateReceipt||null,current_competency_verified:false,production_authority:false,continuous_dispatch_enabled:false};
 persist(path.join(store,'outcome.json'),outcome);
 console.log(JSON.stringify(outcome,null,2));
 assert.equal(revoked,true);
}
