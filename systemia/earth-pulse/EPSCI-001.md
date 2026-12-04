# EPSCI-001 geometry QA: offline synthetic review candidate

This is an independently written synthetic stress-test implementation, not an exact reproduction of the earlier local Python experiment in #2762. It uses 100 m assumed along-line spacing, 400 m across-line spacing, linear cross-line interpolation, and fixed 3x3 smoothing. Angles use an x-east/y-north mathematical axis convention, not geological azimuth. Noise is seeded Gaussian AR(1) per line with independent offsets. Deletion removes one interior line. Equal-amplitude perpendicular crossings and zero-signal line artifacts have no single target orientation; high coherence is counted but never used as a validated decision threshold.

Run tests with the existing Earth Pulse CI: `node --test tests/earth-pulse-*.test.mjs`. To inspect synthetic aggregates locally: `node --input-type=module -e "import {benchmark} from './systemia/earth-pulse/epsci-001-geometry.mjs'; console.log(JSON.stringify(benchmark('holdout'),null,2))"`.

Development and holdout use disjoint fixed seed bands, not spatial holdout of actual surveys. Do not tune on holdout or infer accuracy on geological data. GEMS method equivalence has not been established; existing GEMS continuity modules are not the underlying scientific implementation.

Source intake remains held: Hanford USGS DOI 10.5066/P9A8POB7, Cle Elum USGS survey and WGS April 2025 fault layer are catalog candidates from #2762. No observation bytes, license validation of individual downloaded assets, hashes, or actual flightline geometry are claimed here. Require actual file receipts and independent fault provenance; hold out an entire region and preregister matched spatial nulls before confirmatory scoring.

Systemia remains the authority for private mission deduplication, admission and a bounded authenticated work lease. Existing Kaidance all-R&D continuity readback is the sole reconciliation path. This PR introduces no resident, scheduler, dispatcher, owner export mutation, public scientific results or field activity. Local/CI test success is not owner-host execution or scientific acceptance.
