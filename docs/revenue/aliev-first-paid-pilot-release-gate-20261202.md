# AliEV: first verified paid pilot, not another unverified sales claim
**P0 owner revenue gate, sourced December 2, 2026 Pacific. Review only; never an authorization to sell held EV assets.**

## Existing owned capacity: checked, not duplicated

Live Stripe connected account **Systemia Forge** (not `Evercraft LLC`) contains three active AliEV products with USD prices:
- **$250** AliEV Qualified Opportunity Pack · Pilot (one time).
- **$299** AliEV Preliminary Site Opportunity Report (one time).
- **$495** AliEV California EV Charger Readiness Audit · Single Site (one time).

A read-only inspection of all **13** payment links in that account, including their line items, found **no active AliEV matching link**. One old, separate RIVET invoice link is not AliEV checkout authority. Reported AliEV successful Checkout sessions for the queried product IDs were zero in the available, daily-refreshed reporting window; don't extend this to off-Stripe transactions or other accounts.

Do **not** create duplicate Stripe products or prices. The source catalog publicly calls AliEV `sell_now` yet the authoritative buyer-door exclusions explicitly state **“Founder legal hold. No new EV commercialization.”** The human buyer handoff exclusions similarly hold AliEV/RIVET. Until independent rights and scope clearance is explicitly documented and authenticated by the existing Systemia governance path, **do not send AliEV outreach, create live links, use disputed datasets, pay fees, bid, sell or deliver**. This module is intentionally read-only and cannot remove the hold.

## Immediate, public, source-backed demand (not confirmed customers)

1. **Washington WSDOT NEVI Round 2**: official state grant solicitation, up to $69M for charging infrastructure on designated alternative-fuel corridors, monthly reviews and public program deadline **Oct 20, 2027**. Strong *market signal*, **not** a contract opportunity in which Evercraft is known to be a buyer/awardee. Plausible separate customers include independently verified proposal teams, site owners, developers and contractors needing bounded factual corridor opportunity research. Need rights clearance and contact-history suppression before any approach.
   - Primary: https://wsdot.wa.gov/business-wsdot/grants/zero-emission-vehicle-grants/national-electric-vehicle-infrastructure-grant
   - Official RFP/FAQ dates differ (RFP text Oct 19; public page and official FAQ Oct 20). Recheck official updates before action.
2. **Northwest Seaport Alliance, EB1 EV Charging Engineering Design Services**, procurement **082026-1053**, prime civil/electrical design qualifications **due Dec 14, 2026 at 2:00 PM** on the Port of Tacoma procurement page; questions deadline Nov 30 (past). An actual open procurement, but **not a direct $250 AliEV purchase request**. Evercraft cannot represent itself as a qualified professional engineering prime without proving qualifications and scope. A potential **subcontract research need** is only a hypothesis, requiring a legitimate prime and permission before outreach.
   - Primary: https://www.portoftacoma.com/business/contracting/procurement/eb1-ev-charging-engineering-design-services

**No buyer has agreed to pay $250.** Research prospects are not replies, appointments, qualified buyers, settled payments, or deliverables.

## First-sale release gates (one existing Systemia/Revenue Desk, not a new scheduler)

1. **LEGAL + IP:** reviewed document from rights authority confirming ownership/licensed use of *the exact $250 pilot deliverable*, public datasets, sales brand, commercial contacts and release authority. Preserve RIVET/RIVET-derived assets, prior customers and partners separately if held.
2. **PRODUCT:** require an auditable example of the actual deliverable with independently sourced public evidence, provenance/date, known vs modeled vs missing, explicit no-engineering/permit/utility-approval boundary, fulfillment scope and customer rights.
3. **PAYMENTS:** after (1) and (2), reuse existing *Systemia Forge* $250 product/price. Check live Stripe Tax configuration and customer billing terms. Create no link before authorization; use **one** human-confirmed payment link tied to the correct price and owner account, verify its hosted page and buyer consent. A link is not revenue.
4. **BUYER:** dedupe target identity against existing Gmail/Interaction Ledger/Passport and do-not-contact suppressions; qualify one actual independent buyer and the specific project need before individually reviewing any proposed outreach. No outbound blasts.
5. **PROOF:** record source -> qualified -> contacted -> replied -> quoted -> accepted -> provider-settled -> evidence delivered, with timestamps, IDs, refunds and reversals. **No successful sale until settled and delivered.**

## Read-only machine gate
`node systemia/organism/aliev-first-sale-readiness.mjs` reports commercial contradictions and a HOLD, without requesting Stripe tokens or doing writes. `node --test tests/aliev-first-sale-readiness.test.mjs` verifies that an existing product, mock active link, missing exclusion record or incorrect `sell_now` metadata can NEVER silently grant sale authority.

**No production change, no new daemon, no real checkout, no partner outreach.**
