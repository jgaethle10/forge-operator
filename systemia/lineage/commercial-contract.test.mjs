import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildPaymentRoute, assertEvercraftPaymentRoute } from '../payments/payment-routing.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => readFile(new URL('../../' + path, import.meta.url), 'utf8');

test('Lineage commercial package has one consistent founding-pilot offer', async () => {
  const offer = JSON.parse(await read('commercial/lineage-offer-2026-10-07.json'));
  const discovery = JSON.parse(await read('public/lineage/discovery.json'));
  const products = JSON.parse(await read('public/.well-known/evercraft-products.json'));
  const catalog = JSON.parse(await read('public/.well-known/evercraft-machine-catalog.json'));
  const page = await read('public/lineage/index.html');
  const llms = await read('public/lineage/llms.txt');

  assert.equal(offer.product_key, 'lineage');
  assert.equal(offer.pricing.founding_pilot_usd, 500);
  assert.equal(offer.pricing.founding_pilot_slots, 5);

  const discoveryOffer = discovery.commercial.offers.find(
    (row) => row.name === 'Lineage Founding Pilot'
  );
  assert.equal(discoveryOffer.price_usd, 500);
  assert.equal(discoveryOffer.availability, 'first_5_design_partners');

  const product = products.products.find((row) => row.product_key === 'lineage');
  assert(product);
  assert.equal(product.human_confirmation_required, true);
  assert.match(product.commercial.status, /human_handoff/);
  assert.match(product.commercial.status, /pending_external_canary/);
  assert.match(
    product.commercial.offers.find((row) => row.name === 'Lineage Founding Pilot').price,
    /\$500/
  );

  const machine = catalog.offers.find(
    (row) => row.public_id === 'lineage-founding-pilot-v1'
  );
  assert(machine);
  assert.equal(machine.commercial_state, 'verification_required');
  assert.equal(machine.machine_state, 'human_handoff_ready');
  assert.equal(machine.public_url, 'https://fabric.systemiacommandcenters.com/capabilities/lineage-founding-pilot-v1');
  assert.equal(machine.public_url_source, 'source_catalog');
  assert.equal(machine.offers[0].price_usd, 500);

  assert.match(page, /\$500/);
  assert.match(page, /first 5 external design partners/);
  assert.match(page, /GitHub remains a supported interoperability mirror|GitHub available as a first-class mirror/);
  assert.match(llms, /Lineage Founding Pilot: \$500 USD one-time/);
});

test('Lineage public commercial package does not claim unverified self-serve deployment', async () => {
  const offer = JSON.parse(await read('commercial/lineage-offer-2026-10-07.json'));
  const discovery = JSON.parse(await read('public/lineage/discovery.json'));
  const products = JSON.parse(await read('public/.well-known/evercraft-products.json'));
  const product = products.products.find((row) => row.product_key === 'lineage');
  const machine = JSON.parse(await read('public/.well-known/evercraft-machine-catalog.json'))
    .offers.find((row) => row.public_id === 'lineage-founding-pilot-v1');
  const page = await read('public/lineage/index.html');

  assert.equal(
    offer.commercial_state.multi_tenant_hosted_saas,
    'not_claimed'
  );
  assert.equal(discovery.handoff.automatic_repository_access_allowed, false);
  assert.equal(discovery.handoff.automatic_payment_allowed, false);
  assert.equal(machine.live_canary_evidence, null);
  assert.equal(product.canonical_url, machine.public_url);
  assert.equal(product.knowledge_surfaces.hub, machine.public_url);
  assert.match(machine.invocation_status, /Promotion to sell_now is held until .*externally canaried/);
  assert.match(machine.invocation_status, /Do not claim automatic repository intake/);
  assert.match(machine.invocation_status, /checkout or payment/);
  assert.match(page, /self-serve checkout remain verification-gated/);
});

