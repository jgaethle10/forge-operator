# Direction correction: Evercraft already has its own Blender-class editor

**Primary proprietary path: Fallen World Forge / Evercraft Spatial.** This external Blender study is an interoperability and benchmark investigation only. It must not restart the graphics architecture or displace our existing editor.

The October 25, 2026 Evercraft portfolio explicitly lists **Evercraft Spatial / Blender-class Editor** as a versioned editable 3D world graph with agent collaboration and rights lineage. Its concrete implementation lineage is **Fallen World Forge**:

- PR #746 (Oct 1): native 3D scene kernel.
- PR #822 (Oct 2): native 3D kernel and live WebGL editor; superseded.
- PR #893 (Oct 5): editable mesh and owned native renderer; superseded.
- PR #967 (Oct 7): World Forge v4, canonical Blender-class spatial build.

PR #967 contains a substantial prototype across 23 files / 5,749 additions: a versioned scene schema, asset rights/evidence lineage, hierarchy, geometry/material/graph/animation/simulation data contracts, editable vertex/face mesh topology, extrusion/inset/vertex movement, topology validation, command planning, a WebGL2 editor, HTTP/CLI paths, digest-bound mutation receipts, undo, and cinematic-shot handoff.

**Important maturity boundary:** PR #967 remains open and unmerged, last updated October 7, and currently reports not mergeable against main. The native wireframe and solid renderers are SVG previews only; they explicitly deny production-render and publication authority and reject unsupported geometry/simulation. The data model describes more than the working editor/renderer can execute. Sculpting, retopology, UV work, advanced material/lighting, production rendering, and real physics/simulation remain later build slices.

The intended architecture is:
- **World Forge / Evercraft Spatial:** canonical authoring, scene graph, mesh editing, rights/provenance, human/agent edit operations.
- **World Engine:** reusable rendering/runtime layer.
- **Fallen:** cinematic shots, continuity, shot review, timeline and delivery.

The right next engineering action is to recover and reconcile World Forge v4 onto current main, re-run its focused tests and browser/editor proof, then expand the owned renderer in measured slices. Blender may remain an optional import/export, reference, or compatibility tool. Do not install it as a prerequisite or treat it as the product.

## Updated NextGen host receipt (2026-12-13)

The second/third read-only preflight identified:
- Windows host physical RAM: 15.72 GiB total; 4.95 GiB free at probe time.
- Host GPU: Intel Iris Xe integrated graphics, driver 32.0.101.5763.
- Windows WMI reported adapter RAM: 2,147,479,552 bytes. This is an adapter-reported value, **not proof of 2 GiB dedicated VRAM** on an integrated GPU.
- CPU: Intel Core i5-1335U, 12 logical threads.
- WSL2 memory view: 7.6 GiB total / 6.4 GiB available.
- WSLg and D3D12 bridge libraries present; Linux DRM node still reports `faux_driver`.

This is enough to establish the host class and to plan conservative local previews. It does not justify a high-end scene budget or a paid GPU. The World Forge-native path should be evaluated first against this hardware.

---

# Blender-to-Web graphics upgrade: evidence and integration plan

