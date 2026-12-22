# Insurance property evidence worksheet (v1)
A clean-room, provider-neutral foundation for an agent-reviewed quote preparation worksheet. Public or synthetic test inputs only. This is not a rating engine, insurer integration, or production deployment.

Run: `node --test systemia/insurance-property/worksheet.test.mjs`.

Each field accepts observations with value, source_ref, kind, retrieved_at and optional method. Conflicts, secondary-only evidence and invalid evidence require review. A documented value is not a guarantee of correctness; the agent confirms all values before using them. Station mileage must be a road route, hydrant distance must identify its measurement method. Keep above-grade, basement and gross areas separate. No automatic coverage, premium, eligibility or submission decision.

Next gates: bind the existing FAIE FEMA point adapter after verified geocoding; add assessor and municipal GIS source adapters, jurisdiction and road routing; obtain authorized rating-report access; reconcile conflicting measurements; test source outages and source-specific evidence freshness. Add local workspace UI only after the schema is validated. No customer records, credentials, employer workstation integration or private legacy source in this repository. Legacy applications remain intact; private archive and dependency review are separate tasks. No new scheduler.

## Local agency console (regional prototype)

From this branch, use Node 22 or newer:

```sh
node --test systemia/insurance-property/*.test.mjs
node systemia/insurance-property/agency-console.mjs
```

Open http://127.0.0.1:8787 on the same computer. Enter **100 Synthetic Ave**, city **Toppenish**, to view a synthetic printable evidence worksheet. Other addresses in demo mode return no match. Use the browser print menu to save a PDF locally. No customer identifiers or records should be entered. No database, remote access, carrier integration, or background scheduler is included.

For explicitly authorized public-source validation only, restart the console with `--live`. This calls the existing Yakima research engine; optional building-point fields must be supported by independently checked evidence and match the candidate parcel. Live mode is not approved for real agency customer use. Loopback binding, same-origin checks and a per-process form token are prototype boundaries, not multi-tenant authentication. Never proxy this server publicly. Source terms and actual coverage must be verified before commercial use. Next gate: execute all Node tests and HTTP smoke test, validate public examples, resolve building coordinates and route evidence, and integrate approved authenticated deployment through existing Systemia infrastructure.

### Address-only building lookup

The regional research engine now attempts exact address + parcel matching using Yakima County BuildingAddresses layer 0 (published schema: https://maps.yakimacounty.us/server/rest/services/Addressing/BuildingAddresses/FeatureServer/layers), then checks for a single point intersection with Assessor/Taxlots MapServer layer 5 (directory: https://maps.yakimacounty.us/server/rest/services/Assessor/Taxlots/MapServer). Results are candidates requiring independent review; no centroid, nearest building guess, multi-unit address promotion, or claim of rooftop verification. If the identity, coordinate system or footprint is unresolved, hazard collection remains blocked. Manual overrides remain agent assertions. Published layer metadata checked; actual query availability, source terms, spatial accuracy and complete Node tests still require validation before real agency use.

## Product direction: one address, dossier, then quote workflow

The dossier now exposes an allowlisted inventory of existing assessor, building, lot, recorded transfer, jurisdiction, utility, fire and hazard fields with source references, retrieval time, candidate values, review states and explicit missing fields. It is not an exhaustive public-record collection yet. It intentionally excludes owner names, contact details and unrelated personal records. Add source adapters only after verifying actual coverage, field semantics, commercial reuse permission and evidence quality. Prioritize permits and recorded improvements, roof and building materials, land use/zoning, flood panels, fire response and road-route receipts, and Washington county coverage. Do not equate transfer dates with purchase dates, raw assessor codes with carrier categories, mapped hydrant proximity with rating distances, or neighborhood wildfire data with property risk.

After researching the address, select the illustrative general homeowners worksheet or import a locally authorized JSON quote profile. Profiles define `schema: evercraft.quote-profile.v1`, name, version, product, and an ordered array of pages containing ordered questions (id, prompt, field). Field is a dossier key or null for manual questions. The console displays the example profile and supported keys. The browser projects the same in-memory dossier without another source query; custom templates are read locally, not uploaded, stored or published. Every profile is labeled unverified until independently reconciled with the applicable carrier/product/state/version; no exact Farmers or Foremost sequence is claimed. Do not copy proprietary carrier material without authorization. No automated carrier submission or eligibility decisions. Conditional underwriting paths, authentication, permissions and production deployment remain release gates.

### Planning source expansion

Official metadata inspected 2026-12-22: [County zoning](https://maps.yakimacounty.us/server/rest/services/Planning/CountyZoning/FeatureServer/0) and [Planning Permit Applications](https://maps.yakimacounty.us/server/rest/services/Planning/Planning_Permit_View_Layer/FeatureServer/0). Zoning uses a qualified candidate building point; planning applications use an exact assessor parcel number. Both are evidence candidates, not legal zoning verification, complete permit history, or proof of completed improvements. No applicant identity, mailing address, notes or comments are requested. Multiple zones, incomplete responses, and failed sources remain explicit. An exact parcel no-match does not mean no permits exist. County [Accela public portal](https://aca-prod.accela.com/YAKIMACO/Default.aspx) offers broader building, fire, planning and other searches; address and parcel search reconciliation and permitted programmatic access remain unimplemented. Municipality coverage, commercial reuse terms, live query behavior and actual Node integration tests must be independently verified before agency use. No new scheduler, paid provider or carrier access.

### Road mileage extension

The optional `roadRouting` dependency on researchYakima accepts `stationPoints` keyed by known station ID (source-linked coordinates and matching station_id), an explicit approved `router(relativeRequestPath)` transport returning OSRM-compatible JSON, and `routerSourceRef`. No default public router or network call is configured. Station-to-property requests reject bad endpoint snapping and physically implausible distance, then reuse the existing listed-directory review. The dossier displays candidate distances separately from actual responding-station mileage. Requires a locally hosted or separately authorized router, source-verified station coordinates, authoritative dispatch evidence, live tests, and release review. No customer addresses should be routed through a public demo service.
