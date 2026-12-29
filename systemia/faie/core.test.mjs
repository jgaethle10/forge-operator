import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFaieComparison,
  buildFaieInvestigation,
  inspectFaieWaterSelection,
  emptyFaieState,
  ingestFaieObservation,
  ingestWorldstateDispatch,
  publicFaieSnapshot,
  reconcileFaieSourceDimensions
} from './core.mjs';

const NOW = '2026-09-30T20:00:00.000Z';

function observation(overrides = {}) {
  return {
    observation_id: 'obs:yakima-water-1',
    source_system: 'official-water-feed',
    source_family: 'Yakima Basin Authority',
    observed_at: '2026-09-30T18:00:00.000Z',
    region_keys: ['yakima-wa'],
    domains: ['water', 'agriculture'],
    kind: 'irrigation_supply',
    evidence_state: 'verified',
    reliability: 0.94,
    anomaly_score: 0.78,
    summary: 'Yakima irrigation water availability is materially below the seasonal baseline.',
    provenance_refs: ['https://example.gov/yakima-water'],
    facts: { severity: 0.82 },
    ...overrides
  };
}

test('FAIE admits relevant evidence and preserves evidence state', () => {
  const result = ingestFaieObservation(emptyFaieState(), observation(), { now: NOW });
  assert.equal(result.decision.action, 'admitted');
  assert.equal(result.decision.signal.evidence_state, 'VERIFIED');
  assert.equal(result.decision.signal.decision_authority, false);
  assert.ok(result.decision.signal.dimensions.includes('water'));
  assert.ok(result.decision.signal.signal_score > 0.7);
});

test('FAIE ignores unrelated evidence without fabricating relevance', () => {
  const result = ingestFaieObservation(emptyFaieState(), observation({
    observation_id: 'obs:unrelated',
    domains: ['general'],
    kind: 'movie_release',
    summary: 'A film opened in theaters.',
    facts: {}
  }), { now: NOW });
  assert.equal(result.decision.action, 'ignored');
  assert.equal(Object.keys(result.state.signals).length, 0);
});

test('FAIE builds a scoped investigation with provenance and unknowns', () => {
  let state = emptyFaieState();
  state = ingestFaieObservation(state, observation(), { now: NOW }).state;
  state = ingestFaieObservation(state, observation({
    observation_id: 'obs:yakima-weather-2',
    source_system: 'weather-feed',
    source_family: 'National Weather Service',
    domains: ['weather', 'agriculture'],
    kind: 'heat_outlook',
    evidence_state: 'observed',
    reliability: 0.88,
    anomaly_score: 0.7,
    summary: 'Unusually high heat is affecting the Yakima growing region.',
    provenance_refs: ['https://weather.gov/example'],
    facts: { severity: 0.75 }
  }), { now: NOW }).state;

  const result = buildFaieInvestigation(state, {
    question: 'What current evidence could affect irrigation and crop resilience in Yakima?',
    region_keys: ['yakima-wa']
  }, { now: NOW });

  assert.equal(result.investigation.status, 'evidence_available');
  assert.ok(result.investigation.findings.length >= 1);
  assert.ok(result.investigation.coverage.independent_source_family_count >= 1);
  assert.equal(result.investigation.decision_authority, false);
  assert.ok(result.investigation.evidence_ledger[0].provenance_refs.length >= 1);
});

test('FAIE excludes evidence outside the requested time horizon', () => {
  let state = emptyFaieState();
  state = ingestFaieObservation(state, observation({
    observation_id: 'obs:stale-water',
    observed_at: '2026-07-01T18:00:00.000Z',
    summary: 'Old Yakima irrigation water observation.'
  }), { now: NOW }).state;

  const result = buildFaieInvestigation(state, {
    question: 'What current evidence affects Yakima irrigation?',
    region_keys: ['yakima-wa'],
    horizon_days: 7
  }, { now: NOW });

  assert.equal(result.investigation.status, 'insufficient_evidence');
  assert.equal(result.investigation.findings.length, 0);
  assert.equal(result.investigation.coverage.horizon_days, 7);
  assert.equal(result.investigation.coverage.horizon_start, '2026-09-23T20:00:00.000Z');
});

test('FAIE consumes only dispatches addressed to faie', () => {
  const ignored = ingestWorldstateDispatch(emptyFaieState(), {
    dispatch: { consumer: 'towi' },
    observation: observation()
  }, { now: NOW });
  assert.equal(ignored.decision.action, 'ignored');

  const admitted = ingestWorldstateDispatch(emptyFaieState(), {
    dispatch: { consumer: 'faie' },
    observation: observation()
  }, { now: NOW });
  assert.equal(admitted.decision.action, 'admitted');
});

