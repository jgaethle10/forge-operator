# Client 001: On The Go | Manual Growth Evidence Log

**Private operational tracking standard** · Updated 2026-11-16 · Owner of client relationship: Evercraft · **No client homework or financial access**

## Why this exists
Until a first-party measurement route has the client's approval, Evercraft documents **our own marketing activity and public reactions**, then only adds **optional, client-volunteered aggregate outcomes**. Juan does not need to log into a product, install anything, share Square/bank data, supply customer details, or confirm every event.

## What is already evidenced

| Record | Evidence we actually have | What it proves | What it does not prove |
| --- | --- | --- | --- |
| C001-A01 | On The Go English commercial delivered and shared; founder provided Messenger/Facebook screenshots | Creative delivered and public distribution occurred | Customer leads or revenue |
| C001-A02 | V41 Spanish-language commercial shared with Juan; screenshot shows thanks and positive reaction | Client received additional creative and responded positively | Spanish campaign results or new sales |
| C001-A03 | Interactive English/Spanish client review linked at https://jgaethle10.github.io/forge-operator/clients/on-the-go/review/ ; founder's message screenshot | Client has a working site preview to review | Approved customer launch or traffic |
| C001-A04 | Founder reports positive usability feedback from Juan privately (do not reproduce private messages in this public repository) | Client approval of general design usability | Approval of prices, promotions, booking operation, or revenue impact |

**Status as of this note:** On The Go customer inquiries specifically caused by Evercraft = **unknown**; paid services from Evercraft marketing = **unknown**; revenue from referrals = **unknown**; total business revenue growth = **unknown**. Never replace “unknown” with 0.

## The only workflow

1. **Evercraft records actions from our side**, including what was posted/sent, channel, link, date, and whether it worked. Keep original evidence in authorized storage rather than copying personal messages into this repo.
2. **Evercraft records volunteered interest** (public comments, inbound requests, business introductions). Do not confuse leads for Fallen Studios commercial orders with leads for On The Go oil-change services.
3. **When natural, not after every post**, ask Juan one unobtrusive question: “Have any customers mentioned seeing the commercial or that new page?” Silence means unknown; no repeat pressure.
4. **If Juan voluntarily reports a booking or completed paid job**, record aggregate counts, amount only if he offers it, approximate timing, reported source, and confidence (self-reported, documented, or verified). Do not copy customer names, phone numbers, email, address, license plates, VINs, card details, or screenshots of his private books.
5. Report results in clear categories: **distribution / interest / inquiry / booked / completed paid / documented amount**. Each stage is distinct. Client-reported revenue is not independently verified, and source-associated paid work is not proof of causality.
6. **Weekly internal review only**, no recurring form for Juan. Review source opportunities, funnel dropoffs and next useful action. Do not imply the live customer preview has active tracking; it currently does not.

## Manual activity log: append verified events here

| When | Channel / asset | Action | Evidence reference | Outcome type | Observed outcome | Proof status |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-11-16 (reported) | Messenger · On The Go review link | Juan reviewed bilingual preview | Screenshot shared by founder in chat | Client feedback | Positive review of design clarity (private correspondence) | Reported, visual evidence |
| 2026-11-17 | Evercraft-owned On The Go review site | Released V4 bilingual two-step package matcher, customer FAQs and selected-service inquiry; live HTTPS verified | PR #2236; release CI #44214671573 / #44214672107; public HTTPS canary #44214826257 | Customer experience | Preview deployed; not promoted or approved as a booking service | Verified technical release; paid revenue unknown |\n| Pending | Evercraft channels | Next approved promotion | TBD | Distribution | Unknown | Not started |
| 2026-11-17 | On The Go review website | Corrected desktop phone-only navigation and unprofessional 'Call Juan' CTAs; made desktop email first with a copyable business address, kept phone option for mobile | PR #2237; external HTTPS verification #44217721776 | Conversion usability | V4.1 live preview verified; no bookings or revenue claimed | Technical release verified, commercial outcome unknown |
| Pending | Customer contact | Referral/booking signal | TBD | Inquiry / booking | Unknown | Not reported |
| Pending | Juan optional follow-up | Service completed and paid | TBD | Paid outcome | Unknown | Not reported |

