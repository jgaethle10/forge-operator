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


## December 4 founder clarification and source-to-sale engineering

The founder reports that **Juan has already approved the website**. Treat this
as owner-reported site approval; do not repeatedly ask him to approve the
design. The source-to-paid reporting work does not require or imply access
to Juan's financial accounts, receipts, customer lists, Square, or inbox.
Exact public domain ownership, DNS authority, real production ingress and
external customer-host verification remain independent technical gates.

**New first-party inquiry label:** The self-contained English/Spanish page
can carry a bounded, nonpersonal \`otg_source\` campaign label in its URL.
The *prepared* email request appends a short reference to its subject and
body. No click event or submission is transmitted to Evercraft by this
feature; the customer can cancel the email. Juan keeps receiving inquiries
at his existing business address. Phone links still go straight to Juan
and remain **unattributed unless he voluntarily reports a source**.

| Campaign link suffix | Prepared email reference |
| --- | --- |
| \`?otg_source=fb-post\` | \`OTG-FB-POST\` |
| \`?otg_source=fb-reel\` | \`OTG-FB-REEL\` |
| \`?otg_source=ig-reel\` | \`OTG-IG-REEL\` |
| \`?otg_source=qr\` | \`OTG-QR\` |
| \`?otg_source=partner\` | \`OTG-PARTNER\` |
| unknown source or regular website visit | \`OTG-WEB\` |

An email reference identifies the *link or page used*, not proof that the
email was actually sent, an appointment made, or money collected. Do not
read, import, forward or record Juan's private customer emails without
his separate authorization. A client-side mailto cannot track calls.

**Private Evercraft ledger:** \`scripts/client001-revenue-evidence.mjs\`
stores only permitted aggregate observations in the local operator's
\`~/.local/share/evercraft/storage/commercial/client001/aggregate-evidence.jsonl\`.
The default report command is read-only and returns \`null\` (unknown)
for paid visits and revenue until actual evidence is recorded.
It does not publish private data in GitHub, issue an invoice, or estimate
a fee. See \`docs/commercial/CLIENT001-SOURCE-TO-PAID-REVENUE-PROOF.md\`.

Reconciliation rule: **paid first-time service + source evidence + owner's
voluntary aggregate confirmation** is a source-associated result.
Campaign reach, website clicks, an opened mail application, inquiries
and bookings are NOT booked revenue. An increase in the business's
monthly totals is an observed difference but not by itself proof that
Evercraft caused it. Attribution-based compensation requires agreed
written terms, not a fabricated 10% commission or an automatic invoice.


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