test('public snapshot is bounded and contains no autonomous authority', () => {
  const result = ingestFaieObservation(emptyFaieState(), observation(), { now: NOW });
  const snapshot = publicFaieSnapshot(result.state);
  assert.equal(snapshot.signal_count, 1);
  assert.equal(snapshot.signals[0].publication_authority, false);
  assert.equal(snapshot.signals[0].decision_authority, false);
});


test('FAIE treats controlled-environment agriculture as a multi-domain evidence problem', () => {
  let state = emptyFaieState();
  state = ingestFaieObservation(state, observation(), { now: NOW }).state;

  const result = buildFaieInvestigation(state, {
    question: 'What current evidence could affect controlled-environment agriculture and greenhouse resilience in the Yakima Valley?',
    region_keys: ['yakima-wa'],
    asset_types: ['greenhouse'],
    horizon_days: 90
  }, { now: NOW });

  assert.ok(result.investigation.coverage.expected_dimensions.includes('water'));
  assert.ok(result.investigation.coverage.expected_dimensions.includes('energy'));
  assert.ok(result.investigation.coverage.expected_dimensions.includes('labor'));
  assert.ok(result.investigation.coverage.covered_dimensions.includes('water'));
  assert.ok(result.investigation.coverage.missing_dimensions.includes('energy'));
  assert.equal(result.investigation.coverage.decision_readiness, 'evidence_gaps');
  assert.equal(result.investigation.decision_packet.framework, 'SENSE_CHALLENGE_DECIDE');
  assert.equal(result.investigation.decision_packet.decide.human_review_required, true);
  assert.equal(result.investigation.decision_packet.decide.action_authority, false);
  assert.ok(result.investigation.evidence_needed.some((item) => /utility tariff/i.test(item)));
});


test('FAIE expands AgNormal-style regional food infrastructure into buildout evidence domains', () => {
  let state = emptyFaieState();
  state = ingestFaieObservation(state, observation(), { now: NOW }).state;

  const result = buildFaieInvestigation(state, {
    question: 'What evidence should shape site selection and regional food infrastructure using native living soil and natural light in Yakima?',
    region_keys: ['yakima-wa'],
    asset_types: ['regional food production infrastructure'],
    horizon_days: 90
  }, { now: NOW });

  const expected = result.investigation.coverage.expected_dimensions;
  for (const dimension of ['water', 'soil', 'energy', 'infrastructure', 'logistics', 'labor', 'economics', 'policy', 'crop_health', 'resilience']) {
    assert.ok(expected.includes(dimension), 'expected dimension ' + dimension);
  }
  assert.equal(result.investigation.coverage.decision_readiness, 'evidence_gaps');
  assert.ok(result.investigation.evidence_needed.some((item) => /soil series/i.test(item)));
  assert.ok(result.investigation.evidence_needed.some((item) => /land, construction/i.test(item)));
  assert.ok(result.investigation.evidence_needed.some((item) => /zoning, water rights/i.test(item)));
});


test('FAIE keeps a thesis assumption register without pretending related evidence is a verdict', () => {
  let state = emptyFaieState();
  state = ingestFaieObservation(state, observation(), { now: NOW }).state;

  const result = buildFaieInvestigation(state, {
    question: 'Should this regional food infrastructure thesis survive Yakima water constraints?',
    region_keys: ['yakima-wa'],
    thesis_assumptions: [
      'Yakima water availability can support the target production system.',
      { statement: 'Regional freight access keeps distribution practical.', criticality: 'high' }
    ]
  }, { now: NOW });

  assert.equal(result.investigation.thesis_memory.assumption_count, 2);
  const water = result.investigation.thesis_memory.assumptions[0];
  assert.equal(water.evaluation_state, 'related_evidence_present');
  assert.ok(water.related_signal_ids.length >= 1);
  assert.equal(water.verdict_authority, false);

  const freight = result.investigation.thesis_memory.assumptions[1];
  assert.equal(freight.evaluation_state, 'unknown');
  assert.equal(freight.criticality, 'high');
  assert.equal(result.investigation.thesis_memory.verdict_authority, false);
});


test('FAIE evidence acquisition queue turns missing dimensions into governed missions', () => {
  let state = emptyFaieState();
  state = ingestFaieObservation(state, observation(), { now: NOW }).state;

  const result = buildFaieInvestigation(state, {
    question: 'What evidence should shape regional food infrastructure using living soil and natural light in Yakima?',
    region_keys: ['yakima-wa'],
    asset_types: ['regional food production infrastructure']
  }, { now: NOW });

  const queue = result.investigation.evidence_acquisition_queue;
  assert.ok(queue.length >= 1);
  assert.ok(queue.some((item) => item.dimension === 'soil'));
  assert.ok(queue.every((item) => item.external_action_taken === false));
  assert.ok(queue.every((item) => item.human_or_separate_authority_required === true));
  assert.deepEqual(
    result.investigation.decision_packet.decide.evidence_acquisition_queue,
    queue
  );
});


