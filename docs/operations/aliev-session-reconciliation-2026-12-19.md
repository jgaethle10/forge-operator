# AliEV observed-session reconciliation

Review-only source candidate on current main aca65f8007c26f0cc61171abbad8338d4852aaca. Preserve exact previously developed source. #2764 (f3be1cd6113ab7e1c8fec6e092bd5462e7227c79) 8/8 previous workflows; #2759 (6775d115fdf0502a89c1ff59675d14e9cd2c458d) 13/13 previous workflows. Four exact blobs, all absent from pinned main:

- systemia/aliev/collectors/nyc-session-publisher.mjs — ea084d9079e7cf985d06be8be275d877c4cc952b
- systemia/aliev/collectors/nyc-session-publisher.test.mjs — c3cb4f2c8b5e8bfb0cc1d9ccae9a83a44e90ded9
- systemia/organism/kaidance-aliev-session-continuity.mjs — 522cadf55d95d448ff4d4e88079018ea36569783
- systemia/organism/kaidance-aliev-session-continuity.test.mjs — 38a70b96aa52a091a9adc5b4b76567d2935c3709

Reapply only the existing review-only heartbeat/next-action integration and tests, retaining newer inventory and atmosphere changes. Source publisher probe remains a separate bounded GET library, not called by heartbeat. Existing CI only; no added clock, live probe, data ingest, paid source, release or customer contact. Historical 685235 represented sessions, 224 sites, five jurisdictions as of 2026-09-29; not a current observation. Frozen resident source route remains frozen pending authenticated owned-source reconciliation and report-consumption proof.

This candidate overlaps the heartbeat runner/next-action paths with unified continuity #2992 and must be reconciled into that reviewed release before any activation; do not independently install or merge competing runtime candidates. Commercial truth draft #2985 already exists and passed its prior CI; keep it as the commercial review authority, not a newly invented checkout. Older RIVET variants, partner-controlled source, legacy refresh/shadow schedule #1166 and brand/site-plan branches remain separately held for ownership, source parity and duplicate-work review. No claim of complete portfolio recovery.

## Dec 29 archive-first global recovery increment

Recovered GlobalEVExplorer original member SHA-256 b9ba833ae1b3063899a40d9a40670ed02bb2cde56e717ff9dffa802dc5d7f80b, increment 10. Its 15 entity reads are not evidence of 15 currently populated or rights-cleared layers. Compare the original names and query caps with the existing `ALIEV_LEGACY_DOMAIN_MAP` rather than creating another data registry. The read-only parity function reports one exact mapped entity (EVObservedUsageAggregate to observed_sessions), fourteen unmapped in this particular adapter, and never asserts current coverage or admission authority. This is not an exhaustive survey of every owned collector or possible equivalent domain.

| Original category | Exact historical layer count | Recovery review |
| --- | ---: | --- |
| Vehicle stock | 10 | Reconcile scope and identity, stock date, source rights and existing local_ev_stock consumers. Do not collapse country, regional, ZIP and vehicle-class scopes. |
| Registration flow | 2 | Keep separate from stock; reconcile period, source categories and overlap. |
| Observed aggregate usage | 1 | Existing adapter route; raw rows, provenance, source freshness, rights and full-corpus restore remain unverified. |
| Infrastructure planning | 1 | Distinguish existing/proposed and historical planning vintage from operating inventory. |
| Indicators | 1 | Preserve units, scope, denominator and source definition. |

The archived observed usage schema member SHA-256 2d9623765335077ccec16253bd424584d19b026e7008bc05cb02ff2ce10fe1e6 admits custom periods and estimated status; the owned observed-session adapter now explicitly excludes estimates, modeled evidence, invalid/nonpositive supplied confidence, missing source references and invalid custom intervals. Imported partial observations remain distinct and can pass the narrow structural guard when valid. Excluded originals remain in custody; structural admission is not a rights decision or proof of observed facts. No migration or network activation is authorized.

