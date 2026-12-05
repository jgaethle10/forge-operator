import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import path from 'node:path';

const repo=path.resolve(new URL('../',import.meta.url).pathname);
const read=p=>fs.readFileSync(path.join(repo,p),'utf8');
const registry=JSON.parse(read('systemia/core/resident-services.json'));
const byKey=new Map(registry.services.map(x=>[x.service_key,x]));

test('NextGen upgrade preserves active document lane while honoring RIVET egress freeze',()=>{
 assert.equal(registry.schema,'evercraft.systemia.resident-supervisor-config.v1');
 assert.equal(byKey.size,registry.services.length);
 const compute=JSON.parse(read('systemia/core/supervisor.evercraft.compute.json'));
 assert.deepEqual(compute.supervised_workflows.slice().sort(),[...byKey.keys()].sort(),
  'Yard Core manifest must enumerate every service in the canonical supervisor registry');
 const demand=byKey.get('kaidance-public-demand-documents');
 assert.ok(demand);
 assert.equal(demand.cadence_seconds,300);
 assert.equal(demand.optional_when_unconfigured,true);
 assert.equal(demand.env_args['--root'],'SYSTEMIA_PUBLIC_DEMAND_RESEARCH_ROOT');
 assert.equal(demand.env_args['--inbox'],'SYSTEMIA_PUBLIC_DEMAND_DOCUMENT_INBOX');
 for(const p of [demand.manifest,demand.executable])assert.ok(fs.existsSync(path.join(repo,p)),p);
 assert.equal(byKey.has('rivet-session-freshness'),false,
  'retired provider egress must never be scheduled after upgrade');
 assert.equal(compute.supervised_workflows.includes('rivet-session-freshness'),false);
});

test('private demand cycle survives with no outreach, payment or unadmitted browser refresh',()=>{
 const organism=read('systemia/compute/local-organism.mjs');
 const runtime=read('systemia/compute/runtime-node.mjs');
 const runner=read('systemia/revenue-desk/public-demand-document-cycle.mjs');
 const manifest=JSON.parse(read('systemia/revenue-desk/kaidance-public-demand-documents.workflow.json'));
 assert.match(organism,/publicDemandDocuments\s*=\s*false/);
 assert.match(organism,/EVERCRAFT_PUBLIC_DEMAND_DOCUMENTS_ADMISSION\s*===\s*'true'/);
 assert.match(organism,/public_demand_documents:true/);
 assert.match(runtime,/body\.input\?\.public_demand_documents\s*===\s*true/);
 assert.match(runtime,/SYSTEMIA_PUBLIC_DEMAND_RESEARCH_ROOT:/);
 assert.match(runtime,/SYSTEMIA_PUBLIC_DEMAND_DOCUMENT_INBOX:/);
 assert.doesNotMatch(runtime,/SYSTEMIA_PUBLIC_DEMAND_BROWSER_CACHE:/);
 assert.doesNotMatch(runtime,/SYSTEMIA_PUBLIC_DEMAND_BROWSER_SOURCE:/);
 assert.match(runner,/const flags=\{qualified:false,contact_authorized:false,execution_authorized:false,send_performed:false\}/);
 assert.equal(manifest.authority.outreach,false);
 assert.equal(manifest.authority.payment,false);
 assert.equal(manifest.claims.revenue,false);
});

test('retired RIVET remains frozen, unregistered and incapable of provider egress',()=>{
 const code=read('systemia/organism/rivet-session-freshness-runner.mjs');
 const manifest=JSON.parse(read('systemia/organism/rivet-session-freshness.workflow.json'));
 assert.match(code,/validateRefreshEndpoint\(_value\)\{return null;\}/);
 assert.equal(manifest.operational_network_requests_allowed,false);
 assert.equal(manifest.compatibility_bridge_retired,true);
 assert.equal(manifest.authority.use_base44_as_temporary_compatibility_bridge,false);
 assert.match(manifest.hold_state,/FROZEN_BY_FOUNDER/);
});

test('medical remains separate opt-in inside existing local organism and Core',()=>{
 const organism=read('systemia/compute/local-organism.mjs');
 const runtime=read('systemia/compute/runtime-node.mjs');
 const medical=byKey.get('kaidance-company-heartbeat');
 assert.equal(medical?.mode,'cycle');
 assert.equal(medical?.cadence_seconds,300);
 assert.equal(medical?.optional_when_unconfigured,true);
 assert.match(organism,/companyHeartbeatEnabled\s*=\s*false/);
 assert.match(organism,/medical_requires_existing_company_heartbeat/);
 assert.match(organism,/medicalDiscoveryEnabled\s*=\s*false/);
 assert.match(organism,/SYSTEMIA_MEDICAL_DISCOVERY_ENABLED\s*===\s*'true'/);
 assert.match(runtime,/prepareMedicalCoreBindings/);
 assert.match(runtime,/companyHeartbeat/);
 assert.match(runtime,/\.\.\.companyHeartbeat\.mission_sources/);
 assert.match(runtime,/\.\.\.medicalCoreBindings\.missionSources/);
});
