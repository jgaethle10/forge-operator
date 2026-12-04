# Client 001 | On The Go | source-to-paid proof without owner homework

**Version:** v1, 2026-12-04. **Owner-approved website (founder report).**
The customer-facing site is not being publicly launched by this change.
**Verified business growth attributable to Evercraft: UNKNOWN.**
This is a reporting instrument, not a compensation contract.

## Practical workflow

**Evercraft:** Publish approved marketing assets with tagged URLs, such as
?otg_source=fb-reel or ?otg_source=ig-reel. The bilingual site retains its
existing direct phone and email contact routes. The prepared email generated
by the service-request button gains a short reference in the subject and
body, such as [OTG-FB-REEL]. No HTTP tracking request is sent.

**Juan:** No login, special phone number, call forwarding, call recording,
spreadsheet, automatic financial access, customer export, receipt sharing,
or weekly chore. He answers customers normally. Only when natural, if
he volunteers a single aggregate such as "Two new customers came from
that Reel and paid for their first services," Evercraft records it, with
the combined actual sales amount only if he provides it. Silence = unknown.

**Evercraft:** Preserve campaign evidence from its own work. Count an
inquiry only when a real incoming request is observed with permission or
voluntarily reported by Juan, not because a mail link was clicked.
Count a booking only when Juan reports it. Count completed paid first-time
visits only when Juan confirms the aggregate and the source signal.
Store no customer names, phones, email addresses, vehicle identifiers,
private customer correspondence, card details or receipts.

| Campaign URL suffix | Prepared email reference |
| --- | --- |
| ?otg_source=fb-post | OTG-FB-POST |
| ?otg_source=fb-reel | OTG-FB-REEL |
| ?otg_source=ig-reel | OTG-IG-REEL |
| ?otg_source=qr | OTG-QR |
| ?otg_source=partner | OTG-PARTNER |
| omitted or invalid | OTG-WEB |

A tag identifies the link used in an email composer. It does not establish
that the email was sent, an appointment made, or a transaction paid.
It can be copied or spoofed. Calls remain unmeasured unless voluntarily
reported. No cookie, client ID, local browser storage, pixel or third-party
analytics are added by the tagging feature.

## The private aggregate ledger

Code: scripts/client001-revenue-evidence.mjs

Default private path outside the Git checkout:
~/.local/share/evercraft/storage/commercial/client001/aggregate-evidence.jsonl

It is created only when Evercraft records real evidence. The file uses
permission mode 0600. No service, scheduled task, CI or customer page
automatically writes entries. Prefer engineering work on NextGen.

Read-only report, including when there is no recorded evidence:

    node scripts/client001-revenue-evidence.mjs report

With no paid evidence, owner_confirmed_first_paid_visits,
confirmed_paid_revenue_cents and independently_verified_incremental_revenue_cents
are null (unknown), NOT zero. The report never authorizes an invoice.

### Recording real, voluntarily confirmed aggregates

Each event uses only id, period, source, stage, count, revenue_cents,
evidence, source_signal, evidence_ref, recorded_at and first_time_only.

**The following is a fictional example. It is not evidence of any paid
Client 001 work. Do not record these figures as real.**

    {
      "id": "C001-EXAMPLE-PAID-01",
      "period": "2026-12",
      "source": "fb-reel",
      "stage": "paid_first_visit",
      "count": 2,
      "revenue_cents": 20000,
      "evidence": "owner_aggregate",
      "source_signal": "coded_email_and_owner",
      "evidence_ref": "owner-aggregate-verbal-dec-01",
      "recorded_at": "2026-12-04",
      "first_time_only": true
    }

For a REAL owner-confirmed aggregate, Evercraft places accurate JSON in
a private non-repository event file, replacing the example with verified
facts, and uses:

    node scripts/client001-revenue-evidence.mjs record --event /path/to/private-event.json
    node scripts/client001-revenue-evidence.mjs report

Source may be web, fb-post, fb-reel, ig-reel, qr, partner or other.
Paid first visits require evidence owner_aggregate and source_signal
coded_email_and_owner or owner_reported_campaign. If the count is known
but the actual amount is not, revenue_cents must be null.
Never substitute the advertised starting price for completed revenue.

Optional business_total with source all and owner_business_aggregate permits
comparison of two consecutive months' volunteered total sales amounts.
There is no need to request these totals from Juan proactively. Any
observed month-to-month change is marked NON-CAUSAL.

## Reporting standard

Distribution is a verified Evercraft campaign action. An inquiry is an
actual incoming request, not a click. A booking is a voluntarily reported
scheduled job. A completed paid first visit is a reported new paid customer.
Revenue is documented only when Juan provides the aggregate actual payment.
Source-associated gross revenue is NOT incremental company revenue, profit
or proof Evercraft alone caused the job. Existing customers, repeats,
cancellations and jobs that would have happened anyway must not be claimed
as newly generated business.

A credible incremental impact study would need comparable pre-activation
periods or a control, with seasonality, capacity, price changes and
existing customers accounted for. Without such evidence, the increment
remains unknown. A future commission or subscription invoice requires
SEPARATE written terms for rate, qualifying work, refunds, repeat customers,
attribution window and reconciliation. No commission rate was agreed in
this ledger. The tool issues no invoice.

## Safety and ownership boundaries

No client CRM or financial login. No monitoring Juan's inbox. No special
phone number or call recording. No customer-identifying analytics.
No customer information in GitHub. No scheduler. No live site publication
or production Caddy/DNS change. The owner has approved the website as
reported by the founder, while public-domain rights, production ingress,
trusted TLS and external tests remain separate technical release gates.
