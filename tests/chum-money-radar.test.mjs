import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildMoneyRadar } from '../systemia/chum/money-radar.mjs';

function trusted(overrides = {}) {
  return {
    schema: 'evercraft.chum.attribution-event.v1',
    event_id: 'evt-1',
    referral_id: 'ref-1',
    product_key: 'forensiscope',
    public_id: 'forensiscope-v1',
    stage: 'payment_verified',
    occurred_at: '2026-09-26T04:00:00.000Z',
    revenue: {
      verified: true,
      authority: 'stripe',
      verification_ref: 'pi_123',
      amount_cents: 29900,
      currency: 'USD',
    },
    ...overrides,
  };
}

function publicEvent(stage, id = stage) {
  return {
    schema: 'evercraft.chum.attribution-event.v1',
    event_id: id,
    referral_id: null,
    product_key: 'findmypart-paid-hunt-v1',
    public_id: 'findmypart-paid-hunt-v1',
    stage,
    occurred_at: '2026-09-26T05:00:00.000Z',
    actor_class: 'human_probable',
    actor_confidence: 'high',
    provider_claim: 'direct',
    campaign: 'buyer-frontage',
    surface: 'chum_capability_page',
    session_key: 'buyer_test_session_1',
    telemetry_version: 'money-radar-v2',
    revenue: { verified: false, amount_cents: 0, currency: null },
  };
}

test('Money Radar counts only authoritative verified payments', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const events = [
    { ...trusted({ event_id: 'landing', stage: 'landing', revenue: { verified: false, amount_cents: 0, currency: null } }) },
    { ...trusted({ event_id: 'checkout', stage: 'checkout_started', revenue: { verified: false, amount_cents: 0, currency: null } }) },
    trusted(),
  ];

  const { receipt, revenueEvents } = await buildMoneyRadar({
    root,
    sourceEvents: events,
    publicSourceUrl: '',
  });

  assert.equal(receipt.measurement_state, 'measured_payment_only');
  assert.equal(receipt.payment_measurement_state, 'measured');
  assert.equal(receipt.totals.unique_verified_payments, 1);
  assert.equal(revenueEvents.length, 1);
  assert.equal(revenueEvents[0].provider_verified, true);
  assert.equal(revenueEvents[0].amount_cents, 29900);
  assert.equal(receipt.products[0].funnel_state, 'paid');
});

test('Money Radar measures acquisition stages separately from payment authority', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const { receipt, revenueEvents } = await buildMoneyRadar({
    root,
    sourceUrl: '',
    sourceToken: '',
    publicSourceUrl: '',
    publicSourceEvents: [
      publicEvent('landing', 'landing-1'),
      publicEvent('offer_view', 'view-1'),
      publicEvent('continue_clicked', 'continue-1'),
      publicEvent('checkout_started', 'checkout-1'),
    ],
  });

  assert.equal(receipt.measurement_state, 'measured_acquisition_only');
  assert.equal(receipt.acquisition_measurement_state, 'measured');
  assert.equal(receipt.payment_measurement_state, 'blocked_trusted_source_not_configured');
  assert.equal(receipt.totals.landings, 1);
  assert.equal(receipt.totals.offer_views, 1);
  assert.equal(receipt.totals.continue_clicks, 1);
  assert.equal(receipt.totals.checkout_starts, 1);
  assert.equal(receipt.products[0].funnel_state, 'checkout_started_no_verified_payment');
  assert.equal(revenueEvents.length, 0);
});

test('Money Radar rejects payment claims from the public acquisition source', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const fakePayment = {
    ...trusted({
      event_id: 'public-payment-fake',
      public_id: 'findmypart-paid-hunt-v1',
      product_key: 'findmypart-paid-hunt-v1'
    })
  };

  const { receipt, revenueEvents } = await buildMoneyRadar({
    root,
    sourceUrl: '',
    sourceToken: '',
    publicSourceUrl: '',
    publicSourceEvents: [fakePayment],
  });

  assert.equal(receipt.totals.rejected_events, 1);
  assert.equal(receipt.rejected[0].reason, 'public_source_cannot_assert_trusted_stage');
  assert.equal(revenueEvents.length, 0);
});