Existing continuity inspection includes the parity metadata; no second heartbeat, external source request, new store, commercial release or automatic historical import. Recovery order: reconcile country/source scope, source/member hashes and exact existing equivalent routes first; implement and independently test one compatible layer at a time, retaining original semantics and caps without claiming completeness. The prior c44c6fafb834a3a95e1f83cdd4b3b3a4492ac622 passed 18/18 CI workflows. Revalidate the new exact head separately.


## Dec 29 source recovery checkpoint: exact engineering and actual published aggregates

At exact head 5400c8041c611b4946a12a281aabc0c8b375a6a8 all 18 observed CI workflows succeeded. Supersedes the historical one-of-15 mapping statement above: all 15 original entity types now have owned adapter routes, with scoped paginated read review, site evidence review and three-node research assembly. These are tested synthetic engineering capabilities, not a restored live corpus. No new runtime or customer admission.

### Existing PennDOT candidate — independent primary readback

[Official PennDOT NEVI program](https://www.pa.gov/agencies/penndot/research-planning-and-innovation/electric-vehicles-and-alternative-fuels/national-electric-vehicle-infrastructure-nevi-formula-program), usage table read December 29, 2026. Program scope: Pennsylvania NEVI-funded stations. Publisher says quarterly updates about one month after quarter end.

| Period | Published sessions | Published kWh | Derived kWh/session |
| --- | ---: | ---: | ---: |
| 2026-07-01 through 2026-09-30 | 49378 | 1928079 | 39.05 |
| 2023-12-21 through 2026-09-30, cumulative | 195601 | 7716233 | 39.45 |
| Pre-Q3 residual, calculated cumulative less Q3 | 146223 | 5788154 | 39.58 |

The residual is arithmetic conditional on the two table scopes being consistent, not an independently published prior-quarter measurement. The cumulative figure includes Q3; never add them. Program aggregate is not station-level observations, utilization, contemporaneous station count or a forecast. No commercial redistribution clearance inferred from public visibility. Original registry's PennDOT operational status candidate remains separate. None of these values added to AliEV's historical spatial-session corpus.

### Existing Boulder lane — license and freshness discrepancy

[Official metadata](https://www.arcgis.com/sharing/rest/content/items/95992b3938be4622b07f0b05eba95d4c/info/metadata/metadata.xml?format=default&output=html) identifies one row per transaction for city-owned charging stations and CC0, quarterly nominal cadence. [Primary ArcGIS service schema](https://services.arcgis.com/ePKBjXrBZ2vEEgWd/arcgis/rest/services/Electric_Vehicle_Charging_Station_Data/FeatureServer/0?f=pjson) read December 29 exposes a non-spatial table and `dataLastEditDate=1701895620243` (2023-12-06T20:47:00.243Z). This is server edit metadata, not latest observation. Count-only query inaccessible from this environment. Do not assert new 2024–26 rows, refresh receipts or site coordinates. Existing Boulder adapter and historical December 2023 cutoff require reconciliation before a new import; do not create another ingestor.

### International benchmark candidate, not mapped site coverage

[Kim et al., A dataset for multi-faceted analysis of electric vehicle charging transactions](https://pmc.ncbi.nlm.nih.gov/articles/PMC10907370/) reports 72,856 sessions across 2,119 chargers during September 30 2021–September 30 2022, with charger location categories and energy/duration fields. Paper reports CC BY 4.0 for [Figshare dataset DOI](https://doi.org/10.6084/m9.figshare.22495141.v1); repository access failed, exact dataset terms/bytes unverified. Contains user and transaction identifiers, so no raw download or identity ingestion attempted. Only privacy-reviewed non-identifying aggregate acquisition may be considered, with attribution and actual scope confirmed. Do not claim geographic site coverage from anonymized categories or sum with US historical corpus. Check existing international source records for duplicate first.

### Owned host acquisition handoff — no execution in this session

Reuse the existing source recovery lane and current owner-approved host workflow, not a new scheduler. First obtain original WSDOT 2025 point ZIP from the official directory https://data.wsdot.wa.gov/geospatial/DOT_TDO/TrafficGeoportal/ and confirm the published size 693515 bytes; preserve original bytes and SHA-256 in the existing evidence custody location, capture metadata and applicable planning-use restrictions, inspect member list before extraction, then convert using actual declared CRS and run existing archive review. Size alone is not authenticity. Reconcile with annual point and consolidated workbook sources before import. The other 20 exact filenames are documented in existing #2985 commercial source register (head 4e5b928c1554f2585c8eee253258fed8b44d9506). Host/network unavailable in this session; no new source files obtained. No automatic runtime dispatch, paid source, data ingestion, or commercial release.


### Dec 29 follow-up: primary regulator and municipal utility operating benchmarks

**Internal evidence review only; not an import or live-source scan.** The public reports below have accessible text; screenshot requests failed, so chart-only transcriptions remain held. Do not add any of these figures to the spatial session corpus. Check cross-source overlap and dataset-specific reuse conditions before admission.

**Rochester Gas & Electric (RG&E), New York EV Make-Ready program.** [September 15, 2026 semiannual regulatory filing](https://documents.dps.ny.gov/public/Common/ViewDoc.aspx?DocRefId=%7B504AAAA0-0000-C838-BD9F-D0D317870148%7D), sections 2.3.3 and 2.3.7, gives the following available-data totals for Jan 1–Jun 30, 2026:

| Charging class | Reported sessions | Reported energy (kWh) | Calculated energy/session (kWh) |
| --- | ---: | ---: | ---: |
| Level 2 | 37753 | 795462 | 21.07 |
| DC fast | 36806 | 1543505 | 41.94 |
| Combined | 74559 | 2338967 | 31.37 |

Class counts and energy sums independently reconcile to published combined totals. Ratios are aggregate energy divided by reported sessions, not independently verified event-level means; different missing-data coverage may affect comparability. The report's DCFC historical data scoring table has 6,388 of 6,705 data points (95% rounded), including attestations; this is not a 95% count of measured sessions. Level 2 scoring table reports 74,237 of 94,410 (79% rounded), with an inconsistent NYSEG label in surrounding prose despite the RG&E filing; hold attribution of that coverage table pending visual/source review. Hour-of-day chart text extraction sums DCFC 36806 and L2 36882, versus reported 36806 and 37753; not a reconciled distribution. Report states graph outliers may be excluded. Do not use hourly transcriptions or chart-derived duration/peak values until original exhibits and images are checked. No assertion of site-level coverage, new current sessions, overlap-free New York inventory, or charger uptime. Existing NYC municipal corpus is a different source family; potential overlap unresolved.

**Burbank Water and Power (California).** [Municipal utility report, public charging port statistics](https://burbank.granicus.com/DocumentViewer.php?file=burbank_1d947b04400ee0e263fc385f6fbcd195.pdf&view=1#page=24) gives FY2024/25 year ending June 30, 2025: 128604 sessions and 2370228 kWh, 37% published charging occupancy. June 2025 alone: 11555 sessions, 224258 kWh, 43% occupancy, 108 total ports and 107 available. June is included in FY total; lifetime totals are another overlapping scope. Occupancy is utility-defined charging time over available hours, not plug-in dwell or port uptime. FY energy per reported session 18.43 kWh; June 19.41 kWh. No division by end-period port count to infer annual utilization. Existing Palo Alto/other California records remain separate and unaltered. Publicly published program/network benchmarks, not address-level observations or commercial rights clearance.

Engineering and commercial exact draft pins independently verified before this documentation increment: #2997 07cfb6ad7ca4c0e3758dbd55b6df14985725f60c 18/18 successful workflows; #2985 1f860c9e1dc4e04658608d561c4b1f2e47ed2456 25/25. CI success is not checkout or deployment approval. Actual source exports, rights review, cross-source reconciliation and current site-level acquisition remain held. No new collector, raw session identifiers, infrastructure, external contact, payment or deployment.
