# Insurance product security and vendor readiness
Date: 2026-12-24. Status: independent development only; deployment HOLD.
This is an Evercraft engineering baseline, not carrier policy, a legal opinion, an approval, or a compliance certification. Do not test or inspect carrier systems. No external outreach, employer device installation, customer data, carrier sessions, live voice, or office compute enrollment. Develop on independently owned infrastructure with synthetic fixtures; public non-customer property evidence only in separately reviewed source tests. Review employment/IP agreements before commercial work; no claim of ownership from this document.

## Public-source register (reviewed 2026-12-24)
- [Farmers Atmos help](https://eagentsaml.farmersinsurance.com/loginFiles/atmosHelp.html): device posture blocks access; refers to Device Security Program Packet. Actual packet, agency acceptable use, vendor permissions, appointment terms and approved deployment route not verified. Do not bypass device controls.
- [WAC 284-04-120](https://app.leg.wa.gov/Wac/default.aspx?cite=284-04-120) includes producers in licensee definition. [WAC 284-04-400](https://apps.leg.wa.gov/wac/default.aspx?cite=284-04-400) conditions its service-provider opt-out exception on initial notice and contractual purpose limitations. Other exceptions have separate conditions. Counsel must determine applicable disclosure basis and agreements; do not assume all public data or opaque refs are nonprivate.
- [WA OIC 2024 AI advisory announcement](https://www.insurance.wa.gov/about-us/news/2024/kreidler-reminds-insurers-proper-use-artificial-intelligence): insurers remain subject to applicable insurance laws for AI-assisted actions. This is regulator guidance to insurers, not vendor certification. [AI Advisory Board](https://www.insurance.wa.gov/laws-rules/legislation-and-rulemaking/legislative-committees-and-work-groups/ai-advisory-board) is advisory, not an approving authority.
- [NY AG Assurance 25-043](https://ag.ny.gov/sites/default/files/settlements-agreements/farmers-insurance-exchange-assurance-of-discontinuance-2025.pdf), paragraphs 28(f),31,33,34,37-39: benchmark for inventory, development/testing, authentication, vendor assessment, incident response and compliance records. January 1, 2027 inventory milestone applies to the named respondents under that assurance, not Evercraft. Six-year documentation requirement applies to specified respondent reports, not a blanket customer-data retention policy. Use as a design reference, not an assertion of Washington applicability.
- [RCW 9.73.030](https://app.leg.wa.gov/rcw/default.aspx?cite=9.73.030): private recording/transmission generally requires all-party consent, with statutory exceptions. No actual voice intake or transmission until specific legal, provider and consent review.
- [RCW 49.44.140](https://app.leg.wa.gov/rcw/default.aspx?cite=49.44.140) and [49.44.150](https://app.leg.wa.gov/rcw/default.aspx?cite=49.44.150): invention-assignment exceptions and disclosure duties; own-device development alone does not settle rights. Review agreements with qualified counsel.

## Data flow inventory (source inspection; not live network observation)
| Flow | Intended contents | Actual boundary / unresolved risk |
|---|---|---|
| Browser -> local console /research | synthetic address or separately approved public civic fixture | HTTP POST; loopback and form token are not authentication; live research sends query parameters to public GIS sources. Never submit a customer address as a public fixture. |
| Local console -> browser dossier | allowlisted property evidence and provenance | HTML includes hidden dossier JSON; hidden is not secret. Browser inspection, print/PDF, history, cache and extensions require review. No private values allowed in this pilot. |
| Browser local quote-profile file -> quote-ui | authorized illustrative questions | local file read; no upload by current UI design; proprietary templates not approved; no carrier semantics verified. |
| Browser -> /contact-draft | fixed scenario/language/channel | neutral drafts only; no recipient or send action. Human verifies language, facts, approved recipient/CC. |
| Browser -> /queue-review and /task-plan | synthetic opaque references and timestamps | opaque syntax is not deidentification; no actual record import; snapshot supplied by caller; plan returns redacted review metadata. |
| Account-note helper | synthetic Interaction Ledger event, action/time, supplied binding | hash comparison only; no authenticated provider or tenant identity; no note or CRM write. Not exposed to browser. |
| Future models, logs, telemetry, backups, voice and CRM | not approved | no actual customer context to personal AI accounts, GitHub, dev workstations or distributed agents; future private inventory must cover each destination and subprocess. |

## Evidence-to-control matrix
| ID | Candidate control | Existing source or verified evidence | Missing acceptance evidence |
|---|---|---|---|
| INS-01 | Device approval and isolation | console loopback/Host/Origin/token checks; prior office runtime absent | actual security packet, approved endpoint and install process, isolation test; never bypass posture |
| INS-02 | Privacy and purpose limitation | field allowlists, draft enums, no CRM or customer dataset by design | independent data inventory, legal basis, DPA, retention/deletion and browser exposure tests |
| INS-03 | Tenant authority | existing Passport and Execution Gate designs; Raven planning holds | real identity, MFA, scoped grant/revocation, approved insurance capability and integrated execution-gate enforcement |
| INS-04 | Secure change review | pinned revision 19ae02da51d2b2d75e619bcaa4d6c21bdcc7967b; Forge run 51655165005 job 159670620855: 13 suites 199/199; 25/26 workflows, separate FAIE failure | SBOM/dependency and secret scans, threat model, independent scoped security review, signed release + rollback; no production claim |
| INS-05 | Contact and outcome integrity | canonical Interaction Ledger event hash, review-only Raven; successor 9e08dee8b500351427ae77c0c66c1031a9670a09 awaiting CI | independent provider binding, delivery/outcome distinction, duplicate and note reconciliation; no send or note authority |
| INS-06 | AI quality and fairness | property candidate vs verified field distinctions, no rating/binding output | approved representative synthetic benchmark, source/translation accuracy, uncertainty and bias review, licensed human review |
| INS-07 | Incident and recovery | existing Systemia control-plane/Execution Gate primitives | private incident owner, detection drill, revoke/stop, recover/restore, retention and reporting review |
| INS-08 | Voice | existing voice research only | independent consent, retention, provider agreement, local test and approved human fallback |
| INS-09 | IP/vendor status | source provenance and history | employment/assignment review, permissions for carrier material, contract/vendor approval; no claim of endorsement |

## Independent acceptance plan
1. On owned isolated test equipment, trace all synthetic HTTP/browser/model subprocess egress; verify default routes do not call sources, no hidden unallowlisted fields, no customer data in fixtures, logs, artifacts or crash reports. Test fake private markers, browser print/history and clipboard boundaries. Never probe third-party systems.
2. Reuse Passport/Execution Gate to test missing, expired, cross-tenant, revoked, replayed and wrong-purpose grants. Verify no worker starts or authority is minted by browser form or a supplied receipt. Do not remove the capability contract hold.
3. Test forged/duplicate event, mismatched subject/time, receipt replay, rejected or unknown delivery and incorrect note. Actual contact and successful customer reach are distinct. No automatic account updates.
4. Run dependency/SBOM and secret checks against exact approved source, remediate findings, document independent privacy/security review and reproducible rollback. Track negative outcomes, not just test totals.
5. Test accuracy and translation with fictional records, unresolved source conflict and language ambiguity, including the human refusal/hold path. No decisions about actual insurance eligibility or coverage.
6. Before any real agency use: authorized legal/security reviewer resolves all policy, vendor, data, licensed action and IP gaps, and explicitly approves exact scope/device/release. Keep approval records in the authorized private environment; never commit them. No deployment or spending from this document.

No parallel scheduler, new registry, or new authority system. Route any future approved mission through existing Systemia and Kaidance. This is a source-level checkpoint only.

### Containment hardening checkpoint

Candidate code narrows the console live research path to the existing civic fixture allowlist, rejects extra/duplicate research inputs and manual live point overrides, requires matching parcel street/city before rendering, and returns no form token or dossier on errors. Same-origin resource policy and explicit browser connect-src none add defense in depth. Two synthetic HTTP tests cover denied request markers, zero research calls on rejected input, mismatched source identity and canonical accepted fixture. Pending exact-head CI. Not a claim of full egress prevention, browser storage isolation or carrier approval.

### Adversarial agent input checkpoint

Candidate reuses the existing Raven adapter and its test suite. Rejects inherited authority claims, symbol/hidden fields, accessors, unknown queue envelope fields and invalid calendar rollover timestamps before planning. Three regression groups exercise inert records versus synthetic hostile agent objects; no new Passport grant or execution capability. This tests application input boundaries, not arbitrary hostile in-process code (including proxies), real identity authentication, agent containment or revocation. Exact-head CI pending; use existing isolated Black Box/Containment research to extend future tests, never carrier systems.
