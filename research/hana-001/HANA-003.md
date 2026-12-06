# HANA-003 | Acquisition and coordinate validation checkpoint (2026-12-05)

## Source findings
- Hamze et al., A 3D geometric model for the human forearm, Zenodo v1, DOI 10.5281/zenodo.3728255, https://zenodo.org/records/3728255. Publisher lists forearm_model.zip (1.7 MB), MD5 2ed767686667e5faeb8c04726776c786, CC BY 4.0. Bones, interosseous membrane, carpal ligaments, fibrocartilage and landmarks; not nerve/vessel/skin coverage. Use for independent geometry quality and landmarks, not assume same specimen as other atlases. Download attempted in ChatGPT container, DNS failed; raw bytes NOT acquired.
- Open3DModel right upper limb, July 2025, https://anatomytool.org/open3dmodel, catalog https://ana3d.app/en/atlas/o3d-upper-limb/. Catalog reports 707 structures, anatomist-reviewed, right side only, nerves, vessels and fascia among layers; CC BY-SA 4.0. Obtain upstream downloadable version and verify asset-level attribution, units and provenance. Educational model, not independent specimen evidence; derived from BodyParts3D/Z-Anatomy. Keep adapted datasets under applicable share-alike terms. No asset acquired.
- HRA vascular geometry paper https://doi.org/10.1038/s41597-023-02018-0 distinguishes vessel lengths and diameters from spatially registered meshes. NIH 3D versioned vascular reference meshes: https://3d.nih.gov/entries/3DPX-020961 and https://3d.nih.gov/entries/3DPX-020997. Use distinct metadata and geometry types; mesh surface distance is not centerline distance.
- Lymphatics, skin surface, annotation quality and physiological measurements remain unresolved.

## Bounded owner-host handoff
After existing Systemia private research admission and approval of network access, from the reviewed branch run:
```sh
python3 research/hana-001/acquire-forearm.py --self-test
node --input-type=module -e 'import {registrationChecks} from "./research/hana-001/landmark-registration.mjs"; console.log(JSON.stringify(registrationChecks()))'
# OUT is a NEW owner-private directory outside source checkout:
python3 research/hana-001/acquire-forearm.py --out "$OUT"
```
No scheduler or service change. Retain archive and receipt privately. Inspect member types, coordinates, scale, mesh topology and provenance; use independent landmarks, verify units and agree on target-error tolerance before overlay. The rigid three-point implementation is intentionally conservative and rejects nonrigid mismatch; it is not a complete anatomical registration method. Ten synthetic checks passed in chat execution; Python acquisition script is source-only, unexecuted as committed. No actual human scoring, runtime admission, clinical validation or publication. Prioritize a single same-frame upper limb model before cross-template registration. Record separate independent specimen validation later.
