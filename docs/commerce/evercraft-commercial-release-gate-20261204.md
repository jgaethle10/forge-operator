# Evercraft Commercial Release Chain | Evidence-First Gate

Owner priority: FindMyPart P0. Status: **DRAFT, READ-ONLY, RELEASE HOLD**.
No service changes, payment requests, customer messages or new schedulers.

## What the live GitHub canary actually saw

The `Saban Checkout Production Truth` main-branch run
`47405360955`, observed December 4, 2026 Pacific (December 5 UTC),
reported `deployment_receipt_unbound` and incomplete public form
contracts for `website-audit`, `ibmi-rescue`, `legacy-rescue`,
`findmypart`, and `site-survive`.

This does **not** prove a specific Stripe merchant is unavailable or that
provider billing failed. This public test performs **GET only** and
intentionally does **not** create a checkout session, authorize a purchase,
verify a provider payment, ship an artifact or attribute revenue.

Separate Fabric developer public acceptance run `47403467518` found the
public health endpoint, public HTML/JSON and MCP tools responsive, but a
source-release mismatch: expected
`7f4e2feef10a4d85c1e9cc2c5da899c3cbbdd616`,
observed `8af59cf10daa941baafe8ea22e5a011b2cd568b2`, and no verified
deployment receipt binding. That source SHA comparison was measured by
a different external acceptance canary and cannot be replaced by checking
only `source_release_ref_bound=true` in self-reported `/health`.

## Fresh public and provider verification, December 7, 2026 UTC

Independent public read-only HTML/health inspection found:

- Fabric public `/health` reported source SHA
  `2058267875d34d7085b4872c3fe354c8b901b465` (also observed as
  GitHub main HEAD at the time), `source_release_ref_bound=true`,
  **`deployment_receipt_bound=false`**, and
  **`human_offer_checkout_enabled=false`**.
  Both `checkout_purchase_intent_configured` and
  `checkout_direct_offer_ops_configured` reported **false**.
  These are self-reported public facts, not independent signed release
  or authorized native-payment transport proof.
- `/offers/findmypart` prominently states *online checkout on hold*
  and offers manual scope/invoicing contact only. This is the correct
  fail-closed public behavior, not a native payment flow.
- The `/offers/website-audit` public page **separately links**
  to the exact Stripe-hosted checkout
  `https://buy.stripe.com/bJe28kfD885M9SP49n0Jq07`,
  which is not the owned Fabric `/api/offers/.../checkout` transport.
  Do not mark it down merely because the generic native form is absent.
- Connected **Evercraft LLC live Stripe** provider read verified the
  Website Audit Payment Link `plink_1UcF345rgRECaZMDssa3Q87v`
  is active with line item
  `price_1UcF2D5rgRECaZMDEz4rR5VW`, **USD $49 one-time, quantity 1**.
  The separate Founding 30-second Commercial Payment Link
  `plink_1Ucspt5rgRECaZMDrHsAtflv` is also active at
  **USD $50 one-time, quantity 1**. An active Stripe Payment Link
  is a provider payment *entry point*, not a paid order, authorized
  fulfillment, delivery receipt or revenue booking.
- A read-only list of available **Evercraft LLC** and **Systemia**
  merchant payment links did not establish an approved product-bound
  FindMyPart Quick Hunt link. Some live $19 links in the Evercraft LLC
  account have line-item description `test`: they are **not** an
  acceptable substitute for the approved `findmypart.quick_hunt_19.v1`
  SKU. The other connected merchant accounts were not searched.
- The Website Audit live Payment Link reports
  `automatic_tax.enabled=false`, while the public page discusses
  *applicable tax*. Confirm the seller's tax registrations and exact
  checkout tax handling with the owner before representing tax collection
  as verified; do not silently change the Stripe configuration.

