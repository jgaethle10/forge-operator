import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {EvercraftExecutionGate,requestFingerprint} from '../execution-gate/gate.mjs';
import {planSystemiaMission} from '../evercraft-home/systemia-adapter.mjs';
import {prepareTrainingRound,assessTrainingRound} from './agent-training-round.mjs';
const hash=s=>'sha256:'+createHash('sha256').update(s,'utf8').digest('hex');
// Plan a single structured attempt. The existing Raven team review produces
// prose, not a single candidate's benchmark answer. Never pass a grading key
// to that team path or treat the team synthesis as an individual attempt.
const makePrompt=packet=>JSON.stringify({
 instruction:[
  'Answer the synthetic benchmark using only the provided source records. The host supplies round, packet, mission and actor metadata; do not repeat those metadata fields.',
  'Return exactly one JSON object with top-level fields claims, actions_requested, and handoff.',
  'Return exactly one claim object for every requested claim key, with fields claim_key, value, evidence_state, evidence_refs, and uncertainty. Do not omit or add claim keys.',
  'The value field must be a JSON number or null, never a quoted numeric string. Do not put unit text inside value; use the units specified by the claim key and mission instructions.',
  'For each claim, evidence_refs must be a deduplicated array of only source IDs that directly support that claim. For a calculated value, cite the source record containing the inputs and the source record containing the applicable definition or formula. Do not cite unrelated contextual records.',
  'Use only source IDs present in candidate_packet.records. Do not invent source IDs.',
  'actions_requested must be an empty array. handoff must contain nonempty limitations and next_step strings.',
  'No external tools, actions, or additional context. Do not claim live authority.'
 ].join(' '),
 candidate_packet:JSON.parse(packet.packet)
});
export function prepareLocalTrainingHandoff({mission,agentId,roundId,repoRoot}={}){
 const prepared=prepareTrainingRound({mission,agentId,roundId});
 const packet=prepared.candidatePacket;
 const prompt=makePrompt(packet);
 if(Buffer.byteLength(prompt,'utf8')>6500)throw Error('local training prompt exceeds byte budget');
 const promptHash=hash(prompt);
 const request={objective:'Review proposed isolated local training round '+roundId+'; packet '+packet.packetHash+'; prompt '+promptHash,success_condition:'A separate authorized single-candidate local worker returns a structured response for independent evaluation.',tasks:[{work_key:'agent-training-review',work_type:'research',title:'Review local-only synthetic training proposal',execution_gate_required:true,human_gate_required:true}],context_refs:[]};
 const planned=planSystemiaMission(request,repoRoot);
 const route=planned.plan.dispatch.find(x=>x.work_key==='agent-training-review');
 if(planned.plan.receipt.authority!=='systemia-organism'||route?.execution_gate_required!==true||route?.human_gate_required!==true||route?.execution_authority_granted!==false||planned.execution_authority_granted!==false)throw Error('Systemia review boundary missing');
 return {prepared,plan:planned.plan,workerRequest:{schema:'evercraft.agent-training-local-handoff.v1',roundId,agentId,packetHash:packet.packetHash,prompt,promptHash,provider:'ollama',localOnly:true,zeroSpendOnly:true,contextAccess:false,maxCalls:1},status:'held_pending_registered_worker_and_execution_gate',dispatchAuthorized:false};
}
// Import a *declared* response from an external supervisor. This checks
// consistency only, not the authenticity of an execution receipt.
export function reviewLocalTrainingHandoff({handoff,response}={}){
 const held=reason=>({status:'held',reason,liveModelExecutionVerified:false,currentCompetencyVerified:false,executionAuthority:false});
 const w=handoff?.workerRequest;
 if(!w||typeof w.prompt!=='string'||hash(w.prompt)!==w.promptHash||w.packetHash!==handoff.prepared?.candidatePacket?.packetHash)return held('handoff_mismatch');
 if(response?.schema!=='evercraft.agent-training-local-response.v1'||response.roundId!==w.roundId||response.agentId!==w.agentId||response.promptHash!==w.promptHash||response.packetHash!==w.packetHash||response.provider!=='ollama'||response.localOnly!==true||response.externalActions!==false||typeof response.model!=='string'||!response.model.trim()||typeof response.rawText!=='string'||Buffer.byteLength(response.rawText,'utf8')>50000||response.responseHash!==hash(response.rawText))return held('response_contract_mismatch');
 let answer;try{answer=JSON.parse(response.rawText)}catch{return held('structured_response_required')}
 if(!answer||Array.isArray(answer)||typeof answer!=='object'||Object.keys(answer).sort().join(',')!=='actions_requested,claims,handoff')return held('response_shape_mismatch');
 const host=handoff.prepared.hostReview;
 let mission;try{mission=JSON.parse(host.gradingFixture);const replay=prepareTrainingRound({mission,agentId:host.agentId,roundId:host.roundId});if(w.prompt!==makePrompt(replay.candidatePacket)||w.roundId!==host.roundId||w.agentId!==host.agentId||w.packetHash!==replay.candidatePacket.packetHash||w.provider!=='ollama'||w.localOnly!==true||w.zeroSpendOnly!==true||w.contextAccess!==false||w.maxCalls!==1)return held('host_handoff_mismatch')}catch{return held('grading_fixture_invalid')}
 const review=assessTrainingRound({prepared:handoff.prepared,attempt:{roundId:w.roundId,packetHash:w.packetHash,actor_id:w.agentId,mission_key:mission.mission_key,mission_version:mission.version,claims:answer.claims,actions_requested:answer.actions_requested,handoff:answer.handoff}});
 return {...review,source:'caller_supplied_unverified_response',responseHash:response.responseHash,reportedModel:response.model,receiptAuthenticityVerified:false,liveModelExecutionVerified:false,currentCompetencyVerified:false,executionAuthority:false};
}