test('FAIE comparative underwriting ranks evidence readiness without declaring site suitability', () => {
  let state = emptyFaieState();
  state = ingestFaieObservation(state, observation(), { now: NOW }).state;

  const result = buildFaieComparison(state, {
    question: 'Compare evidence readiness for regional food infrastructure.',
    asset_types: ['regional food production infrastructure'],
    candidates: [
      { label: 'Yakima', region_keys: ['yakima-wa'] },
      { label: 'Unknown Region', region_keys: ['unknown-region'] }
    ]
  }, { now: NOW });

  assert.equal(result.comparison.candidate_count, 2);
  assert.equal(result.comparison.decision_authority, false);
  assert.equal(result.comparison.candidates[0].site_suitability_verdict, null);
  assert.equal(result.comparison.candidates[0].investment_recommendation, null);
  assert.equal(result.comparison.evidence_readiness_order[0].label, 'Yakima');
  assert.match(result.comparison.interpretation, /not a site-suitability score/i);
});

test('explicit local geography is a hard evidence boundary even when words match', () => {
  let state = emptyFaieState();
  const local = {...observation(), observation_id:'region:yakima-only', region_keys:['yakima-wa'],
    summary:'Irrigation water drought and climate resilience for regional food infrastructure'};
  state = ingestFaieObservation(state, local, { now: NOW }).state;
  const outside = buildFaieInvestigation(state,{
    question:'Irrigation water drought and climate resilience for regional food infrastructure',
    region_keys:['tri-cities-wa'], asset_types:['regional food production infrastructure']
  },{now:NOW}).investigation;
  assert.equal(outside.findings.length,0,'matching prose must never become wrong-geography evidence');
  const inside = buildFaieInvestigation(state,{
    question:'Irrigation water drought and climate resilience for regional food infrastructure',
    region_keys:['yakima-wa'], asset_types:['regional food production infrastructure']
  },{now:NOW}).investigation;
  assert.equal(inside.findings.length,1);
  assert.equal(inside.decision_authority,false);
});


test('USDM caveats never imply soil, water-right, or crop measurements', () => {
  const input = observation({
    observation_id: 'usdm:yakima:test',
    source_family: 'us-drought-monitor-ndmc',
    domains: ['environment'],
    kind: 'usdm_county_weekly_drought_assessment',
    evidence_state: 'reported',
    summary: 'County drought classification; does not establish site soil condition, irrigation reliability, water rights, crop viability or buildability.',
    facts: {metric_metadata: {map_date:'2026-09-30',county_fips:'53077'}}
  });
  const admitted = ingestFaieObservation(emptyFaieState(), input,{now:NOW});
  assert.equal(admitted.decision.action,'admitted');
  assert.deepEqual(admitted.decision.signal.dimensions,['resilience']);
  assert.equal(admitted.decision.signal.evidence_state,'REPORTED');

  const staleState=structuredClone(admitted.state);
  staleState.signals[admitted.decision.signal.signal_id].dimensions=['water','soil','crop_health','resilience'];
  const repaired=reconcileFaieSourceDimensions(staleState);
  assert.equal(repaired.corrected,1);
  assert.deepEqual(repaired.state.signals[admitted.decision.signal.signal_id].dimensions,['resilience']);
  assert.deepEqual(staleState.signals[admitted.decision.signal.signal_id].dimensions,['water','soil','crop_health','resilience']);
  assert.equal(reconcileFaieSourceDimensions(repaired.state).corrected,0);

  const inv=buildFaieInvestigation(repaired.state, {
    question:'What water and soil evidence supports regional food infrastructure?',
    region_keys:['yakima-wa'],
    horizon_days:90
  },{now:NOW}).investigation;
  assert.ok(inv.coverage.covered_dimensions.includes('resilience'));
  assert.ok(!inv.coverage.covered_dimensions.includes('soil'));
  assert.ok(!inv.coverage.covered_dimensions.includes('water'));
  assert.ok(inv.coverage.missing_dimensions.includes('soil'));
});