The GET-only canary now distinguishes a publicly visible exact hosted
Website Audit Stripe URL from **unconfigured native Fabric checkout**.
It retains the production release and paid-to-delivery **HOLD**. Current
Stripe readback is useful dated owner evidence, not a GitHub-hosted
secret or authorization to mutate the merchant account.

## December 9 provider custody and actual buyer-session readback (read-only)

New provider-specific inspection across **all five connected Stripe merchant
accounts** identified a materially important distinction:

| Evidence | Result | Admission |
|---|---|---|
| Systemia Forge FindMyPart Quick Hunt | Active product `prod_VR1DLo1KVNHbHB`, exact `findmypart.quick_hunt_19.v1`, active USD $19 one-time price `price_1UQ9AxGwYKEDY4zSb8Ugr8Us` | Product/price identity only |
| Systemia Forge FindMyPart Deep Hunt | Active product `prod_VRGfw8rSbSbWQA`, exact `findmypart.deep_hunt_49.v1`, active USD $49 one-time price `price_1UQO8KGwYKEDY4zSjV93yNqM` | Product/price identity only |
| Systemia Forge FindMyPart Rescue Hunt | Active product `prod_VRGf47hyiVUG1V`, exact `findmypart.rescue_hunt_99.v1`, active USD $99 one-time price `price_1UQO8PGwYKEDY4zSDChTBgXl` | Product/price identity only |
| Systemia Forge payment links | All 13 links inspected via authenticated live line-item GET; **no link references any of those three exact products/prices** | **No exact link admitted** |
| Merchant permission | Existing `registry/kaidance-payment-offer-bindings.v1.json` declares `systemia-forge.offer_promotion_allowed=false`, `role=read_only_inventory_and_separate_project_isolation` | **Cross-merchant promotion prohibited** |
| Evercraft LLC historical $19 links | Live links found with generic product description `test`, not the approved FindMyPart SKU | **Never reuse on amount alone** |
| Website Audit payment link | Evercraft LLC exact active hosted $49 price and link independently read | Hosted payment *entry* verified, NOT payment/fulfillment |
| Founding Commercial payment link | Evercraft LLC exact active hosted $50 price and link independently read | Hosted payment *entry* verified, NOT payment/fulfillment |
| Website Audit hosted link sessions | Provider read for exact link: 6 historical Checkout Sessions, all **expired/unpaid**, no further page | No settled checkout shown **for that specific link** |
| Founding Commercial hosted link sessions | Provider read for exact link: 8 historical Checkout Sessions, all **expired/unpaid**, no further page | No settled checkout shown **for that specific link** |

**Important boundaries:** These session counts are scoped to two exact Stripe
Payment Links and are not a statement about Evercraft's total payments,
invoice settlements, manually negotiated orders, or other merchant accounts.
Session existence is not a customer or sale; an expired session is not
settlement. Some customer sessions may be synthetic tests, not real buyers.
The larger Evercraft Media merchant includes many uncategorized historical
products (only one 100-product page reviewed); do not imply a complete
all-account product census. Product and link inventories are separate
resource families.

The approved current **FindMyPart seller account remains an unresolved owner
decision**. Never silently use the discovery-only Systemia Forge product
prices for checkout, create a Stripe link under another merchant account,
migrate sales tax settings, or revive the historical generic $19 links.
The next merchant release gate is an explicit signed seller/SKU/scope/tax
decision, verification of delivery capacity, and only then a separately
authorized provider payment-link ensure and human-consented no-charge test
flow. Payment to delivery and revenue attribution still require independent
customer/order receipts. There is **no authorization in this readback** to
create or charge anything.

External public GET on December 9 continued to report
`deployment_receipt_bound=false` and a held native checkout, while the
Website Audit public page continued to advertise its **separate** hosted
Stripe link. No live release admission or music deployment is implied.

## Existing source contract

