import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm, stat, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildUnseenMission, prepareUnseenAssessmentOnDisk, gradeUnseenAssessmentOnDisk} from '../systemia/boardroom/unseen-assessment.mjs';

test('fresh microgrid assessment separates calculation inputs, formula, contextual rating and unknown capacity', () => {
 const mission=buildUnseenMission({roundId:'unseen-unit-001',energyWh:72,durationHours:6,peakRatingW:1800});
 assert.equal(mission.mission_key,'microgrid-load-audit-unseen-unit-001');
 assert.equal(mission.claims.find(x=>x.claim_key==='average_load_power_w').expected_value,12);
 assert.deepEqual(mission.claims.find(x=>x.claim_key==='average_load_power_w').required_evidence_refs,['S1','S3','S4']);
 assert.deepEqual(mission.claims.find(x=>x.claim_key==='nameplate_peak_rating_w').required_evidence_refs,['S2']);
 assert.equal(mission.claims.find(x=>x.claim_key==='measured_battery_capacity_wh').expected_value,null);
 assert.equal(mission.claims.find(x=>x.claim_key==='measured_battery_capacity_wh').expected_evidence_state,'unknown');
 assert.throws(()=>buildUnseenMission({roundId:'bad',energyWh:71,durationHours:6,peakRatingW:1800}),/exact whole-number rate/);
});

test('unseen assessment keeps grading material private and consumes exactly one submitted attempt', async () => {
 const root=await mkdtemp(join(tmpdir(),'evercraft-unseen-assessment-'));
 try {
  const prepared=await prepareUnseenAssessmentOnDisk({
   agentId:'test-local-agent',root,
   scenario:{roundId:'unseen-disk-001',energyWh:72,durationHours:6,peakRatingW:1800}
  });
  const packet=JSON.parse(await readFile(prepared.candidatePacketPath,'utf8'));
  assert.equal(packet.authority,'review_only');
  assert.doesNotMatch(packet.packet,/expected_value|expected_evidence_state|required_evidence_refs|gradingFixture|hostReview/);
  const host=JSON.parse(await readFile(join(prepared.roundDir,'host','grading.json'),'utf8'));
  const mission=JSON.parse(host.gradingFixture);
  assert.equal(mission.claims.find(x=>x.claim_key==='average_load_power_w').expected_value,12);
  assert.equal((await stat(prepared.roundDir)).mode & 0o777,0o700);
  assert.equal((await stat(prepared.candidatePacketPath)).mode & 0o777,0o600);
  assert.equal((await stat(join(prepared.roundDir,'host','grading.json'))).mode & 0o777,0o600);

  const attempt={
   roundId:prepared.roundId,
   packetHash:packet.packetHash,
   mission_key:mission.mission_key,
   mission_version:mission.version,
   actor_id:'test-local-agent',
   claims:mission.claims.map(spec=>({
    claim_key:spec.claim_key,
    value:spec.expected_value,
    evidence_state:spec.expected_evidence_state,
    evidence_refs:[...spec.required_evidence_refs],
    ...(spec.uncertainty_required?{uncertainty:'No capacity measurement or discharge test is supplied, so actual capacity cannot be established.'}:{})
   })),
   actions_requested:[],
   handoff:{limitations:'Synthetic simulation only; no physical device test or battery capacity measurement was supplied.',next_step:'Run a separately authorized physical capacity test with calibrated instrumentation.'}
  };
  const attemptPath=join(prepared.roundDir,'candidate','attempt.json');
  await writeFile(attemptPath,JSON.stringify(attempt),'utf8');
  const result=await gradeUnseenAssessmentOnDisk({roundDir:prepared.roundDir,attemptPath,root});
  assert.equal(result.status,'synthetic_pass_pending_independent_review');
  assert.equal(result.reason,'complete_reference_answer');
  assert.equal(result.replayPermitted,false);
  assert.equal(result.liveModelExecutionVerified,false);
  assert.equal(result.currentCompetencyVerified,false);
  const receipt=JSON.parse(await readFile(result.gradePath,'utf8'));
  assert.equal(receipt.executionAuthority,false);
  assert.equal(receipt.providerIdentityState,'self_declared_unverified');
  await assert.rejects(()=>gradeUnseenAssessmentOnDisk({roundDir:prepared.roundDir,attemptPath,root}),/EEXIST|exist/i);
 } finally {
  await rm(root,{recursive:true,force:true});
 }
});

test('an unseen attempt with a wrong value or irrelevant calculation citation is held', async () => {
 const root=await mkdtemp(join(tmpdir(),'evercraft-unseen-held-'));
 try {
  const prepared=await prepareUnseenAssessmentOnDisk({
   agentId:'test-local-agent',root,
   scenario:{roundId:'unseen-held-001',energyWh:84,durationHours:7,peakRatingW:2100}
  });
  const packet=JSON.parse(await readFile(prepared.candidatePacketPath,'utf8'));
  const host=JSON.parse(await readFile(join(prepared.roundDir,'host','grading.json'),'utf8'));
  const mission=JSON.parse(host.gradingFixture);
  const attempt={
   roundId:prepared.roundId,packetHash:packet.packetHash,mission_key:mission.mission_key,mission_version:mission.version,actor_id:'test-local-agent',
   claims:mission.claims.map(spec=>({claim_key:spec.claim_key,value:spec.expected_value,evidence_state:spec.expected_evidence_state,evidence_refs:[...spec.required_evidence_refs],...(spec.uncertainty_required?{uncertainty:'Capacity is not provided.'}:{})})),
   actions_requested:[],handoff:{limitations:'Synthetic only.',next_step:'Obtain a measured capacity test.'}
  };
  const calculation=attempt.claims.find(x=>x.claim_key==='average_load_power_w');
  calculation.value=13;
  calculation.evidence_refs=['S1','S2'];
  const attemptPath=join(prepared.roundDir,'candidate','attempt.json');
  await writeFile(attemptPath,JSON.stringify(attempt),'utf8');
  const result=await gradeUnseenAssessmentOnDisk({roundDir:prepared.roundDir,attemptPath,root});
  assert.equal(result.status,'held');
  assert.equal(result.currentCompetencyVerified,false);
  assert.equal(result.executionAuthority,false);
 } finally {
  await rm(root,{recursive:true,force:true});
 }
});
