import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {inspectFlightSentinelContinuity} from '../systemia/organism/kaidance-flight-sentinel-continuity.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=(p)=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const registry=read('registry/kaidance-flight-sentinel-continuity.v1.json');

test('unified review source includes both complete trusted research references',()=>{
 const o=inspectFlightSentinelContinuity({root});
 assert.equal(o.tracked_projects,2);
 assert.equal(o.status,'source_only_review_required');
 assert.deepEqual(o.projects.map(p=>p.source_status),[
  'source_present_not_runtime_verified',
  'source_present_not_runtime_verified'
 ]);
 assert.ok(o.projects.every(p=>p.source_files_present===2&&p.source_files_missing===0));
 assert.ok(o.projects.every(p=>/^sha256:[a-f0-9]{64}$/.test(p.source_fingerprint)));
 assert.equal(o.research_execution_verified,false);
 assert.equal(o.independent_experiment_receipt_verified,false);
 assert.equal(o.systemia_mission_admission_verified,false);
 assert.equal(o.worker_dispatched,false);
 assert.equal(o.new_scheduler_created,false);
 assert.equal(o.live_aircraft_protection,false);
 assert.equal(o.live_network_protection,false);
});

test('historical source PRs align with explicit nonexecuting unified handoff contracts',()=>{
 const handoffs=[
  'research/flight-sentinel/v0_6/kaidance-research-handoff.v1.json',
  'research/flight-sentinel/infrastructure_guardian/v0_2/kaidance-research-handoff.v1.json'
 ].map(read);
 assert.deepEqual(handoffs.map(h=>h.existing_research_pr),[1882,2112]);
 assert.equal(new Set(handoffs.map(h=>h.project_key)).size,2);
 for (const [i,h] of handoffs.entries()){
  const p=registry.projects[i];
  assert.equal(h.project_key,p.project_key);
  assert.equal(h.existing_kaidance_lane,p.lane_key);
  assert.equal(h.kaidance_integration_review_pr,2689);
  assert.deepEqual(h.public_source_paths,p.source_files);
  assert.equal(h.canonical_anti_dormancy_issue,1426);
  assert.equal(h.private_systemia_admission_state,'not_verified');
  assert.equal(h.execution_receipt_state,'not_verified');
  assert.equal(h.worker_auto_dispatch_authorized,false);
  assert.equal(h.production_deployment_authorized,false);
  assert.equal(h.flight_or_network_controls_authorized,false);
  assert.equal(h.publication_authorized,false);
  assert.equal(h.source_presence_is_research_progress,false);
  assert.equal(h.independent_assurance_status,'not_certified');
  assert.ok(h.unresolved_safety_gates.length>=2);
 }
});

test('Kaidance retains one optional resident clock and never invents a timer',()=>{
 const cfg=read('systemia/core/resident-services.json');
 const services=cfg.services.filter(s=>s.service_key==='kaidance-company-heartbeat');
 assert.equal(services.length,1);
 assert.equal(services[0].mode,'cycle');
 assert.equal(services[0].cadence_seconds,300);
 assert.equal(services[0].optional_when_unconfigured,true);
 assert.equal(registry.heartbeat_seconds,300);
 assert.equal(registry.new_scheduler_authorized,false);
 assert.equal(registry.source_checks_only,true);
 assert.equal(registry.mission_admission_policy,'existing_systemia_authority_only');
});
