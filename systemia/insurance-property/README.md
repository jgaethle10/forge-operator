# Insurance property evidence worksheet (v1)
A clean-room, provider-neutral foundation for an agent-reviewed quote preparation worksheet. Public or synthetic test inputs only. This is not a rating engine, insurer integration, or production deployment.

Run: `node --test systemia/insurance-property/worksheet.test.mjs`.

Each field accepts observations with value, source_ref, kind, retrieved_at and optional method. Conflicts, secondary-only evidence and invalid evidence require review. A documented value is not a guarantee of correctness; the agent confirms all values before using them. Station mileage must be a road route, hydrant distance must identify its measurement method. Keep above-grade, basement and gross areas separate. No automatic coverage, premium, eligibility or submission decision.

Next gates: bind the existing FAIE FEMA point adapter after verified geocoding; add assessor and municipal GIS source adapters, jurisdiction and road routing; obtain authorized rating-report access; reconcile conflicting measurements; test source outages and source-specific evidence freshness. Add local workspace UI only after the schema is validated. No customer records, credentials, employer workstation integration or private legacy source in this repository. Legacy applications remain intact; private archive and dependency review are separate tasks. No new scheduler.