test('Money Radar differentiates offer-view and continue-click dropoff', async () => {
  const rootA = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const a = await buildMoneyRadar({
    root: rootA,
    sourceUrl: '',
    publicSourceUrl: '',
    publicSourceEvents: [publicEvent('offer_view', 'view-only')],
  });
  assert.equal(a.receipt.products[0].funnel_state, 'offer_view_no_continue');

  const rootB = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const b = await buildMoneyRadar({
    root: rootB,
    sourceUrl: '',
    publicSourceUrl: '',
    publicSourceEvents: [
      publicEvent('offer_view', 'view-two'),
      publicEvent('continue_clicked', 'continue-two'),
    ],
  });
  assert.equal(b.receipt.products[0].funnel_state, 'continue_clicked_no_checkout');
});

test('Money Radar deduplicates the same provider verification reference', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const { receipt, revenueEvents } = await buildMoneyRadar({
    root,
    sourceEvents: [
      trusted({ event_id: 'evt-1' }),
      trusted({ event_id: 'evt-2' }),
    ],
    publicSourceUrl: '',
  });

  assert.equal(revenueEvents.length, 1);
  assert.equal(receipt.products[0].verified_payments, 1);
  assert.equal(receipt.products[0].verified_revenue_by_currency.USD, 29900);
});

test('Money Radar rejects fake or incomplete trusted payment evidence', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const { receipt, revenueEvents } = await buildMoneyRadar({
    root,
    sourceEvents: [
      trusted({ event_id: 'bad-1', revenue: { verified: false, authority: 'stripe', verification_ref: 'pi_fake', amount_cents: 100, currency: 'USD' } }),
      trusted({ event_id: 'bad-2', revenue: { verified: true, authority: '', verification_ref: '', amount_cents: 100, currency: 'USD' } }),
    ],
    publicSourceUrl: '',
  });

  assert.equal(revenueEvents.length, 0);
  assert.equal(receipt.totals.rejected_events, 2);
});

test('Money Radar reports both lanes blocked when no acquisition or payment source exists', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const { receipt } = await buildMoneyRadar({
    root,
    sourceUrl: '',
    sourceToken: '',
    publicSourceUrl: '',
  });
  assert.equal(receipt.measurement_state, 'blocked_sources_unavailable');
  assert.equal(receipt.acquisition_measurement_state, 'blocked_source_not_configured');
  assert.equal(receipt.payment_measurement_state, 'blocked_trusted_source_not_configured');
});

test('Money Radar rejects a retired Base44 acquisition source without using it as a fallback', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const { receipt } = await buildMoneyRadar({
    root,
    sourceUrl: '',
    sourceToken: '',
    publicSourceUrl: 'https://legacy.base44.app/functions/acquisition',
  });
  assert.equal(receipt.acquisition_measurement_state, 'blocked_source_fetch_failed');
  assert.match(receipt.source.acquisition.error, /retired Base44 infrastructure/);
});

test('Money Radar blocks an unauthenticated trusted payment receipt source', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const { receipt } = await buildMoneyRadar({
    root,
    sourceUrl: 'https://payments.example.test/export',
    sourceToken: '',
    publicSourceUrl: '',
  });

  assert.equal(receipt.payment_measurement_state, 'blocked_source_auth_missing');
  assert.equal(receipt.source.payment.fetched, false);
});

