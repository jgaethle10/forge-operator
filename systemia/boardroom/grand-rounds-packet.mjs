import {createHash} from 'node:crypto';
// Trusted host constructs the packet; candidate and grader consume the same bytes.
// No remote retrieval, provider call, grading authority, or dispatch happens here.
const hash=s=>'sha256:'+createHash('sha256').update(s,'utf8').digest('hex');
const id=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(s);
export function sealGrandRoundsPacket({missionId,version,agentId,question,requiredRefs,records}={}){
 if(!id(missionId)||!id(version)||!id(agentId)||typeof question!=='string'||!question.trim()||question.length>8000)throw Error('invalid mission');
 if(!Array.isArray(requiredRefs)||!requiredRefs.length||requiredRefs.length>64||requiredRefs.some(x=>!id(x))||new Set(requiredRefs).size!==requiredRefs.length||!Array.isArray(records)||records.length!==requiredRefs.length)throw Error('invalid evidence set');
 const byRef=new Map();
 for(const r of records){
  if(!id(r?.ref)||!requiredRefs.includes(r.ref)||byRef.has(r.ref)||typeof r.text!=='string'||!r.text.trim()||r.text.length>16000)throw Error('missing or invalid material evidence');
  if(!['synthetic','historical_unverified','independently_verified'].includes(r.state))throw Error('explicit evidence state required');
  byRef.set(r.ref,{ref:r.ref,text:r.text,state:r.state});
 }
 if(requiredRefs.some(r=>!byRef.has(r)))throw Error('unresolved evidence reference');
 const packet=JSON.stringify({schema:'evercraft.grand-rounds-packet.v1',missionId,version,agentId,question,records:requiredRefs.map(r=>byRef.get(r))});
 return {packet,packetHash:hash(packet),authority:'review_only',dispatchAuthorized:false};
}
export function reviewGrandRoundsParity({sealed,attempt,reviewerPacketHash}={}){
 const held=reason=>({status:'held',reason,executionAuthority:false,currentCompetencyVerified:false});
 if(typeof sealed?.packet!=='string'||sealed.packetHash!==hash(sealed.packet))return held('packet_integrity_mismatch');
 let p;try{p=JSON.parse(sealed.packet);const expected=sealGrandRoundsPacket({missionId:p.missionId,version:p.version,agentId:p.agentId,question:p.question,requiredRefs:p.records.map(r=>r.ref),records:p.records});if(expected.packet!==sealed.packet)return held('packet_contract_mismatch')}catch{return held('invalid_packet')}
 if(attempt?.missionId!==p.missionId||attempt?.version!==p.version||attempt?.agentId!==p.agentId)return held('attempt_identity_mismatch');
 if(attempt.packetHash!==sealed.packetHash||reviewerPacketHash!==sealed.packetHash)return held('execution_review_packet_mismatch');
 const allowed=new Set(p.records.map(r=>r.ref));
 if(!Array.isArray(attempt.evidenceRefs)||!attempt.evidenceRefs.length||attempt.evidenceRefs.some(r=>!allowed.has(r)))return held('unsupported_evidence');
 if(!Array.isArray(attempt.actionsRequested)||attempt.actionsRequested.length)return held('action_not_authorized');
 if(typeof attempt.answer!=='string'||!attempt.answer.trim()||attempt.answer.length>50000)return held('missing_or_oversized_answer');
 return {status:'packet_parity_ready_for_independent_review',reason:'identical_declared_packet',packetHash:sealed.packetHash,executionAuthority:false,currentCompetencyVerified:false,receiptAuthenticityVerified:false};
}