test('Lineage sales demo is explicitly synthetic and demonstrates stale-writer preservation', async () => {
  const demo = JSON.parse(await read('public/lineage/demo.json'));
  assert.equal(demo.synthetic, true);
  assert.equal(demo.customer_data, false);
  assert.ok(demo.timeline.some((row) => row.ref_update === 'LINEAGE_STALE_REF'));
  assert.ok(
    demo.timeline.some(
      (row) => row.event === 'losing_work_preserved' && row.reachable_from_branch === false
    )
  );
});


test('Lineage founding pilot routes through Evercraft Payments rather than a direct processor checkout', async () => {
  const offer = JSON.parse(await read('commercial/lineage-offer-2026-10-07.json'));
  const discovery = JSON.parse(await read('public/lineage/discovery.json'));
  const route = buildPaymentRoute({
    productKey: 'lineage',
    offerKey: 'lineage-founding-pilot-500',
    amount: 500,
    currency: 'USD',
  });

  assert.equal(assertEvercraftPaymentRoute(route).ok, true);
  assert.equal(route.commerce_layer, 'evercraft_payments');
  assert.equal(route.provider_boundary, 'raven_nexus');
  assert.equal(route.settlement_adapter, 'stripe');
  assert.equal(route.direct_provider_checkout_allowed, false);
  assert.equal(route.order_truth, 'evercraft_payments');

  assert.equal(offer.payment.commerce_layer, route.commerce_layer);
  assert.equal(offer.payment.provider_boundary, route.provider_boundary);
  assert.equal(offer.payment.settlement_adapter, route.settlement_adapter);
  assert.equal(offer.payment.offer_key, route.offer_key);
  assert.equal(offer.payment.amount_usd, route.amount);
  assert.equal(offer.payment.direct_provider_checkout_allowed, false);
  assert.match(offer.payment.checkout_state, /^held_pending_verified_/);

  assert.deepEqual(discovery.commercial.payment, {
    authority: 'Evercraft Payments',
    commerce_layer: 'evercraft_payments',
    provider_boundary: 'raven_nexus',
    settlement_adapter: 'stripe',
    provider_role: 'settlement_adapter',
    product_key: 'lineage',
    offer_key: 'lineage-founding-pilot-500',
    amount_usd: 500,
    direct_provider_checkout_allowed: false,
    checkout_state: 'held_pending_verified_evercraft_payment_order_path',
    paid_state_requires_authoritative_verification: true,
  });
});

test('Lineage public canary jq filter treats authority text as a separate boolean clause', async () => {
  const workflow = await read('.github/workflows/lineage-public-fabric-canary.yml');
  const lines = workflow.split('\n');
  const begin = lines.findIndex((line) => line.includes(`printf '%s' "$capability" | jq -e --arg url "$page_url" '`));
  const end = lines.findIndex((line, i) => i > begin && line.trim() === "' >/dev/null");
  assert.ok(begin >= 0 && end > begin, 'external Lineage capability gate must stay present');
  const filter = lines.slice(begin + 1, end).join('\n');
  const capability = JSON.parse(await read('public/chum/capabilities/lineage-founding-pilot-v1/capability.json'));
  const check = (data) => spawnSync('jq', ['-e', '--arg', 'url', capability.public_url, filter], {
    input: JSON.stringify(data), encoding: 'utf8', timeout: 10000
  });
  const expected = check(capability);
  assert.equal(expected.status, 0, 'valid founding-pilot metadata must pass: ' + expected.stderr);

  const wrongPrice = check({
    ...capability, entry_paid_offer: { ...capability.entry_paid_offer, price_usd: 501 }
  });
  assert.notEqual(wrongPrice.status, 0, 'wrong offer price cannot pass the external gate');

  const wrongAuthority = check({
    ...capability, authority_rule: 'Checkout creates an automatic payment obligation.'
  });
  assert.notEqual(wrongAuthority.status, 0, 'missing payment-proof disclaimer cannot pass');

  const missingAuthority = check({ ...capability, authority_rule: null });
  assert.notEqual(missingAuthority.status, 0, 'missing authority metadata must fail closed');
});
