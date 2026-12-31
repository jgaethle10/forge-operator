# Yakima Tax Pros | Founding Resource Partner + Commercial Pilot
_Status: internal proposal and synthetic engineering candidate, 2026-12-30. NOT a BBSI agreement or a launched partner portal._

## Mission and architecture
YTP is an Evercraft LLC operating brand intended to connect Yakima Valley residents and businesses with independent verified tax/bookkeeping professionals, then, with customer permission, the appropriate independently approved business-resource partner. Route all operational rollout through the already-existing Systemia / Kaidance evidence and authorized handoff architecture; no second CRM, scheduler, runtime or independent partner registry.

Keep three distinct lanes:
1. **YTP tax directory:** appropriately qualified and available participating professionals; no automatic recommendations without credential, geography, capacity and scope verification.
2. **Business-resource pilots:** payroll, HR, safety, workforce and other employer needs reviewed and referred only to a separately authorized partner; the tax-provider directory does not become a payroll or staffing platform.
3. **Evercraft business interventions:** separately scoped, priced and approved services outside a regulated professional's responsibilities. No cross-selling or private data transfer from YTP merely because a need overlaps.

## Prospective BBSI founding-partner pilot (proposed, NOT accepted)
The proposal already shared with BBSI in October 2026 was nonexclusive, consent-based, no referral compensation during validation. The existing BBSI conversation showed interest in discussing further; it was **not a signed approval**, and no contract, logo rights or integration credentials have been confirmed. The October founding-partner brief proposed a small pilot with one contact per side, clear handoff criteria, permission-based introductions and review. This document does not silently broaden those commitments.

**Suggested pilot:** 30–60 days (no promised volume). Founding-resource designation is private until the named partner explicitly authorizes public display. Before pilot activation both operators must sign off, identify named authorized contacts, decide what is in/out of scope, and establish a documented no-tax-data handoff and response target. During pilot there is **no commission, lead fee, exclusivity or partner subscription charge**. Customers choose their destination after reviewing plain-language disclosure; they may decline. A partner may reject a request and may end participation. The two parties review eligible introductions, valid consent, acknowledgments, response times, opt-outs and customer experience.

**Systemia implementation:** `referral-decision.mjs` provides the existing candidate qualification and `prepareIntroduction` returns only `authorized_not_sent`. The additive `partner-pilot.mjs` uses these exact controls and adds a signed-off pilot window (maximum 60 days), separate operator/partner approval, customer-specific named-partner consent receipt, owner review, expiration validation and a strict no-compensation gate. All IDs are pseudonymous, service/region general, and no network/storage/sending occurs. These booleans are *policy guards*, not authentication, evidence verification, or proof of a BBSI agreement. Never accept them directly from a public form. Verified receipts must originate from the existing authorized backend.

**BBSI integration is HOLD:** no public logo or endorsed listing, partner portal, credentials, API, referral sending, invoice or automatic partner activation exists. A partner-specific data-sharing agreement and appropriate permission/security review come first.

## Proposed monetization (NOT a published offer or actual revenue)
- Consumer discovery: **free**.
- Founding provider participation during a bounded validation pilot: **free**.
- Later standard professional membership: **illustrative $49/month**, conditional on verified real platform value.
- Later team/workflow membership: **illustrative $149/month**, conditional on working accounts, reporting, support and clear written billing terms.
- Professional result ordering must be based on actual fit and consumer choice, not payments; paid promotion, if ever offered, must be clearly identified and separated from recommendations.
- Business interventions sold by Evercraft: only independently requested, scoped, approved and invoiced work. No stealth lead monetization.
- Partner compensation: **$0 during the founding validation pilot**. If both sides later want revenue-sharing, first verify the prospective partner's current signed program terms: program eligibility, permitted categories, commission definition/base, attribution, cancellations/clawbacks, payment cadence and disclosures. Have qualified counsel review any professional-services, tax-information, insurance/workers' compensation or employment-related limitations. No assumption that a BBSI public referral-program description grants YTP a commission entitlement.

The `projectMembershipScenario` helper makes *display-only* gross monthly illustrations. It cannot collect money. Example: 20 standard members and 5 team members = **$1,725/month gross hypothetical** before all costs, churn and taxes, with 25 actually paying members assumed.

## MVP release dependencies, in order
1. **Brand and domain:** YTP path-scoped GitHub Pages staging is HTTPS verified. Standalone document-root release package is CI validated. Independent YTP-only root hosting + domain control via the authorized IONOS account and DNS rollback are still pending; do not point YTP's apex at the shared Evercraft Pages project.
2. **Providers:** minimal secured application, evidence documents in a protected channel, operator credential review, professional scope/service territory/languages/availability, suspension/removal and renewal checks. No unverified listings or invented partner capacity. Validate relevant PTIN, CPA/EA or other qualifications according to actual service and claims before publication.
3. **Customer inquiry:** accessible English/Spanish minimum-necessary need selection, clear vendor-independent disclosure, no SSNs, returns, W-2s, bank numbers or tax files. Store only approved contact fields in an authorized access-controlled system, not in this public GitHub repository or the pure decision functions.
4. **Partner routing:** separately confirmed dated and specific consent, fixed eligible recipient, authenticated operator authorization, minimal encrypted recipient payload, durable acknowledgement/failure/withdrawal receipts, retention and deletion plan. No automatic unapproved external contact.
5. **Billing:** approved company legal seller, pricing copy, provider terms, tax/legal review, live payment integration, refund/dispute/failed-payment process and revenue receipts before charging.
6. **Commercial review:** run actual no-fee pilot first. Approve fees only after execution evidence and separate signed terms.

## Internal interactive pilot lab (synthetic only)
The draft includes `systemia/ytp/pilot-lab.html`. It imports the existing `partner-pilot.mjs` pure decision gate, lets an operator change candidate service, regional fit, operator/partner approval, named-recipient consent, verification, pilot date and unpaid-vs-paid proposal, then displays the exact hold reason or `authorized_not_sent`. It also explores the **non-billable** proposed membership scenario. **All identities are synthetic.** It makes no network requests, stores no data, does no messaging, and is intentionally outside `public/` so the existing Pages pipeline does not publish it. Serve through an existing approved local development environment; do not create a new resident server or external preview without authorization. Even when all demo toggles are checked, it is a policy illustration, not real identity proof or a launch approval.

## What is tested today
`node --test tests/ytp-*.test.mjs` covers public-page constraints, recipient qualification, special bridge gating, pilot time bounds, specific consent, unverified/unavailable partner rejection, sensitive-field rejection and strictly non-billable scenario math. It does NOT validate live permissions, real record retention, BBSI approval, receipt durability, payments or deployed customer workflows.

## Outstanding explicit approvals
- Domain hosting and precise IONOS record changes, with rollback.
- Secure intake and provider data systems.
- Any external partner outreach or sharing.
- Private pilot launch and any partnership agreement.
- Terms/price publication, payment activation and any compensation arrangement.

Canonical tracking: [YTP Systemia mission #2672](https://github.com/jgaethle10/forge-operator/issues/2672) and existing draft [YTP engineering PR #2674](https://github.com/jgaethle10/forge-operator/pull/2674).
