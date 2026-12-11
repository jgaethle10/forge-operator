# HANA-004 | Multilayer mesh and explicit network topology
Research source-only checkpoint, 2026-12-05. Existing draft PR #2793; no merge, production changes, scheduler or clinical authorization.

## Results
- Mesh fixture: 18 checks passed, including exact interior/edge/vertex triangle distance, degenerate/duplicate face rejection, boundary incidence, invalid frame, missing coverage and nonfixture rejection.
- Topology fixture: 12 checks passed, including three-branch star centrality, 90/90/180 degree branch angles, isolated component, duplicate edges, and rejection of proximity-inferred links.
- Prior checkpoints: 5 spatial smoke + 9 paired calibration + 10 registration checks; cumulative 54 authored synthetic checks, 1,600 prior synthetic trials. Not an independent combined CI run.
- Mesh measurements are unsigned surface distances, not centerline distances; mesh edge incidence does not prove watertightness or self-intersection-free geometry. Graph betweenness is unweighted, unnormalized, undirected; not biological flow, innervation or physiological significance. Straight edge lengths are not path lengths. Exhaustive distance queries are reference implementation, not production-scale optimized.

## Source verification and blocker
Publisher record https://zenodo.org/records/3728255 confirms 1.7 MB ZIP and MD5 2ed767686667e5faeb8c04726776c786, CC BY 4.0. Fresh container download attempt failed DNS resolution (curl exit 6); no raw bytes acquired. https://ana3d.app/en/atlas/o3d-upper-limb/ documents same-frame right upper limb educational model of 707 structures with nerves and vessels, CC BY-SA 4.0; no claim of skin or lymphatic coverage, acquisition or independent donor validation.
Next: owner-authorized acquisition on NextGen through the existing Systemia research admission path, retain archive hashes, verify geometry units/frame and per-layer spatial coverage, select validated anatomical landmark annotators. Do not mark missing geometry as zero distance; never substitute fixture results for patient or anatomical results. No human scoring enabled.

## Independent replay (on reviewed source checkout, no network)
```sh
node --input-type=module -e 'import {meshChecks} from "./research/hana-001/mesh-atlas.mjs"; import {topologyChecks} from "./research/hana-001/explicit-topology.mjs"; console.log(JSON.stringify({mesh:meshChecks().passed,topology:topologyChecks().passed}))'
```
Expected mesh 18, topology 12. This command has not been run on NextGen. Existing medical evidence and Kaidance private mission admission/readback still required. No new scheduler. No clinical claims.
