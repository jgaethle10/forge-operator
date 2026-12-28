# Next Dollar OS — candidate

A dependency-free, phone-responsive decision UI. Serve index.html only on an authenticated, Evercraft-owned private surface after review. This candidate is not deployed. The source repository is public: **never commit actual buyer names, private messages, payment IDs, or populated snapshots here**.

## Working-copy contract

JSON envelope: schema = evercraft.next-dollar.v1, operatingDate (Pacific YYYY-MM-DD), targetUSD (number), opportunities (array). Each opportunity has a stable id and string fields buyer, owner, lane (cash/learning/channel), stage (qualify/offered/replied/funded/delivered/settled/held/closed), evidence (verified/assumption/needs evidence), offer, quote, accepted, sent, response, source, blocker, assumptions, action, due, hold, draft, payments. Monetary values are USD decimal strings or blank for unknown. Payments are positive settled receipts, one line per YYYY-MM-DD | USD | unique receipt ID; no refunds or net cash reconciliation is implemented in this candidate. Source refs are required for verified stage advancement; user entry is not independent verification. No localStorage, external dependencies, email dispatch, checkout, or scheduled work. The optional private evidence panel uses an explicitly configured same-origin HTTPS read-only route; the working-copy editor remains offline. Import replaces working copy only after confirmation; export is a private snapshot requiring canonical reconciliation. On reload unsaved changes are lost.

## Integration gate

Systemia's existing private interaction and settlement records remain authoritative. Map stable opportunity IDs and receipt IDs; validate and deduplicate on the server, enforce owner/recipient holds and role permissions, reconcile payment/refund evidence, require explicit authorization before external effects, and write an auditable receipt. Kaidance's existing heartbeat should read the same existing ledger and select the next eligible action; do not create a timer, worker, or independent scheduler. Do not add Base44 or any third-party runtime. Site must remain behind owner-approved authentication. Use source review, browser and phone testing, schema tests, import/export roundtrip, suppression tests, and read-only ledger canary before any deployment. No new revenue or live integration is claimed.


## Shared commercial evidence (One Body)
The existing Kaidance heartbeat source adapter in [#2942](https://github.com/jgaethle10/forge-operator/pull/2942) projects the private Revenue Desk receipt and recent Gmail snapshot into the aggregate `evercraft.revenue.commercial-continuity.v1` contract. This candidate reads that contract independently of the editable opportunity working copy. No second database or scheduler.

The existing authenticated owner runtime must serve only a minimal response
`{"commercial_continuity": <canonical projection>}` over HTTPS, with private
access checks and no-store headers; do NOT expose the complete private
heartbeat report. Only then may the owner-hosted HTML set
`evercraft-private-heartbeat-route` to the exact same-origin private path.
The default is blank: no endpoint is guessed, no network call is made, and
all live values remain unknown. Refresh on page entry or an explicit user
action; no new polling or manual asset handoffs. Invalid or unavailable
evidence holds. Recent Gmail outbound counts are not customer outreach;
historical and recent evidence may overlap. Payment and verified cash remain
unknown until the actual settlement/refund authority is connected.

Remaining: browser proof, authenticated route implementation in existing
runtime, canonical opportunity and organization ID mapping, sender gates,
payment/refund and fulfillment joins, CI and owned deployment. The local
working copy is not canonical and cannot grant outreach or payment authority.


## Canonical settlement panel
The existing Home endpoint `/api/executive/payments` retains its independent
`home.payments.read` scope and the existing authoritative Payments reader.
The owner deployment sets the blank `evercraft-private-payments-route` meta
field to the actual same-origin HTTPS path (including the approved Home prefix
if present). The commercial route is `/api/executive/commercial-continuity`
in #2942. Neither route is guessed or enabled by default. The seven-day
settled gross and verified order count are displayed only for a complete,
fresh, canonical snapshot. A missing, denied, stale, partial or malformed
response leaves settlement unknown. This is not daily cash, net profit,
or fulfillment; do not add it to the explicitly local working-copy scoreboard.

The existing Forge checks reuse their already-installed Chromium to run
`node scripts/probe-next-dollar-owned-browser.mjs`. The proof uses intercepted
synthetic HTTPS routes at desktop and phone dimensions, with no real
provider traffic. It checks default no-fetch, scope/authority failure,
separate financial totals and horizontal layout. This is not live owner
authentication or provider settlement proof.