## What Evercraft should do next (without touching client accounts)
- Keep refining the branded customer journey based on Juan's feedback, then ask for explicit customer-facing launch approval once.
- Identify and personalize a few Yakima-area business leads suited to Juan's actual service capacity; drafts are not sent without client agreement.
- Use our own permitted public channels to distribute the approved assets.
- Observe first-party links only if consent/privacy notice and a measurement system are in place; a call-button tap is not a completed call or job.
- After there is an actual reported or verified paid first visit, produce a case note that labels its evidence level.

**Rule:** Better evidence beats big invented numbers. Juan gets useful work, not administrative overhead. Future revenue sharing requires a separately agreed contract.

## Owner-approved site versus measurement and payment authority (2026-12-04)

The founder confirms Juan **already approved the website**. That supersedes the
older "approval pending" shorthand in this historical log. Preserve the
original artifact and date-specific notes as historical evidence, but do not
keep asking for the same site approval. This confirmation does **not**, by
itself, establish a registered domain, delegated DNS, a live customer hostname,
financial data access, permission for tracking, or any fee based on results.

### Proof-first, zero-homework measurement plan

- **Before launch:** Evercraft takes a dated snapshot of observable website
  functionality, existing public discoverability, existing distributions,
  campaign links, and any *already available* public lead signals. Existing
  monthly paid jobs, revenue and inbound calls are **unknown** absent a
  consensual aggregate from Juan. Unknown is never zero.
- **Our distribution:** Use short, campaign-specific source codes on Evercraft's
  own approved links and keep a private evidence reference for each posted
  creative, channel and date. Clicks and impressions are not customers.
- **Our site:** First-party aggregated page visits and CTA *intent* may be
  observed only after an approved privacy notice and measurement deployment.
  No cookies, pixels, fingerprinting, visitor IDs, raw IP storage or third-party
  marketing SDK by default. A tap to email or call does not prove an actual
  inquiry, booking or paid job. An email drafted on the visitor's device may
  never be sent.
- **Qualified outcomes:** Allow the owner, if he *volunteers* a simple monthly
  total, to report aggregate inquiries, bookings, completed paid jobs and
  rough revenue separately. No access to his books, bank, Square, customer
  contacts, VINs or client records. Stop if he does not want to participate.
- **Compare:** Show dated before/after observed rates with matching observation
  windows and clear conditions: seasonality, job capacity, response time,
  geography, organic demand and other promotions. Don't present correlation as
  proven incremental sales or claim a precise percentage of all growth.
- **Value and compensation:** Distinguish customer gross sales, gross profit,
  attributed leads, verified completed jobs, and **Evercraft's fee**. No
  commission or performance claim arises from an analytics event. A separate
  agreement must define attribution window, baseline, disputed sources,
  cancellations, refunded work, collection, margin, consent and audit rights.
  Never calculate the fee from unverifiable job counts.

The pure offline model at `systemia/clients/client001/growth-ledger.mjs`
validates aggregate records without network calls. Test with:

```bash
node --test tests/client001-growth-ledger.test.mjs
```

Example **synthetic**, not a real On The Go result:

```js
import {summarizeGrowth} from './systemia/clients/client001/growth-ledger.mjs';
const summary=summarizeGrowth([
  {day:'2026-12-04',source:'evercraft_social',source_type:'distribution',
   stage:'distributed',count:1,evidence:'observed',evidence_ref:'synthetic001'}
]);
// 1 distribution; inquiry=0, completed_paid=0 for this synthetic input;
// customer revenue=null, incremental revenue=null, Evercraft fee=null.
```

**No customer analytics is live by adding this model.** Deployment and
recording of real observations need scoped authority, retention and privacy
review. Store private aggregate ledgers outside the public Git repository.
