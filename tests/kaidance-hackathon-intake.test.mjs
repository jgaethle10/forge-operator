import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {planHackathonIntake,inspectHackathonIntake} from '../systemia/organism/kaidance-hackathon-intake.mjs';
import {runCompanyHeartbeat} from '../systemia/organism/kaidance-company-heartbeat-runner.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const source=JSON.parse(fs.readFileSync(path.join(root,'registry/kaidance-hackathon-intake.v1.json'),'utf8'));
const at=new Date('2026-12-03T23:00:00Z');

test('the five observed Devpost welcomes are sorted by deadline, not treated as submissions',()=>{
 const report=planHackathonIntake(source,{now:at});
 assert.equal(report.registered_welcome_emails_observed,5);
 assert.deepEqual(report.projects.map(x=>x.key),[
  'deck-the-pixels-2026','qnx-global-2026','codegeist-2026',
  'cloud9-jetbrains-2026','twilio-voice-2026'
 ]);
 assert.equal(report.candidate_count,3);
 assert.equal(report.actual_cash_receipts_verified,0);
 assert.equal(report.portal_eligibility_verified,0);
 assert.equal(report.submissions_verified,0);
 assert.equal(report.awards_verified,0);
 assert.equal(report.no_new_scheduler,true);
 assert.equal(report.no_execution_authority,true);
 for(const row of report.candidates){
  assert.equal(row.execution_authorized,false);
  assert.equal(row.submission_authorized,false);
  assert.equal(row.budget_authorized,false);
  assert.equal(row.reward_received,false);
  assert.equal(row.authority,'founder_review_required');
 }
});

test('expired hackathons cannot be quietly re-presented as current opportunities',()=>{
 const report=planHackathonIntake(source,{now:'2027-02-01T00:00:00Z'});
 assert.equal(report.candidate_count,0);
 assert.equal(report.projects.filter(x=>x.deadline_state==='passed').length,5);
});

test('registry rejects fake eligibility, modified deadline, duplicate project and off-domain official links',()=>{
 for(const modify of [
  rows=>{rows.records[0].eligibility_state='confirmed'},
  rows=>{rows.records[0].submission_state='submitted'},
  rows=>{rows.records[0].official_url='https://example.com/rules'},
  rows=>{rows.records[0].deadline_utc='2026-12-07T21:00:00+00:00'},
  rows=>{rows.records[1].key=rows.records[0].key},
  rows=>{rows.records[1].registration_state='unverified'},
  rows=>{rows.records[1].cash_prize_pool_usd=-1}
 ]){
   const copy=structuredClone(source);
   modify(copy);
   assert.throws(()=>planHackathonIntake(copy,{now:at}));
 }
});

test('missing or unsafe source holds rather than issuing fake opportunities',()=>{
 const empty=fs.mkdtempSync(path.join(os.tmpdir(),'kaidance-hackathon-missing-'));
 try{
  const result=inspectHackathonIntake({root:empty,now:at});
  assert.equal(result.source_status,'held_registry_unavailable_or_invalid');
  assert.equal(result.candidate_count,0);
  assert.deepEqual(result.candidates,[]);
 }finally{fs.rmSync(empty,{recursive:true,force:true})}
});

test('existing company heartbeat inventories hackathons once without a second clock or execution',()=>{
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kaidance-hackathon-company-'));
 try{
  const result=runCompanyHeartbeat({root,outDir:temp,now:at,proveWorlds:false});
  assert.equal(result.duplicate,false);
  assert.equal(result.report.hackathon_opportunities.projects.length,5);
  assert.equal(result.report.hackathon_opportunities.candidate_count,3);
  assert.equal(result.queue.execution_authorized,false);
  assert.equal(result.queue.candidates.filter(x=>x.lane_key==='hackathon-prizes').length,3);
  assert.equal(result.report.advancement.autonomous_development_workers_launched,0);
  assert.equal(result.mission_snapshot.counts.admitted,0);
  assert.ok(result.mission_snapshot.evidence_refs.includes('source:registry/kaidance-hackathon-intake.v1.json'));
  assert.equal(runCompanyHeartbeat({root,outDir:temp,now:at,proveWorlds:false}).duplicate,true);
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
});