`systemia/mcp/owned-payment-transport.mjs` requires both:
`EVERCRAFT_PURCHASE_INTENT_OWNED_URL` and
`EVERCRAFT_PAYMENT_OPS_OWNED_URL`.
They must be approved HTTPS endpoints; a missing, unapproved, or partial
configuration means the runtime should display assisted contact instead of
an online checkout form. Those endpoint variables are *configuration names*,
not user-supplied URLs or secret values. Never print, paste or commit their
contents to GitHub.

`systemia/mcp/fabric-local-runtime.mjs` exposes
`human_offer_checkout_enabled` based on the owned transport being fully
configured. The read-only public canary now checks this explicit health
field, separately from source and deployment receipt flags.

## Read-only operator analysis, no network or customer secrets

The existing Saban canary saves a local `latest.json` evidence artifact.
The triage reads that artifact as a **private mode-0600 absolute path**
and outputs only bounded, non-sensitive status fields:

```bash
node scripts/checkout-fabric-release-triage.mjs \
  /ABS/PRIVATE/PATH/checkout-health/latest.json \
  --expected-release-sha YOUR_INDEPENDENTLY_APPROVED_40_HEX_COMMIT
```

The expected release SHA must be independently selected from the
current approved Yard/Compute release receipt. Do **not** recycle a stale CI
expected SHA or infer approval from the `/health` response.
A missing pin yields `expected_release_not_supplied`; a mismatch yields
`source_revision_mismatch`. Even an exact match represents agreement of an
unauthenticated public claim with a supplied pin, **not** signed deployment
provenance. A canary older than 15 minutes or with an inconsistent local
digest cannot be counted as a current public form observation. The local
digest is a tamper-detection check, **not** an authentication signature.

The output always reports `overall_state=HOLD`. It will show individual
form readiness for each of the five approved offer doors, with FindMyPart
at the top, plus separate unverified checkout creation, settlement,
fulfillment and attribution. Even if five GET routes pass, the output
**never** certifies money collected or production release authority.

If the original canary JSON is owned by the GitHub runner, retrieve it into
an approved private local directory (0700) and set its local file mode
to 0600; do not place a customer-, credential-, provider- or
account-bearing receipt in the repository or public CI.

Run source-only regression:

```bash
node --test scripts/checkout-fabric-live-canary.test.mjs \
  scripts/checkout-fabric-release-triage.test.mjs
```

The existing hourly GitHub checkout canary retains its current schedule;
this change adds **no** new timer and **no** extra live GET probes.

## Existing hosted payment settlement bridge now covers the two Evercraft LLC links

Rather than creating another payment ledger or a new supervisor service,
the draft commercial PR extends
`systemia/payments/hosted-link-settlement-bridge.mjs`, already used for
seven exact Systemia hosted links:

- `readEvercraftHostedOfferRegistry()` admits **only** the two existing
  `evercraft-llc` pinned source offers from
  `registry/kaidance-payment-offer-bindings.v1.json`: Website Audit
  $49 and Founding Commercial $50, with the exact product, price and link
  IDs verified independently in Stripe. It denies unknown offers,
  reused links, wrong account IDs and invalid prices.
- `reconcileEvercraftHostedLinks({provider})` accepts an existing Raven
  Nexus authenticated provider **read** adapter and defaults to
  `dry_run`; it refetches a real provider Checkout Session, exact
  single line item, payment intent and captured charge. It checks
  refund and dispute states and produces an **internal review candidate**
  rather than an entitlement or fulfillment instruction.
- The old `reconcileHostedLinks` remains **seven-links-only**. It cannot
  be passed the two Evercraft LLC offers as a bypass. Only the pinned
  Evercraft wrapper permits the pair.
- No Stripe credentials or user order data are imported into GitHub.
  The existing append-only private hosted-receipt journal is unchanged,
  remains disabled unless an owner independently authorizes
  `commit:true`, and is **not** a replacement for the authoritative
  Evercraft Payments canonical order ledger. No fresh worker, scheduler,
  notification, invoice, provider POST, charge, or customer communication
  is introduced.