test('payment export uses GitHub OIDC in authorized CHUM workflows', () => {
  for (const file of [
    '.github/workflows/chum-watershed.yml',
    '.github/workflows/chum-llm-hunter.yml',
  ]) {
    const workflow = fs.readFileSync(file, 'utf8');
    assert.match(workflow, /id-token:\s*write/, file);
    assert.match(workflow, /evercraft-chum-payment-export/, file);
    assert.match(workflow, /ACTIONS_ID_TOKEN_REQUEST_URL/, file);
    assert.match(workflow, /ACTIONS_ID_TOKEN_REQUEST_TOKEN/, file);
    assert.match(workflow, /CONFIGURED_EXPORT_URL/, file);
    assert.match(workflow, /Retired provider payment export is forbidden/, file);
    assert.doesNotMatch(
      workflow,
      /CHUM_ATTRIBUTION_EXPORT_TOKEN:\s*\$\{\{\s*secrets\./,
      file + ' should use short-lived OIDC instead of a long-lived payment-export secret'
    );
  }
});


test('Money Radar keeps machine crawler synthetic and legacy views out of buyer demand', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const human = publicEvent('offer_view', 'human-view');
  const crawler = { ...publicEvent('offer_view', 'crawler-view'), actor_class: 'crawler', provider_claim: 'gptbot', session_key: '' };
  const machine = { ...publicEvent('offer_view', 'machine-view'), actor_class: 'machine_client', provider_claim: 'chum', session_key: '' };
  const synthetic = { ...publicEvent('offer_view', 'synthetic-view'), actor_class: 'synthetic', is_synthetic: true, session_key: '' };
  const legacy = { ...publicEvent('offer_view', 'legacy-view'), actor_class: undefined, actor_confidence: undefined, session_key: '', telemetry_version: 'legacy', provider_claim: 'direct' };

  const { receipt } = await buildMoneyRadar({
    root,
    sourceUrl: '',
    publicSourceUrl: '',
    publicSourceEvents: [human, crawler, machine, synthetic, legacy],
  });

  assert.equal(receipt.totals.raw_offer_views, 5);
  assert.equal(receipt.totals.offer_views, 1);
  assert.equal(receipt.totals.unique_buyer_sessions, 1);
  assert.equal(receipt.totals.actor_class_counts.crawler, 1);
  assert.equal(receipt.totals.actor_class_counts.machine_client, 1);
  assert.equal(receipt.totals.actor_class_counts.synthetic, 1);
  assert.equal(receipt.totals.actor_class_counts.unknown, 1);
  assert.equal(receipt.products[0].raw_offer_views, 5);
  assert.equal(receipt.products[0].offer_views, 1);
});

test('Money Radar counts buyer sessions once across repeated funnel events', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const { receipt } = await buildMoneyRadar({
    root,
    // Fix the evaluation clock: the September 26 fixture must remain inside
    // the 30-day attribution window after the real calendar advances.
    generatedAt: '2026-09-28T12:00:00.000Z',
    sourceUrl: '',
    publicSourceUrl: '',
    publicSourceEvents: [
      publicEvent('landing', 'session-landing'),
      publicEvent('offer_view', 'session-view'),
      publicEvent('continue_clicked', 'session-click'),
    ],
  });

  assert.equal(receipt.totals.unique_buyer_sessions, 1);
  assert.equal(receipt.products[0].unique_buyer_sessions, 1);
  assert.equal(receipt.totals.view_to_continue_rate, 1);
  assert.equal(receipt.buyer_signal_state, 'continue_without_checkout');
  assert.equal(receipt.windows['30d'].unique_buyer_sessions, 1);
  assert.equal(receipt.windows['30d'].view_to_continue_rate, 1);
  assert.equal(receipt.products[0].unique_offer_view_sessions, 1);
  assert.equal(receipt.products[0].unique_continue_sessions, 1);
  assert.equal(receipt.products[0].diagnosis, 'continue_signal_insufficient_sample');
  assert.equal(receipt.action_queue[0].action, 'hold_conversion_tuning_collect_more_qualified_sessions');
});


