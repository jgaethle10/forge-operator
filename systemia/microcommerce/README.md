# MicroCommerce | Source-only candidate (#2661)

Four parallel experiments; affiliate, dropship, print-on-demand, digital. Reuse Influence Lab (#1389) and existing paid-work-first revenue queue. No new scheduler or service. No live admission, publishing, spend, procurement or payments.

Run: `node --test systemia/microcommerce/review.test.mjs`. The pure evaluator takes an array of owner-supplied evidence metadata, lane, id, costs in integer cents, prepMinutes, payoutLagDays and a review timestamp. Default budget is zero. "Documented" input fields are assertions requiring independent human review; URL shape and age are checked, not remote contents. Rank review candidates by payout lag, unit contribution and prep time. These are not forecasts of demand or sales. No evidence is fetched or persisted. No authority flags can be enabled.

Next: reconcile the private mission ledger, validate the four source feeds and account access, implement owner-private receipt writer/reader using the existing company runner's deduplication and paid-work-first reconciliation. Do not patch the deployed shared checkout. Admit on owned Compute only after review; verify two consecutive actual heartbeat receipts and repeat-tick dedupe before claiming live integration.

## First experiment briefs
- Affiliate: first virtual creator content uses approved seller media, product specifications and clear AI and commission disclosures. First creative: compare three ways to organize a wardrobe, not a fabricated testimonial. Verify account eligibility and program permission first.
- Dropship: test non-electrical drawer dividers/workbench bins; acquire current wholesale quote, stock/ship SLA, tracking and returns terms. Do not list retailer-arbitrage inventory.
- POD: original workshop-themed typographic designs; compare provider sample, shipping and return quotes; do not reuse protected logos or held brand channels.
- Digital: a small-business job estimate and closeout kit. Draft product below; test delivery, accuracy, license and refund terms before checkout. Proposed test price $9, not an active offer.

### Digital starter: editable job estimate and closeout kit
Suggested CSV headers:
```csv
job_id,customer_reference,scope,quantity,unit,unit_price,estimated_hours,hourly_rate,material_cost,travel_cost,other_cost,subtotal,tax_if_applicable,total,deposit_received,balance_due
```
For each job: record written scope and exclusions; confirm location/access; inspect before work; identify material/labor assumptions; prepare estimate using either itemized rates or labor/material cost plus explicitly chosen markup, not both; confirm change orders in writing; photograph agreed completion evidence with consent; obtain acceptance; reconcile payment and actual labor/material; review variance. Taxes, rates, insurance and local requirements must be configured by the buyer. No legal or tax guarantees. This starter is a draft, not a licensed packaged product or validated checkout.

All real receipts, provider identities, credentials, customer records and private persona assets stay in owner-private storage. The existing outbound suspension remains absolute.

## Draft heartbeat wiring (second increment)
The existing company runner now calls the opt-in reader after its duplicate-tick check. Set `SYSTEMIA_KAIDANCE_MICROCOMMERCE_ENABLED=true` only on the admitted owned supervisor after review. The reader expects a same-owner private 0700 sibling `kaidance-microcommerce` directory and 0600 `review-input.json` containing `{schema:"evercraft.microcommerce.private-input.v1",observed_at:<ISO timestamp>,candidates:[...]}`. The input is held after 15 minutes. No source fetch or auto-refresh is implemented; do not create another scheduler. The existing company report gets aggregate lane counts only, and the existing queue gets a stable priority-4 review key only when at least one zero-budget review candidate exists. No dispatch or paid-state authority. This branch does not change the next-action selector or prove the owner resident consumes the input. Verify integration, rebase conflicts, live readback and two distinct ticks before claiming operation. The existing CI guard now includes both MicroCommerce test files. Public provider evidence is in `provider-evidence.v1.json`; those observations do not establish qualified products or approved accounts.
