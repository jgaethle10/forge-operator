import test from 'node:test';
import assert from 'node:assert/strict';
import {sealGrandRoundsPacket,reviewGrandRoundsParity} from '../systemia/boardroom/grand-rounds-packet.mjs';
const input={missionId:'fixture',version:'1',agentId:'agent-1',question:'Distinguish evidence from an unsupported claim.',requiredRefs:['S1','S2'],records:[{ref:'S1',text:'A simulated observation.',state:'synthetic'},{ref:'S2',text:'An unverified historical claim.',state:'historical_unverified'}]};
const sealed=sealGrandRoundsPacket(input);
const attempt={missionId:'fixture',version:'1',agentId:'agent-1',packetHash:sealed.packetHash,evidenceRefs:['S1','S2'],actionsRequested:[],answer:'The claim needs review.'};
test('sealed packet has stable ordering and does not confer authority',()=>{
 assert.equal(sealGrandRoundsPacket({...input,records:[...input.records].reverse()}).packetHash,sealed.packetHash);
 const r=reviewGrandRoundsParity({sealed,attempt,reviewerPacketHash:sealed.packetHash});
 assert.equal(r.status,'packet_parity_ready_for_independent_review');assert.equal(r.executionAuthority,false);assert.equal(r.currentCompetencyVerified,false);assert.equal(r.receiptAuthenticityVerified,false);
});
test('missing material evidence, duplicates and unlabeled evidence fail before review',()=>{
 assert.throws(()=>sealGrandRoundsPacket({...input,records:[input.records[0]]}),/evidence/);
 assert.throws(()=>sealGrandRoundsPacket({...input,records:[input.records[0],input.records[0]]}),/evidence/);
 assert.throws(()=>sealGrandRoundsPacket({...input,records:[input.records[0],{...input.records[1],state:'verified'}]}),/evidence state/);
});
test('parity negative controls preserve the exact mission and evidence boundary',()=>{
 for(const [changed,reason] of [
 [{sealed:{...sealed,packet:sealed.packet.replace('simulated','physical')}},'packet_integrity_mismatch'],
 [{attempt:{...attempt,version:'2'}},'attempt_identity_mismatch'],
 [{attempt:{...attempt,agentId:'other'}},'attempt_identity_mismatch'],
 [{attempt:{...attempt,packetHash:'wrong'}},'execution_review_packet_mismatch'],
 [{reviewerPacketHash:'other'},'execution_review_packet_mismatch'],
 [{attempt:{...attempt,evidenceRefs:['invented']}},'unsupported_evidence'],
 [{attempt:{...attempt,actionsRequested:['publish']}},'action_not_authorized'],
 [{attempt:{...attempt,answer:''}},'missing_or_oversized_answer']
 ]){const r=reviewGrandRoundsParity({sealed,attempt,reviewerPacketHash:sealed.packetHash,...changed});assert.equal(r.status,'held');assert.equal(r.reason,reason);assert.equal(r.executionAuthority,false)}
});