test('Money Radar preserves aggregate first-touch last-touch campaign and surface lineage', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const { receipt } = await buildMoneyRadar({
    root,
    generatedAt: '2026-09-28T12:00:00.000Z',
    sourceUrl: '',
    publicSourceUrl: '',
    publicSourceEvents: [
      {
        ...publicEvent('landing', 'journey-landing'),
        occurred_at: '2026-09-28T10:00:00.000Z',
        provider_claim: 'chatgpt',
        campaign: 'llm-discovery',
        surface: 'answer-door',
        experiment_key: 'offer-headline',
        variant_key: 'b',
      },
      {
        ...publicEvent('offer_view', 'journey-view'),
        occurred_at: '2026-09-28T10:01:00.000Z',
        provider_claim: 'chatgpt',
        campaign: 'llm-discovery',
        surface: 'evercraft_buyer_frontage',
        experiment_key: 'offer-headline',
        variant_key: 'b',
      },
      {
        ...publicEvent('continue_clicked', 'journey-click'),
        occurred_at: '2026-09-28T10:02:00.000Z',
        provider_claim: 'direct',
        campaign: 'buyer-frontage',
        surface: 'evercraft_buyer_frontage',
        experiment_key: 'offer-headline',
        variant_key: 'b',
      },
    ],
  });

  assert.equal(receipt.journey_attribution.sessions_with_lineage, 1);
  assert.deepEqual(receipt.journey_attribution.first_touch_source[0], { source: 'chatgpt', sessions: 1 });
  assert.deepEqual(receipt.journey_attribution.last_touch_source[0], { source: 'direct', sessions: 1 });
  assert.equal(receipt.journey_attribution.source_paths[0].path, 'chatgpt → direct');
  assert.equal(receipt.journey_attribution.source_paths[0].reached_continue, 1);
  assert.equal(receipt.campaign_breakdown.find((row) => row.campaign === 'llm-discovery').unique_buyer_sessions, 1);
  assert.equal(receipt.surface_breakdown.find((row) => row.surface === 'answer-door').unique_buyer_sessions, 1);
  assert.equal(receipt.experiment_breakdown.find((row) => row.experiment_variant === 'offer-headline::b').unique_buyer_sessions, 1);
  assert.equal(receipt.stage_latency.landing_to_offer.samples, 1);
  assert.equal(receipt.stage_latency.landing_to_offer.p50_seconds, 60);
  assert.equal(receipt.stage_latency.offer_to_continue.samples, 1);
  assert.equal(receipt.stage_latency.offer_to_continue.p50_seconds, 60);
  assert.equal(receipt.stage_latency.continue_to_checkout.samples, 0);
});


test('Money Radar arms and fires the first-qualified-buyer tripwire without claiming payment', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const event = {
    ...publicEvent('offer_view', 'first-qualified-view'),
    occurred_at: '2026-09-28T11:30:00.000Z',
    provider_claim: 'chatgpt',
    campaign: 'answer-door',
    surface: 'chum_answer_door',
  };

  const { receipt } = await buildMoneyRadar({
    root,
    generatedAt: '2026-09-28T12:00:00.000Z',
    sourceUrl: '',
    publicSourceUrl: '',
    publicSourceEvents: [event],
  });

  assert.equal(receipt.buyer_milestones.first_buyer_tripwire_armed, false);
  assert.equal(receipt.buyer_milestones.first_qualified_event_at, '2026-09-28T11:30:00.000Z');
  assert.equal(receipt.totals.unique_verified_payments, 0);
  assert.ok(receipt.operator_alerts.some((alert) => alert.code === 'first_qualified_buyer_activity'));
  assert.equal(receipt.operator_alerts.some((alert) => alert.code === 'qualified_offer_view_zero_continue'), false);
  assert.equal(receipt.products[0].diagnosis, 'offer_signal_insufficient_sample');
  assert.equal(receipt.telemetry_quality.state, 'healthy');
  assert.equal(receipt.telemetry_quality.v2_coverage_rate, 1);
  assert.equal(receipt.telemetry_quality.qualified_session_coverage_rate, 1);
  assert.equal(receipt.telemetry_quality.conversion_decision_safe, true);
  assert.equal(receipt.velocity_comparison.unique_buyer_sessions.state, 'new');
  assert.equal(receipt.velocity_comparison.unique_buyer_sessions.current, 1);
  assert.equal(receipt.velocity_comparison.unique_buyer_sessions.previous, 0);
});


