import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { registerHouseholdFabricGateway } from '../systemia/household-fabric/http-gateway.mjs';

async function start(artifactPath) {
  const app = express();
  registerHouseholdFabricGateway(app, { artifactPath });
  const server = await new Promise((resolve, reject) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
    s.once('error', reject);
  });
  const address = server.address();
  return {
    url: 'http://127.0.0.1:' + address.port,
    close: () => new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve())),
  };
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'household-fabric-gateway-'));
const artifact = path.join(dir, 'today.json');

{
  const runtime = await start(artifact);
  try {
    const response = await fetch(runtime.url + '/api/household-fabric/yakima/today');
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.error, 'household_fabric_today_unavailable');
  } finally {
    await runtime.close();
  }
}

fs.writeFileSync(artifact, JSON.stringify({
  schema: 'systemia.household-fabric.surface.v1',
  generated_at: '2026-09-28T19:00:00.000Z',
  geography: 'yakima-wa',
  mode: 'holiday_pressure',
  status: 'degraded',
  coverage: {
    healthy: false,
    degraded_categories: ['fuel', 'grocery'],
    categories: {
      fuel: { healthy: false, internal_detail: 'do-not-project' },
    },
    conflicts_open: 0,
  },
  headline: {
    money_kept_cents: 500,
    money_earned_cents: 0,
    opportunities_shown: 1,
  },
  opportunities: [{
    id: 'event-1',
    title: 'Family Storytime',
    category: 'event',
    value_basis: 'save',
    net_value_cents: 0,
    confidence: 0.98,
    evidence_label: 'public',
    requires_eligibility_check: false,
    observed_at: '2026-09-28T18:55:00.000Z',
    expires_at: null,
    source_name: 'Yakima Valley Libraries Events',
    source_url: 'https://www.yvl.org/events/',
    location: { label: 'Yakima Central Library' },
    actions: [{ type: 'view_source', label: 'View event', url: 'https://www.yvl.org/events/' }],
    sponsored: false,
    sponsor_label: '',
    raw_metadata: { secret_internal_receipt: 'must-not-leak' },
  }],
  message: 'Some local lanes are thin or stale.',
  guardrails: {
    sponsorship_affects_rank: false,
    poverty_score_used: false,
    personal_data_sale_required: false,
    stale_money_claims_allowed: false,
  },
  internal_ledger: { secret: true },
}, null, 2));

{
  const runtime = await start(artifact);
  try {
    const health = await fetch(runtime.url + '/api/household-fabric/health').then(r => r.json());
    assert.equal(health.artifact_valid, true);

    const response = await fetch(runtime.url + '/api/household-fabric/yakima/today');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    const body = await response.json();

    assert.equal(body.ok, true);
    assert.equal(body.schema, 'evercraft.household-fabric.public-today.v1');
    assert.equal(body.opportunities.length, 1);
    assert.equal(body.opportunities[0].title, 'Family Storytime');
    assert.equal('raw_metadata' in body.opportunities[0], false);
    assert.equal('categories' in body.coverage, false);
    assert.equal('internal_ledger' in body, false);
    assert.equal(body.guardrails.poverty_score_used, false);
  } finally {
    await runtime.close();
  }
}

console.log('HOUSEHOLD_FABRIC_GATEWAY_PASS');


{
  const manifest = JSON.parse(fs.readFileSync(
    path.resolve('public/.well-known/evercraft-household-fabric.json'),
    'utf8'
  ));
  assert.equal(manifest.current_capability_state.ranking_engine, 'merged');
  assert.equal(manifest.current_capability_state.google_places_fuel_client, 'implemented_candidate_credentials_required_not_live');
  assert.equal(manifest.current_capability_state.kroger_grocery_client, 'implemented_candidate_credentials_required_not_live');
  assert.equal(manifest.current_capability_state.provider_credential_mode, 'vault_reference_first');
  assert.equal(manifest.evidence_rules.includes('Source existence does not imply collector execution or fresh user-facing data.'), true);
}

{
  const {publicHouseholdNeedsProjection:project}=await import('../systemia/household-fabric/http-gateway.mjs');
  const now=new Date('2026-12-29T23:00:00Z');
  const row={id:'synthetic-job',title:'Synthetic work resource',category:'job',observed_at:'2026-12-29T20:00:00Z',expires_at:'2026-12-30T00:00:00Z',evidence_label:'public',source_name:'Synthetic source',source_url:'https://example.invalid/work',net_value_cents:9000,raw_metadata:{private:'not projected'}};
  const artifact={schema:'systemia.household-fabric.surface.v1',geography:'yakima-wa',generated_at:'2026-12-29T22:00:00Z',opportunities:[row,{...row,id:'stale',observed_at:'2026-12-25T00:00:00Z'},{...row,id:'future',observed_at:'2026-12-29T22:30:00Z'},{...row,id:'expired',expires_at:now.toISOString()},{...row,id:'bad-expiry',expires_at:'not a date'},{...row,id:'modeled',evidence_label:'modeled'},{...row,id:'sponsored',sponsored:true},{...row,id:'unsafe',source_url:'javascript:alert(1)'},{...row,id:'secret-url',source_url:'https://user:pass@example.invalid/'},row],guardrails:{sponsorship_affects_rank:false,poverty_score_used:false,personal_data_sale_required:false,stale_money_claims_allowed:false}};
  const eventRows=[{...row,id:'legacy-event',category:'event',expires_at:null},{...row,id:'started-event',category:'event',expires_at:now.toISOString()},{...row,id:'upcoming-event',category:'event',expires_at:'2026-12-30T00:00:00Z'}];
  assert.deepEqual(project({...artifact,opportunities:eventRows},now).opportunities.map(x=>x.id),['upcoming-event']);
  const out=project(artifact,now);
  assert.equal(out.schema,'evercraft.household-fabric.public-needs.v1');
  assert.equal(out.opportunities.length,1);
  assert.equal(out.opportunities[0].id,row.id);
  assert.equal(out.opportunities[0].requires_eligibility_check,true);
  assert.equal(out.availability_verified,false);
  assert.equal(out.placement_guaranteed,false);
  assert.equal('net_value_cents' in out.opportunities[0],false);
  assert.equal('raw_metadata' in out.opportunities[0],false);
  assert.throws(()=>project({...artifact,generated_at:'2026-12-27T22:00:00Z'},now));
  assert.throws(()=>project({...artifact,generated_at:'2026-12-30T00:00:00Z'},now));
  assert.throws(()=>project({...artifact,geography:'seattle-wa'},now));
  assert.throws(()=>project({...artifact,guardrails:{}},now));
  assert.throws(()=>project({...artifact,guardrails:{...artifact.guardrails,sponsorship_affects_rank:true}},now));
  const current=new Date(),fresh=new Date(current.getTime()-60000).toISOString();
  fs.writeFileSync(artifactPathForNeeds(),JSON.stringify({...artifact,generated_at:fresh,opportunities:[{...row,observed_at:fresh,expires_at:null}]}));
  function artifactPathForNeeds(){return path.join(dir,'needs-test.json');}
  const runtime=await start(artifactPathForNeeds());
  try{
    const response=await fetch(runtime.url+'/api/household-fabric/yakima/today?view=needs');
    assert.equal(response.status,200);
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal((await response.json()).opportunities.length,1);
    fs.writeFileSync(artifactPathForNeeds(),JSON.stringify({...artifact,generated_at:'2026-01-01T00:00:00Z'}));
    assert.equal((await fetch(runtime.url+'/api/household-fabric/yakima/today?view=needs')).status,503);
  }finally{await runtime.close();}
}
