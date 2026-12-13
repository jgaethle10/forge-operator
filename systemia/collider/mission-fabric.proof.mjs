import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { aggregateMissionSnapshotsFromConfig } from './mission-fabric.mjs';
import { KaidanceRuntime } from './runtime.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kaidance-mission-fabric-'));
const sources = path.join(root, 'sources');
const configPath = path.join(root, 'mission-sources.json');
const stateRoot = path.join(root, 'kaidance');
fs.mkdirSync(sources, { recursive: true });

const now = new Date('2026-09-25T06:30:00Z');

fs.writeFileSync(path.join(sources, 'legacy.json'), JSON.stringify({
  schema: 'evercraft.kaidance.mission-snapshot.v1',
  snapshot_ref: 'legacy-proof',
  observed_at: '2026-09-25T06:29:00Z',
  counts: { scanned: 10, changed: 2, admitted: 1, held: 1 },
  evidence_refs: ['legacy:evidence'],
}, null, 2));

fs.writeFileSync(configPath, JSON.stringify({
  schema: 'evercraft.kaidance.mission-fabric-config.v1',
  sources: [
    {
      source_key: 'legacy-rescue',
      path: 'sources/legacy.json',
      required: false,
      stale_after_seconds: 900,
    },
    {
      source_key: 'node001-field',
      path: 'sources/node001.json',
      required: true,
      stale_after_seconds: 900,
    },
    {
      source_key: 'remote-device-trust',
      path: 'sources/trust.json',
      required: false,
      stale_after_seconds: 900,
    },
  ],
}, null, 2));

const degraded = aggregateMissionSnapshotsFromConfig({
  configPath,
  allowedRoot: root,
  now,
});
assert.equal(degraded.snapshot.counts.scanned, 11);
assert.equal(degraded.snapshot.counts.changed, 3);
assert.equal(degraded.snapshot.counts.admitted, 1);
assert.equal(degraded.snapshot.counts.held, 2);
assert.equal(degraded.report.degraded_required_sources.length, 1);
assert.equal(degraded.report.degraded_required_sources[0].source_key, 'node001-field');

fs.writeFileSync(path.join(sources, 'node001.json'), JSON.stringify({
  schema: 'evercraft.kaidance.mission-snapshot.v1',
  snapshot_ref: 'node001-proof',
  observed_at: '2026-09-25T06:29:30Z',
  counts: { scanned: 1, changed: 1, admitted: 0, held: 1 },
  evidence_refs: ['node001:issue:175'],
}, null, 2));

fs.writeFileSync(path.join(sources, 'trust.json'), JSON.stringify({
  schema: 'evercraft.kaidance.mission-snapshot.v1',
  snapshot_ref: 'trust-proof',
  observed_at: '2026-09-25T06:29:45Z',
  counts: { scanned: 2, changed: 1, admitted: 0, held: 1 },
  safe_hold: { category: 'remote_device_trust', count: 2 },
  evidence_refs: ['sha256:' + '1'.repeat(64)],
}, null, 2));

const healthy = aggregateMissionSnapshotsFromConfig({
  configPath,
  allowedRoot: root,
  now,
});
assert.equal(healthy.snapshot.counts.scanned, 13);
assert.equal(healthy.snapshot.counts.changed, 4);
assert.equal(healthy.snapshot.counts.admitted, 1);
assert.equal(healthy.snapshot.counts.held, 3);
assert.equal(healthy.report.degraded_required_sources.length, 0);
assert.equal(healthy.report.accepted_count, 3);
assert.deepEqual(healthy.report.safe_holds, [
  { category: 'remote_device_trust', count: 2 },
]);

let clock = now;
const runtime = new KaidanceRuntime({
  root: stateRoot,
  missionFabricConfigPath: configPath,
  missionFabricAllowedRoot: root,
  heartbeatTargetSeconds: 300,
  graceSeconds: 90,
  clock: () => new Date(clock),
});
const cycle = await runtime.runOnce(clock);
assert.equal(cycle.ok, true);
assert.equal(cycle.cycle.counts.scanned, 13);
assert.equal(cycle.cycle.counts.changed, 4);
assert.equal(cycle.cycle.counts.admitted, 1);
assert.equal(cycle.cycle.counts.held, 3);
assert.equal(cycle.health.mission_fabric_enabled, true);
assert.equal(cycle.health.mission_fabric_degraded_required_sources, 0);
assert.deepEqual(cycle.health.safe_holds, [
  { category: 'remote_device_trust', count: 2 },
]);

// Persistent company holds are coverage, not a source delta. Legacy
// inputs and synthesized required-source holds must not be guessed as deltas.
const companyFile=path.join(sources,'company.json');
const company={
  schema:'evercraft.kaidance.mission-snapshot.v1',
  snapshot_ref:'company-accounting-proof',
  observed_at:now.toISOString(),
  counts:{scanned:94,changed:11,admitted:0,held:11},
  count_accounting:{
    schema:'evercraft.kaidance.company-review-accounting.v1',
    source_scanned:94,source_changed:0,outstanding_held:11,
    review_envelope_only:true,engineering_progress_implied:false
  },
  evidence_refs:[]
};
const config=JSON.parse(fs.readFileSync(configPath,'utf8'));
config.sources.push({source_key:'company',path:'sources/company.json',required:true});
fs.writeFileSync(configPath,JSON.stringify(config));
fs.writeFileSync(companyFile,JSON.stringify(company));
const combined=aggregateMissionSnapshotsFromConfig({configPath,allowedRoot:root,now});
assert.equal(combined.snapshot.counts.changed,15);
assert.equal(combined.snapshot.counts.held,14);
assert.deepEqual(combined.report.review_accounting,{
 schema:'evercraft.kaidance.mission-review-accounting.v1',
 known_company_source_changed:0,accounted_company_sources:1,
 unclassified_or_synthetic_sources:3,aggregate_changed_is_review_envelope:true,
 engineering_progress_implied:false
});
clock=new Date(now.getTime()+300000);
const reviewed=await runtime.runOnce(clock);
assert.equal(reviewed.ok,true);
assert.equal(reviewed.health.mission_review_accounting.known_company_source_changed,0);
assert.equal(reviewed.health.count_semantics,'mission_review_envelope_not_engineering_progress');
assert.equal(reviewed.cycle.counts.held,14);
fs.writeFileSync(companyFile,JSON.stringify({...company,count_accounting:{...company.count_accounting,source_changed:12}}));
const tampered=aggregateMissionSnapshotsFromConfig({configPath,allowedRoot:root,now:clock});
assert.equal(tampered.report.sources.find(s=>s.source_key==='company').status,'invalid');
assert.equal(tampered.report.review_accounting.accounted_company_sources,0);
assert.equal(tampered.report.review_accounting.unclassified_or_synthetic_sources,4);
assert.equal(tampered.report.degraded_required_sources[0].reason,'mission_snapshot_company_accounting_invalid');

console.log(JSON.stringify({
  ok: true,
  schema: 'evercraft.kaidance.mission-fabric-proof.v1',
  required_missing_becomes_hold: true,
  multiple_missions_aggregated: true,
  kaidance_consumed_fabric_directly: true,
  aggregate_counts: cycle.cycle.counts,
  safe_holds: cycle.health.safe_holds,
  degraded_required_sources_after_fix: cycle.health.mission_fabric_degraded_required_sources,
}, null, 2));

fs.rmSync(root, { recursive: true, force: true });