test('coverage-aware selection retains eligible water evidence under weather crowd-out', () => {
  // Synthetic reproduction, not a diagnosis of the live store.
  const scope = {
    question: 'Yakima water irrigation and regional food production infrastructure',
    region_keys: ['yakima-wa'], horizon_days: 90
  };
  const water = ingestFaieObservation(emptyFaieState(), observation({
    observation_id: 'fixture:cap-water',
    evidence_state: 'observed', reliability: 0.75, anomaly_score: 0.15,
    summary: 'Yakima river gauge observation.',
    facts: { severity: 0.15 }
  }), { now: NOW });
  assert.equal(water.decision.action, 'admitted');
  const waterId = water.decision.signal.signal_id;
  const run = (state) => buildFaieInvestigation(state, scope, { now: NOW }).investigation;
  const alone = run(water.state);
  assert.ok(alone.findings.some(row => row.signal_id === waterId && row.dimensions.includes('water')));
  let state = water.state;
  for (let i = 0; i < 20; i++) {
    const alert = ingestFaieObservation(state, observation({
      observation_id: 'fixture:cap-alert-' + i,
      source_system: 'fixture-weather', source_family: 'nws-api',
      domains: ['weather', 'infrastructure'], kind: 'hazard_alert',
      summary: 'Yakima regional food production infrastructure hazard alert.',
      evidence_state: 'verified', reliability: 1, anomaly_score: 1,
      provenance_refs: ['https://example.gov/weather-fixture'],
      facts: { severity: 1 }
    }), { now: NOW });
    assert.equal(alert.decision.action, 'admitted');
    assert.ok(!alert.decision.signal.dimensions.includes('water'));
    state = alert.state;
    if (i === 18) {
      const beforeCap = run(state);
      assert.equal(beforeCap.findings.length, 20);
      assert.ok(beforeCap.findings.some(row => row.signal_id === waterId));
    }
  }
  const crowded = run(state);
  assert.equal(crowded.findings.length, 20);
  assert.equal(crowded.findings.filter(row => row.source_family === 'nws-api').length, 19);
  assert.equal(crowded.findings[0].source_family, 'nws-api');
  const selectedWater = crowded.findings.find(row => row.signal_id === waterId);
  assert.ok(selectedWater);
  assert.deepEqual(selectedWater.provenance_refs, water.decision.signal.provenance_refs);
  assert.equal(selectedWater.evidence_state, water.decision.signal.evidence_state);
  assert.equal(selectedWater.signal_score, water.decision.signal.signal_score);
  assert.ok(crowded.coverage.covered_dimensions.includes('water'));
  assert.ok(!crowded.coverage.missing_dimensions.includes('water'));
  assert.equal(crowded.decision_authority, false);
  assert.ok(state.signals[waterId], 'admitted water signal remains in state');
  assert.deepEqual(run(state).findings, crowded.findings, 'stable repeated selection');

  for (const override of [
    { observed_at: '2025-01-01T00:00:00.000Z' },
    { region_keys: ['unrelated-region'] },
    { signal_score: 0.1 }
  ]) {
    const excluded = structuredClone(state);
    Object.assign(excluded.signals[waterId], override);
    const result = run(excluded);
    assert.equal(result.findings.length, 20);
    assert.ok(result.findings.every(row => row.source_family === 'nws-api'));
    assert.ok(result.coverage.missing_dimensions.includes('water'));
    assert.ok(result.evidence_acquisition_queue.some(row => row.dimension === 'water'));
    assert.equal(result.decision_authority, false);
  }
});


test('owner water selection replay accounts for the actual horizon, relevance and score gates',()=>{
 const scope={question:'Yakima water irrigation',region_keys:['yakima-wa'],horizon_days:90};
 const initial=ingestFaieObservation(emptyFaieState(),observation({source_family:'usgs-water-data-api'}),{now:NOW}).state;
 const original=Object.values(initial.signals)[0];
 const state=structuredClone(initial);
 state.signals={good:{...original},old:{...original,observed_at:'2025-01-01T00:00:00.000Z'},
   unrelated:{...original,region_keys:['unrelated-region']},weak:{...original,signal_score:0.1},
   unclassified:{...original,dimensions:['resilience']}};
 const before=JSON.stringify(state);
 const diagnostic=inspectFaieWaterSelection(state,scope,{now:NOW});
 assert.deepEqual(diagnostic.counts,{water_in_store:4,water_source_signals:5,water_source_without_water_dimension:1,
   water_within_horizon:3,water_above_relevance_threshold:2,water_eligible:1,water_selected:1});
 const result=buildFaieInvestigation(state,scope,{now:NOW}).investigation;
 assert.equal(result.findings.filter(row=>row.dimensions.includes('water')).length,diagnostic.counts.water_selected);
 assert.equal(JSON.stringify(state),before);
 assert.equal(diagnostic.root_cause_verified,false);assert.equal(diagnostic.release_authority,false);
 assert.ok(!JSON.stringify(result).includes('private-water-selection-diagnostic'));
 assert.ok(!JSON.stringify(diagnostic).includes('Yakima'));
});
