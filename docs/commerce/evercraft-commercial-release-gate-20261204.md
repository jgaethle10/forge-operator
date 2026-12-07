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
