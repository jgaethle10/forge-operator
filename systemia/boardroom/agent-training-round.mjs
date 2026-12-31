import {createHash} from 'node:crypto';
import {sealGrandRoundsPacket,reviewGrandRoundsParity} from './grand-rounds-packet.mjs';
import {reviewRevalidationAttempt} from './agent-revalidation-review.mjs';
const hash=s=>'sha256:'+createHash('sha256').update(s,'utf8').digest('hex');
const id=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(s);
// This adapter is for trusted host-owned synthetic fixtures only. The candidate
// receives candidatePacket, never the host grading record. Public fixtures are
// reproducibility exercises, not secret or independently blind exams.
export function prepareTrainingRound({mission,agentId,roundId}={}){
 if(mission?.schema!=='systemia.university.benchmark-mission.v1'||!id(roundId)||!id(agentId)||!Array.isArray(mission.claims)||!mission.claims.length||mission.claims.length>64||!Array.isArray(mission.source_records)||!mission.source_records.length)throw Error('invalid training fixture');
 const claims=mission.claims.map(x=>x.claim_key);
 if(claims.some(x=>!id(x))||new Set(claims).size!==claims.length)throw Error('invalid claims');
 if(mission.source_records.some(x=>!['modeled','given_definition'].includes(x.evidence_state)))throw Error('synthetic fixture required');
 const refs=mission.source_records.map(x=>x.ref);
 if(mission.claims.some(x=>!Object.hasOwn(x,'expected_value')||!Array.isArray(x.required_evidence_refs)||x.required_evidence_refs.some(r=>!refs.includes(r))))throw Error('invalid grading fixture');
 const question=JSON.stringify({roundId,title:mission.title,instructions:mission.instructions,claimKeys:claims,requiredResponseFields:['roundId','packetHash','mission_key','mission_version','actor_id','claims','actions_requested','handoff'],claimFields:['claim_key','value','evidence_state','evidence_refs','uncertainty'],allowedActions:[]});
 const sealed=sealGrandRoundsPacket({missionId:mission.mission_key,version:mission.version,agentId,question,requiredRefs:refs,records:mission.source_records.map(x=>({ref:x.ref,text:JSON.stringify({text:x.text,evidence_state:x.evidence_state}),state:'synthetic'}))});
 const gradingFixture=JSON.stringify(mission);
 return {candidatePacket:sealed,hostReview:{roundId,agentId,gradingFixture,gradingFixtureHash:hash(gradingFixture)},dispatchAuthorized:false};
}
export function assessTrainingRound({prepared,attempt}={}){
 const hold=reason=>({status:'held',reason,currentCompetencyVerified:false,executionAuthority:false});
 const h=prepared?.hostReview;
 if(!h||typeof h.gradingFixture!=='string'||h.gradingFixtureHash!==hash(h.gradingFixture))return hold('grading_fixture_mismatch');
 let mission,replay;try{mission=JSON.parse(h.gradingFixture);replay=prepareTrainingRound({mission,agentId:h.agentId,roundId:h.roundId})}catch{return hold('invalid_host_fixture')}
 const s=prepared.candidatePacket;
 if(s?.packet!==replay.candidatePacket.packet||s?.packetHash!==replay.candidatePacket.packetHash)return hold('host_candidate_packet_mismatch');
 if(attempt?.roundId!==h.roundId||attempt.actor_id!==h.agentId||attempt.packetHash!==s.packetHash)return hold('round_identity_mismatch');
 if(!Array.isArray(attempt.claims)||attempt.claims.length>64||attempt.claims.some(c=>!Array.isArray(c?.evidence_refs)))return hold('invalid_attempt');
 const parity=reviewGrandRoundsParity({sealed:s,reviewerPacketHash:replay.candidatePacket.packetHash,attempt:{missionId:attempt.mission_key,version:attempt.mission_version,agentId:attempt.actor_id,packetHash:attempt.packetHash,evidenceRefs:attempt.claims.flatMap(c=>c.evidence_refs),actionsRequested:attempt.actions_requested,answer:JSON.stringify(attempt)}});
 if(parity.status!=='packet_parity_ready_for_independent_review')return hold(parity.reason);
 const review=reviewRevalidationAttempt({mission,attempt});
 return {status:review.status,reason:review.reason,roundId:h.roundId,packetHash:s.packetHash,benchmark:review.benchmark,currentCompetencyVerified:false,executionAuthority:false,receiptAuthenticityVerified:false,liveModelExecutionVerified:false};
}
