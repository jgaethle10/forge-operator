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
