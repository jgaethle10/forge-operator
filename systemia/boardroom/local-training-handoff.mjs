import {createHash} from 'node:crypto';
import {planSystemiaMission} from '../evercraft-home/systemia-adapter.mjs';
import {prepareTrainingRound,assessTrainingRound} from './agent-training-round.mjs';
const hash=s=>'sha256:'+createHash('sha256').update(s,'utf8').digest('hex');
// Plan a single structured attempt. The existing Raven team review produces
// prose, not a single candidate's benchmark answer. Never pass a grading key
// to that team path or treat the team synthesis as an individual attempt.
const makePrompt=packet=>JSON.stringify({instruction:'Answer the synthetic benchmark using only the provided source records. The host supplies round, packet, mission and actor metadata; do not repeat those metadata fields. Return exactly one JSON object with claims, actions_requested (empty array), and handoff (limitations and next_step). No external tools, actions, or additional context. Do not claim live authority.',candidate_packet:JSON.parse(packet.packet)});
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