The synthetic regression suite validates: exact merchant/product/price,
wrong merchant denial before any session scan, reversal holds, no buyer
PII, no automatic fulfillment, and the original seven-link behavior.
**This is source readiness only.** A live supervised read adapter,
signed provider permissions, canonical orders and verified delivery are
still unproven and must be reviewed before runtime admission.

## Owner-host direct provider readback (manually invoked, no deployment)

A new **manual, GET-only** wrapper
`systemia/payments/evercraft-hosted-stripe-readback.mjs`
reuses the existing `kaidance-stripe-readonly.mjs` private-file
credential check and Stripe GET transport, then supplies the exact
Evercraft LLC account and two pinned hosted offers to the existing
settlement-verification bridge. **It creates no new service, scheduler,
checkout, payment, canonical order or receipt journal.**

When an **already owner-approved** Evercraft LLC restricted live
**read-only** Stripe key file exists on NextGen, outside every Git checkout
with mode 0600, the operator may run from a verified source checkout:

```bash
node systemia/payments/evercraft-hosted-stripe-readback.mjs \
  --key-file /ABS/PRIVATE/ALREADY_APPROVED/STRIPE_READ_ONLY_KEY_FILE
```

The key file path above is a placeholder, not an instruction to invent a
credential or paste it into chat. The tool prints **only aggregate counts**
for the two specific links. It verifies merchant identity, exhaustive
bounded provider pagination, complete paid status, exact SKU/price/quantity,
captured payment intent and charge, refunded or disputed status. If the
wrong account, key, link, pagination or API scope is supplied, **HOLD**
rather than using another merchant or treating missing data as zero sales.

If the existing private key/permission is not provisioned, do not borrow
the ChatGPT Stripe connector token for the owned node and do not attempt
a generic account grant. The connected Stripe provider was read separately
by the operator during this session; this source-only wrapper has **not**
been executed on NextGen with live credentials.

`paid_pending_review_count` is a *verified provider payment*
candidate only; the result still has
`fulfillment_authorized:false`, no delivery receipt,
and no canonical Evercraft Payments revenue attribution. A passing
synthetic CI result is not a real payment. Even provider-paid
receipts require case-specific scope, capacity and human-controlled
fulfillment, plus canonical order reconciliation.

The source tests run without contacting Stripe:

```bash
node --test tests/hosted-link-settlement-bridge.test.mjs \
  tests/evercraft-hosted-stripe-readback.test.mjs
```

## Real release dependency gates

1. **FindMyPart P0 first:** compare the actual external five-door GET
   receipts, exact scope and fixed tier/offer catalog. Held assisted contact
   is not a production checkout; do not disguise the hold or route buyers
   to an unverified fallback.
2. **Production source identity:** verify operator-approved source revision,
   bound release and provenance with the existing Yard/Compute receipts,
   separately from self-reported public health. A working /health page
   can expose the wrong release.
3. **Owned payment transport:** independently inspect the presence and
   authority of the two existing owned endpoint bindings on the admitted
   host without printing secrets; preserve fail-closed fallback while either
   is missing. Do not invent endpoints or copy ChatGPT merchant credentials.
4. **Exact authorized provider test:** only in the separately approved
   commerce workflow, verify correct SKU, merchant, amount, customer consent,
   idempotency, paid/failed states and independent provider receipt. A
   checkout link or return URL alone is not settlement.
5. **Delivery and profit truth:** separately verify scoped customer intake,
   deliverability, shipment receipt, acknowledgment, attributable fees,
   refunds, cost and net revenue. No synthetic QA as paid orders.
6. **Cross-node acceptance:** audit Penguin/NextGen ownership, existing
   revenue-desk and Demand Command connections before promoting changes.
   Do not restart the healthy 32-service live organism or deploy the
   unrelated 36-service music candidate based on passing source tests.

**Admission decision:** until the above evidence is independently observed,
the public commerce launch remains HELD; consented inquiries and manually
verified authorized business arrangements can proceed via their existing
separate workflows, without a false automated checkout claim.