**Parent mission:** [Graphics Department #1450](https://github.com/jgaethle10/forge-operator/issues/1450)  
**Related work:** [geometry-aware cutaway #2655](https://github.com/jgaethle10/forge-operator/pull/2655), [EarthWorks review and cinematic fleet #2656](https://github.com/jgaethle10/forge-operator/pull/2656).  
**State:** research-backed proposal plus read-only readiness probe. No renderer/runtime change, install, spend, publication, or production import is claimed.

## 1. What was found

### SHUTO / EDENFALL

[SHUTO / EDENFALL](https://shuto-edenfall.tokengremlin.chatgpt.site/) is a playable open-world browser racer by [@TokenGremlin](https://x.com/TokenGremlin/status/2132062028676112460). BrowserGaming reports it as verified playable on a computer on 2026-12-13 and describes a two-car city racer with four races, a city tour, weather/time choices, and a photo studio. Its technical summary identifies Three.js r160/WebGL 2 for the city plus a WebGPU finishing stage.

The creator reports: two prompts; 1 hour 2 minutes; 3.6% of a $200 plan quota; ten Blender projects; more than 112,000 triangles per playable car; 120 Hz vehicle physics; synthesized engine/weather/train audio; no external assets; and a single 9.99 MB HTML file. These are **creator-reported claims**, not independently reproduced measurements. Treat the demo as evidence of a compelling direction, not a performance or delivery guarantee.

### Reusable open workflow

[cth9191/blender-to-web](https://github.com/cth9191/blender-to-web) is MIT-licensed and describes two reusable skills:

- **blender-by-parts:** deterministic Blender Python build from a numeric parts file; one builder per section; independent arithmetic/build inspectors; blind visual comparisons; source project and render preserved.
- **blender-to-web:** section-by-section geometry budgets; remove only geometry that cannot be seen; bake supported materials; preserve named parts; compress the web asset; compare the Blender original and browser export from the same camera and lighting.

The repository reports a 1.66-million-triangle browser model at 61 fps on one Windows/NVIDIA RTX 5090 setup, with a 328,000-triangle fallback. It explicitly says only NVIDIA was tested, laptops with integrated graphics should use a light model, and phones should receive film/stills rather than the 3D payload. Those figures are not transferable to Node002 without a local measurement.

## 2. What Evercraft already has

This should extend the existing graphics program, not create a separate renderer or product:

- **#1450** is the canonical graphics quality mission. It already requires real asset provenance, actual rendered-pixel review, camera/lighting quality, mobile legibility, and a founder release gate.
- **#2656** already has an isolated EarthWorks Three.js review path using `GLTFLoader`, `KTX2Loader`, and `MeshoptDecoder`. Its meshopt precheck deliberately reports `geometryDecoded=false`, `textureDecoded=false`, `rigKinematicsVerified=false`, `rightsApproved=false`, and `productionImportAuthorized=false`. A container precheck is not a decoded/rendered asset receipt.
- **#2655** already carries geometry-aware cutaway/exploded-assembly work. A Blender model with stable named parts could eventually supply higher-quality geometry for that workflow.
- The separate public Worlds `owned-glb.mjs` admission path is intentionally narrower: one static, untextured triangle mesh, bounded to 8 MiB, with SHA-256 and rights checks. It is not a general Blender/glTF importer. Do not silently broaden or bypass that contract.

## 2A. Node002 first preflight receipt (2026-12-13)

### Updated adapter receipt (second run, 2026-12-13)

The founder's second run established the Windows host adapter and driver:

- **GPU:** Intel Iris Xe Graphics (integrated graphics; not an Intel Arc discrete GPU).
- **Windows graphics driver:** 32.0.101.5763.
- **WSLg:** DISPLAY `:0`, WAYLAND `wayland-0`, WSLg runtime and graphics library directory present; `libd3d12.so` and `libdxcore.so` present.
- **DRM:** `renderD128` is exposed, but sysfs reports a `faux_driver` and no vendor/device IDs. Do not treat the node as direct proof of a native Linux GPU or a benchmark.
- **CPU:** Intel Core i5-1335U, 12 logical CPUs.
- **Memory:** WSL reports 7.6 GiB total / 6.4 GiB available at run time. Total physical Windows RAM has not yet been read.

This confirms that WSLg has the D3D12 graphics bridge and Windows sees Intel Iris Xe. It does **not** yet confirm the OpenGL version WSLg exposes, Vulkan availability, Blender compatibility, or actual accelerated render performance.

Intel's official specification for the exact **Core i5-1335U** reports 10 CPU cores / 12 threads and Iris Xe-eligible integrated graphics with OpenGL 4.6 support. This is the Windows-host GPU specification, not proof that WSLg's translated Linux OpenGL context exposes the same version. The processor is a 15 W base-power U-series part, so long CPU renders should be treated as thermally/power constrained until measured. [Intel i5-1335U specifications](https://www.intel.com/content/www/us/en/products/sku/232153/intel-core-i51335u-processor-12m-cache-up-to-4-60-ghz/specifications.html).

**Updated direction:** Prefer the native Windows Blender build for the first smoke test, because the Windows driver is identified and Intel specifies OpenGL 4.6. Keep WSL as the procedural scripting / build / export orchestration environment unless a measured WSL GL test proves it equally capable. Do not install Blender in WSL based only on the presence of `libd3d12.so` or `renderD128`.

Microsoft's WSLg GPU-selection note demonstrates that Mesa's D3D12 backend can expose an Intel Iris Xe adapter while reporting OpenGL 3.3 in its example. That is a historical example, not a measurement of this current NextGen installation. Blender's current requirements specify OpenGL 4.3 and 8 GB minimum RAM; the exact WSL OpenGL capability must therefore be measured before attempting a Blender Linux GUI install. See [Microsoft's WSLg GPU-selection notes](https://github.com/microsoft/wslg/wiki/GPU-selection-in-WSLg) and [Blender's requirements](https://www.blender.org/download/requirements/).

The official Cycles GPU backend documentation lists Intel Arc A/B-series for oneAPI. Iris Xe is not listed, so do not plan on Cycles oneAPI GPU rendering on this adapter. Use Eevee for the first real-time/preview test and CPU Cycles only for a small measured still if required. Keep the first asset deliberately light: low-to-mid polygon count, baked 1K/2K textures, limited modifiers, and a small number of visible materials. Avoid high-sample path tracing, dense foliage, large simulations and multi-million-triangle scenes on this memory/thermal budget. See [Cycles GPU rendering support](https://docs.blender.org/manual/en/latest/render/cycles/gpu_rendering.html).


The founder ran the first read-only probe on the actual NextGen host:

| Signal | Observed result |
|---|---|
| Environment | Ubuntu 26.04.1 under WSL2, kernel 6.18.58.1 |
| Memory | 7.6 GiB total; 6.3 GiB available at probe time |
| Home filesystem | About 1.0 TiB total; about 903 GiB available |
| Blender | Not installed / not on PATH |
| Active Python | 3.14.4 in the EPSCI virtual environment |
| Pillow | Not available in that active virtual environment |
| Node | 22.22.1 |
| FFmpeg | Available |
| Linux browser executable | Not found in the WSL PATH |
| OpenGL/Vulkan/PCI/NVIDIA inspection tools | Not installed / unavailable |
| DRM | `/dev/dri/renderD128` exists |
| GPU identity / acceleration | **Not established by this first probe** |

Interpretation:
- The host has ample free disk and reported memory headroom for a controlled first test, but this does not establish a safe scene budget or render speed.
- `renderD128` confirms a DRM render node is exposed; by itself it does not identify the adapter or prove hardware acceleration.
- Missing `lspci`, `glxinfo`, `vulkaninfo`, and `nvidia-smi` mean GPU inspection was unavailable, not that the machine has no GPU.
- Pillow absence applies only to the active EPSCI virtual environment. It says nothing about the system Python or Blender's bundled Python.
- The first probe did not identify the Windows host GPU or WSLg driver bridge. The preflight script has therefore been extended to inspect WSL graphics libraries, DRM sysfs metadata, and (when interop is available) the Windows display adapter using a read-only PowerShell query.

No software was installed and no service, project, or production state was changed.

## 3. Proposed Evercraft pipeline

Keep the current World Engine/Fallen/Clip chain and use Blender as an **offline asset-authoring and rendering stage**, not a new production runtime:

1. **Readiness first.** Run `scripts/graphics/blender-node002-preflight.sh` on NextGen/Node002. It checks Blender, Python/Pillow, Node, browser, memory/disk, and visible graphics APIs. It performs no network requests, installs, writes, service changes, or production mutations.
2. **One asset, one purpose.** Start with an original heavy-equipment hero asset for the existing EarthWorks work. Define the object's intended use (cinematic shot, browser hero, or exploded educational view) before modeling.
3. **Numeric source of truth.** Keep a deterministic Blender Python build script, a versioned parts file, named section/node IDs, envelopes, and a build log. Do not let a reference image overrule measured geometry. Use the reference for finish and lighting only; do not copy its design.
4. **Independent checks.** Before modeling, check part dimensions, interfaces, and clashes. After modeling, check bounds, overlaps, floating parts, node names, and triangle/material counts. Fresh reviewers compare rendered frames blind against a predeclared bar.
5. **Two deliberate outputs.** Preserve the editable `.blend` and a high-quality offline film/still. Export a bounded GLB for the existing review viewer. Bake only the material channels the target renderer can reproduce; record any lost shader features explicitly.
6. **Tier by actual hardware.** Produce a high-detail desktop asset and a light integrated-graphics asset only after measuring Node002. Phones receive a poster/film fallback and do not download the 3D model.
7. **Prove the handoff.** Hash source and export; record licence/creator/attribution, file bytes, node names, triangle counts, texture sizes, decoder versions, device/GPU, frame time, and actual browser screenshots. Compare Blender and browser output using the same camera and lighting.
8. **Promote only after review.** Keep the asset in the private review lane until real browser decode, visual quality, performance, rights, and founder approval pass. Export is not publication; a passing parser is not visual acceptance.

## 4. First acceptance gate

For the first original EarthWorks equipment asset:

- Node002 preflight confirms Blender 5.x (or a reviewed compatible version), Python 3.10+, Pillow, Node 20+, available storage, and the actual graphics adapter.
- Blender source is deterministic and reproducible from its parts file.
- The GLB has no external resource URLs; every mesh/node is named; geometry and textures are actually decoded in the browser.
- High-detail and light tiers are compared on the actual target machine. No RTX 5090 numbers are assumed.
- The same three camera views are rendered in Blender and in the browser. A human reviewer records the strongest/weakest frame and rejects visible loss, clipping, black-on-black materials, or toy-like proportions.
- The review receipt distinguishes modeled/simulated content from real footage or verified physical measurements.
- No paid GPU, image credits, model subscription, asset purchase, new server, runtime replacement, production deployment, customer delivery, or public posting without separate founder authorization.

## 5. Immediate next action

Run the **updated** read-only preflight on **NextGen/Node002** from the existing checkout:

```bash
git fetch origin feat/graphics-blender-to-web-preflight-20261213
git show FETCH_HEAD:scripts/graphics/blender-node002-preflight.sh | bash
```

Use the WSLg bridge, DRM sysfs and Windows host-adapter results to establish whether the exposed render node maps to hardware-accelerated graphics. The Windows adapter is now identified as Intel Iris Xe, but WSL OpenGL version and physical host RAM remain unverified. The updated probe also queries Windows physical/free RAM and additional adapter metadata. If the WSL OpenGL version is below Blender's requirement, prefer native Windows Blender rather than installing Blender in WSL. Then run a tiny measured viewport/render test and record actual device, render time, memory use and output quality.

Until those receipts exist, do not install Blender, download models, rent a GPU, or claim a target frame rate. Prefer the existing Windows host for Blender authoring if WSL graphics support proves incomplete; keep the existing NextGen/Three.js review path unchanged until an actual browser decode/render passes.

## Sources

- SHUTO / EDENFALL playable page: https://shuto-edenfall.tokengremlin.chatgpt.site/
- Independent game description and reported stack: https://browsergaming.com/games/shuto-edenfall/
- Creator's public post: https://x.com/TokenGremlin/status/2132062028676112460
- MIT workflow and documented limits: https://github.com/cth9191/blender-to-web
- Blender glTF 2.0 export documentation: https://docs.blender.org/manual/en/latest/addons/scene_gltf2.html
- Three.js GLTFLoader decoder support: https://threejs.org/docs/pages/GLTFLoader.html
- Three.js KTX2 texture transcoding: https://threejs.org/docs/pages/KTX2Loader.html