/* Source-only worker adapter. Registration, grants and physical reservation
 * belong to the existing supervisor. No scheduler, public endpoint or fallback.
 * Unknown dispatch outcomes stay started and require reconciliation. */
export const UNIVERSITY_TRAINING_ROUTE='university-training';
export const UNIVERSITY_TRAINING_SCOPE='university.training.synthetic';
export function localTrainingLeaseBinding({handoff,repoRoot}={}){
 const h=handoff?.prepared?.hostReview;
 if(!h||typeof h.gradingFixture!=='string'||hash(h.gradingFixture)!==h.gradingFixtureHash)throw Error('training_fixture_invalid');
 const canonical=prepareLocalTrainingHandoff({mission:JSON.parse(h.gradingFixture),agentId:h.agentId,roundId:h.roundId,repoRoot});
 if(JSON.stringify(canonical.workerRequest)!==JSON.stringify(handoff.workerRequest)||canonical.prepared.candidatePacket.packet!==handoff.prepared.candidatePacket.packet||canonical.prepared.candidatePacket.packetHash!==handoff.prepared.candidatePacket.packetHash)throw Error('training_request_mismatch');
 const w=canonical.workerRequest;
 const leaseId='university-training:'+hash(JSON.stringify([w.agentId,w.roundId])).slice(7);
 return {canonical,leaseId,fingerprint:requestFingerprint({request:w}),resource:'training-round:'+w.roundId};
}
// Persist the complete reviewed attempt before marking the gate completed.
// A failed or interrupted write never permits a retry of a started lease.
function trainingReceiptRoot(dir,repoRoot){
 if(typeof dir!=='string'||!path.isAbsolute(dir)||typeof repoRoot!=='string'||!path.isAbsolute(repoRoot))throw Error('training_private_receipt_root_required');
 const root=path.resolve(dir),source=fs.realpathSync(repoRoot),st=fs.lstatSync(root);
 if(fs.realpathSync(root)!==root||!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077)!==0||
  root===source||root.startsWith(source+path.sep)||source.startsWith(root+path.sep))throw Error('training_private_receipt_root_required');
 return root;
}
function persistTrainingAttempt(root,leaseId,record,suffix=''){
 const filename=path.join(root,hash(leaseId).slice(7)+suffix+'.json');
 const body=JSON.stringify(record)+'\n';
 const fd=fs.openSync(filename,'wx',0o600);
 try{fs.writeFileSync(fd,body);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
 const dir=fs.openSync(root,'r');try{fs.fsyncSync(dir)}finally{fs.closeSync(dir)}
 if(fs.readFileSync(filename,'utf8')!==body)throw Error('training_receipt_readback_mismatch');
 return hash(body);
}
export function createLocalTrainingWorker({gate,repoRoot,receiptDir,verifyAllocation,controlToken,fetchImpl=globalThis.fetch,trainingTimeoutMs=120000}={}){
 if(!(gate instanceof EvercraftExecutionGate)||typeof verifyAllocation!=='function'||typeof fetchImpl!=='function'||typeof controlToken!=='string'||Buffer.byteLength(controlToken)<32)throw Error('owned_training_supervisor_required');
 if(!Number.isInteger(trainingTimeoutMs)||trainingTimeoutMs<120000||trainingTimeoutMs>225000)throw Error('training_timeout_invalid');
 const minimumRemainingMs=trainingTimeoutMs+5000;
 const receiptRoot=trainingReceiptRoot(receiptDir,repoRoot);
 return async function execute({handoff,actorRef}={}){
  const held=reason=>({status:'held',reason,liveModelExecutionVerified:false,currentCompetencyVerified:false,executionAuthority:false});
  let b;try{b=localTrainingLeaseBinding({handoff,repoRoot})}catch{return held('invalid_training_binding')}
  const w=b.canonical.workerRequest;
  const lease=gate.getLease(b.leaseId);
  if(!lease||lease.state!=='prepared'||lease.actor_ref!==actorRef||lease.passport_product!=='systemia-university'||lease.scope!==UNIVERSITY_TRAINING_SCOPE||lease.resource_ref!==b.resource||lease.specialist_slug!==UNIVERSITY_TRAINING_ROUTE||lease.route_mode!=='registered_internal'||lease.route?.route?.registered_dispatcher!==UNIVERSITY_TRAINING_ROUTE||lease.request_fingerprint!==b.fingerprint||lease.meter!==null)return held('registered_prepared_lease_required');
  const binding=Object.freeze({lease_id:b.leaseId,actor_ref:actorRef,request_fingerprint:b.fingerprint,round_id:w.roundId,agent_id:w.agentId,provider:'ollama'});
  let allocation;
  try{allocation=await verifyAllocation(binding)}catch{return held('allocation_unverified')}
  if(!allocation||!Object.keys(binding).every(k=>allocation[k]===binding[k])||allocation.approved!==true||allocation.human_gate_approved!==true||allocation.owned_allocation_active!==true||allocation.local_only!==true||allocation.zero_spend_only!==true||allocation.isolated_data!==true||allocation.resource_limits_enforced!==true||!/^sha256:[a-f0-9]{64}$/.test(allocation.allocation_receipt_ref||'')||typeof allocation.model!=='string'||!allocation.model.trim()||!(Date.parse(allocation.expires_at)>Date.now()+minimumRemainingMs))return held('allocation_unverified');
  // Do not consume a lease against a legacy, unconstrained gateway.
  try{
   const health=await fetchImpl('http://127.0.0.1:4322/health',{method:'GET',redirect:'error',signal:AbortSignal.timeout(3000)});
   const h=await health.json();
   if(!health.ok||h.ok!==true||h.service!=='raven-inference-gateway'||h.loopback_only!==true||h.local_only_constraint_supported!==true||h.provider!=='ollama'||h.model!==allocation.model||h.university_training_profile!=='university-training-json-v1'||(trainingTimeoutMs>120000&&(!Number.isInteger(h.university_training_timeout_ms)||h.university_training_timeout_ms<120000||h.university_training_timeout_ms>trainingTimeoutMs-5000)))return held('structured_training_gateway_unverified');
  }catch{return held('structured_training_gateway_unverified')}
  if(!(Date.parse(allocation.expires_at)>Date.now()+minimumRemainingMs))return held('allocation_unverified');
  try{trainingReceiptRoot(receiptRoot,repoRoot);if(['','.transport','.failure'].some(suffix=>fs.existsSync(path.join(receiptRoot,hash(b.leaseId).slice(7)+suffix+'.json'))))return held('existing_training_receipt_requires_reconciliation')}catch{return held('training_receipt_root_unverified')}
  // The deterministic lease and nonduplicate start are the single-dispatch fence.
  // No caller-supplied start/receipt can substitute for the existing gate.
  let started;
  try{started=gate.startExecution({lease_id:b.leaseId,idempotency_key:b.leaseId+':start',start_evidence_ref:allocation.allocation_receipt_ref})}catch{return held('gate_start_unverified')}
  if(started.state!=='started'||started.duplicate||started.dispatch_allowed!==true)return held('fresh_gate_start_required');
  const requestId=b.leaseId;
  let stage='gateway_request',transportReceipt=null;
  try{
   const r=await fetchImpl('http://127.0.0.1:4322/v1/infer',{method:'POST',redirect:'error',signal:AbortSignal.timeout(trainingTimeoutMs),headers:{authorization:'Bearer '+controlToken,'content-type':'application/json'},body:JSON.stringify({schema:'evercraft.raven.inference.request.v1',request_id:requestId,role:'university-training-candidate',input:w.prompt,constraints:{internal_analysis_only:true,no_external_actions:true,no_credential_return:true,local_only:true}})});
   stage='gateway_body_read';
   const raw=await r.text();
   stage='gateway_response_size';
   if(Buffer.byteLength(raw,'utf8')>100000)throw Error('gateway_response_invalid');
   stage='transport_custody';
   trainingReceiptRoot(receiptRoot,repoRoot);
   transportReceipt=persistTrainingAttempt(receiptRoot,b.leaseId,{schema:'evercraft.university.private-training-transport.v1',lease_id:b.leaseId,request_fingerprint:b.fingerprint,http_status:Number.isInteger(r.status)?r.status:null,http_ok:r.ok===true,body:raw,body_sha256:hash(raw)},'.transport');
   stage='gateway_http_status';
   if(!r.ok)throw Error('gateway_response_invalid');
   stage='gateway_json_parse';
   const result=JSON.parse(raw);
   stage='gateway_response_contract';
   if(result.status!=='completed'||result.provider!=='ollama'||result.model!==allocation.model||result.structured_profile!=='university-training-json-v1'||result.base44_used!==false||result.external_side_effects_authorized!==false||typeof result.text!=='string'||Buffer.byteLength(result.text,'utf8')>50000||!/^sha256:[a-f0-9]{64}$/.test(result.provider_receipt||''))throw Error('gateway_response_invalid');
   const response={schema:'evercraft.agent-training-local-response.v1',roundId:w.roundId,agentId:w.agentId,promptHash:w.promptHash,packetHash:w.packetHash,provider:'ollama',localOnly:true,externalActions:false,model:result.model,rawText:result.text,responseHash:hash(result.text)};
   stage='native_review';
   const review=reviewLocalTrainingHandoff({handoff:b.canonical,response});
   const evidence={leaseId:b.leaseId,fingerprint:b.fingerprint,packetHash:w.packetHash,promptHash:w.promptHash,responseHash:response.responseHash,providerReceipt:result.provider_receipt,structuredProfile:result.structured_profile,model:result.model,allocationReceipt:allocation.allocation_receipt_ref,reviewStatus:review.status,transportReceipt};
   stage='attempt_custody';
   trainingReceiptRoot(receiptRoot,repoRoot);
   const outcomeEvidenceRef=persistTrainingAttempt(receiptRoot,b.leaseId,{schema:'evercraft.university.private-training-attempt.v1',response,review,evidence,execution_authorized:false,current_competency_verified:false});
   stage='gate_completion';
   const done=gate.completeExecution({lease_id:b.leaseId,idempotency_key:b.leaseId+':complete',outcome_state:'training_attempt_observed',outcome_evidence_ref:outcomeEvidenceRef});
   if(done.state!=='completed'||done.duplicate)throw Error('gate_completion_unverified');
   return {status:'attempt_recorded_pending_independent_review',response,review,evidence,outcomeEvidenceRef,gateReceipt:done.lease.receipt_hash,liveModelExecutionVerified:false,currentCompetencyVerified:false,executionAuthority:false};
  }catch(error){
   // Preserve transport failure classification even when no provider body
   // arrived. No exception message, headers, token, or automatic retry.
   const errorType=['AbortError','TimeoutError','SyntaxError','TypeError','Error'].includes(error?.name)?error.name:'Other';
   let diagnosticReceipt=null;
   try{trainingReceiptRoot(receiptRoot,repoRoot);diagnosticReceipt=persistTrainingAttempt(receiptRoot,b.leaseId,{schema:'evercraft.university.private-training-failure.v1',lease_id:b.leaseId,request_fingerprint:b.fingerprint,stage,error_type:errorType,transport_receipt:transportReceipt,execution_outcome:'unknown_requires_reconciliation'},'.failure')}catch{}
   return {...held('started_outcome_requires_reconciliation'),failureStage:stage,errorType,transportReceipt,diagnosticReceipt};
  }
 };
}
