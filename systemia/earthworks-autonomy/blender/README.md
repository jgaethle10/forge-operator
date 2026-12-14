# EarthWorks procedural cinematic bridge

This is a private research renderer, not a replacement for World Engine or EarthWorks Autonomy.

## Architecture

- **EarthWorks Fleet Controller** supplies the deterministic load / haul / dump / return sequence and material ledger.
- **World Engine** receives the resulting machine transforms and state as tick-bound inputs, produces deterministic snapshots, replay receipts and provider-neutral visual frames.
- **Procedural worksite recipe** supplies a seeded terrain heightfield, cut/fill shapes, route ribbons, work zones, site structures and sparse perimeter vegetation.
- **Blender 5.3** is a replaceable offline cinematic renderer. Its adapter consumes the World Engine timeline and resolves model-level geometry references to the exact locally reviewed GLB assets.
- **FFmpeg** is bundled with the Blender release for the optional short MP4 preview.

The canonical world uses right-handed Y-up coordinates. The Blender adapter converts to Z-up with (x, y, z) -> (x, -z, y). The renderer does not become simulation or equipment-control authority. Eevee selection is resolved against the installed Blender build's actual render-engine enum, supporting both BLENDER_EEVEE and BLENDER_EEVEE_NEXT where present.

## Why Blender 5.3

The current machinery GLBs use EXT_meshopt_compression and KHR_texture_basisu. Blender's 5.3 glTF importer documents support for both extensions, allowing direct import of the compressed assets rather than a lossy intermediate conversion. See the [Blender 5.3 glTF importer documentation](https://docs.blender.org/manual/en/5.3/addons/scene_gltf2.html).

## Install

The installer downloads the official Linux x64 Blender 5.3.0 archive, verifies the official SHA-256 entry and published byte size, checks archive paths, and installs into:

`~/.local/share/evercraft/runtimes/blender-5.3.0/`

It does not use sudo, apt, system Python, or modify the active service.

```bash
bash systemia/earthworks-autonomy/blender/install-blender.sh
```

## Build a private review

The launcher fetches an exact repository pin into a temporary checkout, verifies the two locally staged machinery hashes and truck intake receipt, and captures six optional Poly Haven CC0 PBR maps into a separate private terrain-materials directory. It never writes texture files into the existing machinery preview. If the public texture intake is unavailable, it continues with the deterministic procedural materials. It then creates a World Engine manifest and renders a private .blend and hero still.

```bash
bash systemia/earthworks-autonomy/blender/build-worksite.sh
```

Add `--clip` to render a five-second, 960x540 MP4 preview. Blender 5.3 requires the output media type to be switched to `VIDEO` before the `FFMPEG` format becomes available; the adapter performs this transition and records clip errors separately from still-render errors:

```bash
bash systemia/earthworks-autonomy/blender/build-worksite.sh --clip
```

Outputs are written to a new directory under:

`~/.local/share/evercraft/earthworks/worksite-blender-*/` and, when successfully captured, `~/.local/share/evercraft/earthworks/terrain-materials/`.

The launcher never writes to the active release, modifies the existing machinery preview, restarts services, or deploys production.

## What the first shot contains

- A seeded, deterministic quarry heightfield with separate excavation and stockpile shape keys, using the locally receipt-verified Poly Haven diffuse / normal / roughness maps when present.
- Compacted haul-road ribbons and tire-wear cues.
- The locally reviewed excavator and dump truck, placed from canonical World Engine transforms.
- A service compound, maintenance shed, fuel tank, settling pond, safety cones, perimeter fence, quarry benches, rocks and sparse edge vegetation.
- Aerial-to-truck-follow camera transition driven by the World Engine camera runtime.
- A truck route driven by the existing EarthWorks controller.
- A rig inspection receipt listing imported node hierarchy, transforms, bounds and triangle counts.

## Deliberate holds

- The two model sources are publisher-declared CC0 candidates, but independent rights review is not complete. The output is private review only.
- Machine dimensions are fitted for cinematic composition, not survey calibration.
- The excavator hydraulic pivots and truck bed hinge are inspected but not animated until their axes and kinematics are calibrated.
- The material ledger conserves modeled tons. Terrain deformation is an illustrative visual shape, not a measured excavation volume.
- No site survey, real equipment telemetry, OEM actuation, physical control, customer delivery or publication authority is inferred.
- A successful render is not a visual acceptance. Owner review and receipt inspection remain required.

## Next proof gates

1. Confirm Blender imports both exact GLBs and produces the rig inspection receipt.
2. Review the first hero still for asset orientation, scale, road contact, terrain, shadows and camera composition.
3. Calibrate the excavator boom / stick / bucket pivots and dump-bed hinge from the imported node hierarchy and geometry.
4. Add bounded articulated motion and a visually plausible material transfer.
5. Render and compare a short clip against authorized real worksite footage.
6. Only after independent asset-rights review and owner approval consider any external delivery.
