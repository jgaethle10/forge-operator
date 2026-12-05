# AliEV | First verified paid $250 pilot
**Updated December 5, 2026. Founder correction: there is no current AliEV legal hold. Revenue execution is authorized, subject to ordinary payment, data provenance, buyer-consent, and fulfillment controls.**

## 1. What is already built

The existing connected live **Systemia Forge** Stripe account holds three active AliEV products/prices:
- **$250** AliEV Qualified Opportunity Pack · Pilot, one time.
- **$299** AliEV Preliminary Site Opportunity Report, one time.
- **$495** AliEV California EV Charger Readiness Audit · Single Site, one time.

The prior live read of all **13** Payment Links in that account found **zero** links selling any of these three AliEV products. A historical **RIVET invoice link is not an AliEV checkout**. The available metric for the three AliEV product IDs reported zero successful Checkout sessions for the queried buckets, with a reporting refresh at December 1. This does not measure all possible external payment channels.

**Do not create duplicate products/prices or another checkout platform.** Reuse the existing $250 Stripe pilot price and Systemia Forge account.

## 2. Superseded legal-hold wording

The October 14 buyer-door and October 15 human-handoff snapshots were erroneously treated as current restrictions. On December 5, the founder directly clarified **“there is no legal hold dude lol.”** The present commercial direction is recorded at `governance/aliev-current-commercial-direction.v1.json`.

Both historical buyer snapshots have been corrected to explain their remaining actual limitation: **no verified direct AliEV payment link in those historical snapshots**. The records are not proof that the founder barred EV commerce, nor is absence of a link proof of lost ownership or a legal dispute. Do not state there is a legal hold again without new firsthand evidence.

This does *not* authorize using somebody else's proprietary code, customer details or unlicensed data. Use source-backed public / licensed inputs; do not silently substitute RIVET formal engineering reports for AliEV opportunity packs.

## 3. Immediate buyer opportunities (research, not customers)

- **WSDOT NEVI Round 2**: public charging-infrastructure funding program, approximately $69M in stated scope. Program webpage lists Oct 20, 2027 as a rolling deadline; official solicitation text has shown Oct 19, so verify the current definitive deadline before any formal action. Potential first customer is an independently qualified developer, installer, property/fleet operator or project consultant doing site-selection research, not WSDOT automatically. Official: https://wsdot.wa.gov/business-wsdot/grants/zero-emission-vehicle-grants/national-electric-vehicle-infrastructure-grant
- **Northwest Seaport Alliance, EB1 EV Charging Engineering Design Services**, procurement `082026-1053`, potential prime qualification due Dec 14, 2026 at 2:00 p.m., with the Nov 30 question deadline passed. A prospect for *an independently verifiable* market-research subcontract if a prime needs one, **not** proof the port wants an AliEV $250 report. Do not offer licensed engineering services unless qualified. Official: https://www.portoftacoma.com/business/contracting/procurement/eb1-ev-charging-engineering-design-services

A source listing, tender, grant or existing Stripe product is never a customer or settlement.

## 4. Next revenue actions, ordered for actual payment

1. **Product:** build one original public-source-backed example pack that states exactly what the $250 buyer receives: scoped area, dated station inventory, known corridor/dwell context, clearly labelled source gaps, ranked research opportunities with methodology, and actionable next verification steps. Never present estimates as observed usage or guarantee eligibility, interconnection, permitting or ROI.
2. **Payment:** confirm how the seller handles sales tax / VAT / GST and exact delivery terms, then **reuse the existing $250 active price** to issue a single properly configured live Stripe Payment Link through the already connected Systemia Forge merchant context. Test the hosted checkout without charging anyone. A link does not count as revenue.
3. **Buyer acquisition:** use a genuinely relevant named developer, installer, operator or consultant, compare exact business needs against AliEV's pack, dedupe prior Gmail/CRM touchpoints, and send one individualized accurate offer through the existing governed outreach lane. The founder's correction removes the previously asserted blanket EV sales prohibition; it is not permission to spam, use protected contacts or break unsubscribe instructions.
4. **Evidence:** capture lead identified → contact authorized → sent → replied → scope agreed → paid/settled verified in provider → actual pack delivered. Never report a paid customer based on a product price, link, synthetic demo, grant total or automated heartbeat.

## 5. Source and test entrypoints

- `node systemia/organism/aliev-first-sale-readiness.mjs`: pure read-only diagnostic. Parses the December 5 founder direction and historic buyer snapshots, reports **commercial_sales_permitted:true** while **checkout_link_ready:false** unless verified provider link evidence is supplied. Does not fetch Stripe, send email, create links or deploy anything.
- `node --test tests/aliev-first-sale-readiness.test.mjs`: tests separate founder clearance, known pilot price, link mismatch, mock matching link, current authority missing, and historical stale marker supersession.
- PR-only CI; no duplicate service or scheduler. Current One Body and existing FindMyPart priority remain unchanged.

**Current truth: no current AliEV legal hold. Existing products/prices ready for commercial setup. One confirmed $250 AliEV checkout and first paying customer remain unverified.**