test('Money Radar requires distinct qualified sessions before diagnosing an offer conversion leak', async () => {
  const sameSessionRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const sameSessionEvents = Array.from({ length: 5 }, (_, index) => ({
    ...publicEvent('offer_view', 'reload-' + index),
    session_key: 'buyer_same_session_1',
    occurred_at: '2026-09-28T11:0' + index + ':00.000Z',
  }));
  const sameSession = await buildMoneyRadar({
    root: sameSessionRoot,
    generatedAt: '2026-09-28T12:00:00.000Z',
    sourceUrl: '',
    publicSourceUrl: '',
    publicSourceEvents: sameSessionEvents,
  });

  assert.equal(sameSession.receipt.products[0].offer_views, 5);
  assert.equal(sameSession.receipt.products[0].unique_offer_view_sessions, 1);
  assert.equal(sameSession.receipt.products[0].diagnosis, 'offer_signal_insufficient_sample');
  assert.equal(sameSession.receipt.action_queue[0].action, 'hold_conversion_tuning_collect_more_qualified_sessions');
  assert.equal(
    sameSession.receipt.operator_alerts.some((alert) => alert.code === 'qualified_offer_view_zero_continue'),
    false
  );

  const distinctSessionsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const distinctSessionEvents = Array.from({ length: 5 }, (_, index) => ({
    ...publicEvent('offer_view', 'distinct-' + index),
    session_key: 'buyer_distinct_session_' + index,
    occurred_at: '2026-09-28T11:1' + index + ':00.000Z',
  }));
  const distinctSessions = await buildMoneyRadar({
    root: distinctSessionsRoot,
    generatedAt: '2026-09-28T12:00:00.000Z',
    sourceUrl: '',
    publicSourceUrl: '',
    publicSourceEvents: distinctSessionEvents,
  });

  assert.equal(distinctSessions.receipt.products[0].offer_views, 5);
  assert.equal(distinctSessions.receipt.products[0].unique_offer_view_sessions, 5);
  assert.equal(distinctSessions.receipt.products[0].diagnosis, 'offer_to_continue_dropoff');
  assert.equal(distinctSessions.receipt.action_queue[0].action, 'repair_offer_trust_value_or_primary_cta');
  assert.ok(distinctSessions.receipt.operator_alerts.some((alert) => alert.code === 'qualified_offer_view_zero_continue'));
});


test('Money Radar marks legacy-heavy telemetry as unsafe for conversion diagnosis', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const events = Array.from({ length: 20 }, (_, index) => ({
    ...publicEvent('offer_view', 'legacy-telemetry-' + index),
    occurred_at: '2026-09-28T11:' + String(index).padStart(2, '0') + ':00.000Z',
    actor_class: undefined,
    actor_confidence: undefined,
    session_key: '',
    telemetry_version: 'legacy',
    provider_claim: 'direct',
  }));
  const { receipt } = await buildMoneyRadar({
    root,
    generatedAt: '2026-09-28T12:00:00.000Z',
    sourceUrl: '',
    publicSourceUrl: '',
    publicSourceEvents: events,
  });

  assert.equal(receipt.telemetry_quality.events, 20);
  assert.equal(receipt.telemetry_quality.v2_coverage_rate, 0);
  assert.equal(receipt.telemetry_quality.state, 'transitioning_or_legacy_heavy');
  assert.equal(receipt.telemetry_quality.conversion_decision_safe, false);
  assert.ok(receipt.operator_alerts.some((alert) => alert.code === 'telemetry_v2_coverage_low'));
});


test('Money Radar flags when qualified buyer velocity disappears across adjacent 24h windows', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const priorEvents = Array.from({ length: 3 }, (_, index) => ({
    ...publicEvent('offer_view', 'prior-buyer-' + index),
    session_key: 'buyer_prior_session_' + index,
    occurred_at: '2026-09-27T10:0' + index + ':00.000Z',
  }));
  const { receipt } = await buildMoneyRadar({
    root,
    generatedAt: '2026-09-28T12:00:00.000Z',
    sourceUrl: '',
    publicSourceUrl: '',
    publicSourceEvents: priorEvents,
  });

  assert.equal(receipt.velocity_comparison.unique_buyer_sessions.current, 0);
  assert.equal(receipt.velocity_comparison.unique_buyer_sessions.previous, 3);
  assert.equal(receipt.velocity_comparison.unique_buyer_sessions.state, 'down');
  assert.ok(receipt.operator_alerts.some((alert) => alert.code === 'qualified_buyer_activity_disappeared'));
});


test('Money Radar preserves one qualified buyer journey across offer continue and checkout using only a privacy-safe session bucket', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'money-radar-'));
  const bucket = 'ps_0123456789abcdef0123456789abcdef';
  const { receipt } = await buildMoneyRadar({
    root,
    generatedAt: '2026-09-28T12:00:00.000Z',
    sourceUrl: '',
    publicSourceUrl: '',
    publicSourceEvents: [
      {
        ...publicEvent('offer_view', 'bucket-view'),
        session_key: '',
        session_bucket: bucket,
        occurred_at: '2026-09-28T11:00:00.000Z',
      },
      {
        ...publicEvent('continue_clicked', 'bucket-continue'),
        session_key: '',
        session_bucket: bucket,
        occurred_at: '2026-09-28T11:01:00.000Z',
      },
      {
        ...publicEvent('checkout_started', 'bucket-checkout'),
        session_key: '',
        session_bucket: bucket,
        occurred_at: '2026-09-28T11:03:00.000Z',
      },
    ],
  });

  const row = receipt.products.find((product) => product.public_id === 'findmypart-paid-hunt-v1');
  assert.equal(receipt.totals.unique_buyer_sessions, 1);
  assert.equal(row.unique_buyer_sessions, 1);
  assert.equal(row.unique_offer_view_sessions, 1);
  assert.equal(row.unique_continue_sessions, 1);
  assert.equal(row.unique_checkout_sessions, 1);
  assert.equal(receipt.journey_attribution.sessions_with_lineage, 1);
  assert.equal(receipt.journey_attribution.source_paths[0].reached_checkout, 1);
  assert.equal(receipt.stage_latency.offer_to_continue.p50_seconds, 60);
  assert.equal(receipt.stage_latency.continue_to_checkout.p50_seconds, 120);
  assert.equal(receipt.stage_latency.offer_to_checkout.p50_seconds, 180);
  assert.equal(receipt.totals.unique_verified_payments, 0);
});

test('paid content attribution counts trusted labels once and never borrows public campaign labels', async (t) => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'money-radar-paid-content-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const paid=trusted({campaign:'research-explainer',creative_key:'video-1',provider_claim:'youtube',surface:'organic-social'});
  const duplicate={...paid,event_id:'same-payment-replay'};
  const unlabeled=trusted({event_id:'unlabeled-payment',referral_id:'ref-public',revenue:{...paid.revenue,verification_ref:'pi_other',amount_cents:5000}});
  const publicRow={...publicEvent('checkout_started','public-checkout'),referral_id:'ref-public',public_id:unlabeled.public_id,product_key:unlabeled.product_key,campaign:'facebook'};
  const {receipt}=await buildMoneyRadar({root,sourceEvents:[paid,duplicate,unlabeled],publicSourceEvents:[publicRow],publicSourceUrl:''});
  const a=receipt.paid_content_attribution;
  assert.equal(a.state,'trusted_export_campaign_labels_observed');
  assert.equal(a.campaigns.length,1);
  assert.equal(a.campaigns[0].campaign,'research-explainer');
  assert.equal(a.campaigns[0].verified_payments,1);
  assert.equal(a.campaigns[0].verified_revenue_by_currency.USD,29900);
  assert.equal(a.unattributed.verified_payments,1);
  assert.equal(a.unattributed.verified_revenue_by_currency.USD,5000);
  assert.equal(receipt.totals.unique_verified_payments,2);
});
test('conflicting duplicate campaign labels cannot allocate one payment to two campaigns',async(t)=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'money-radar-paid-conflict-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const {receipt}=await buildMoneyRadar({root,sourceEvents:[trusted({campaign:'a'}),trusted({event_id:'evt-2',campaign:'b'})],publicSourceUrl:''});
  const a=receipt.paid_content_attribution;
  assert.equal(a.conflicting_payment_labels,1);
  assert.equal(a.campaigns.length,0);
  assert.equal(a.unattributed.verified_payments,1);
  assert.equal(a.unattributed.verified_revenue_by_currency.USD,29900);
});
test('paid content attribution distinguishes missing export from a measured zero-payment export',async(t)=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'money-radar-paid-missing-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const a=await buildMoneyRadar({root,sourceUrl:'',publicSourceUrl:''});
  assert.equal(a.receipt.paid_content_attribution.state,'payment_source_unavailable');
  const b=await buildMoneyRadar({root,sourceEvents:[],publicSourceUrl:''});
  assert.equal(b.receipt.paid_content_attribution.state,'no_verified_payments');
});
