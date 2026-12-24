# Fallen commercial series runner (private operator candidate)

A finite invocation of the existing approved-commercial assembly. It is not a scheduler, admission system, media generator, creative approval, or publishing worker. Route commissions through existing Systemia/Kaidance and use the owned studio only after authorization. Reconcile with #1619, #2753 and #3001; do not independently merge overlapping workflow edits.

## Private manifest

Save outside the repository. Supply a distinct approved assembly JSON for each aspect ratio, using absolute paths to real approved source assets and audio as specified by APPROVED-COMMERCIAL-RENDER.md. Every campaign/variant must have already acquired truthful source assets, approved performances, music, sound effects and captions. Do not use mock data as commercial footage.

```json
{
  "schema": "evercraft.fallen.commercial-series.v1",
  "id": "evercraft-series-attempt-01",
  "jobs": [
    {
      "id": "builder-recruitment",
      "briefId": "builder-recruitment",
      "variants": [
        {"format":"9:16","assemblyPath":"builder-vertical.json"},
        {"format":"16:9","assemblyPath":"builder-wide.json"}
      ]
    }
  ]
}
```

With Node 22, existing tsx dependencies, FFmpeg/FFprobe and a private local output root:

```bash
node systemia/media-studio/commercial-series.mjs /private/series.json /private/studio-output plan
node systemia/media-studio/commercial-series.mjs /private/series-new-attempt.json /private/studio-output render
```

The render invocation requires a new attempt ID (immutable prior run directories). It preflights all variants again before starting render, then runs existing assembly independently for each format. Any failed plan blocks the whole render batch. A failed render preserves successful siblings. The aggregate receipt records each plan hash, actual final-media hash when accepted, and final render receipt hash. All results remain internal technical candidates. Distinct visual framing, final decoded review, exact-master Signature review, owner approval and distribution authorization still apply independently per variant. Do not send the private assembly or outputs to GitHub.

The adapter control tests use injected synthetic fixtures for orchestration and fail-closed behavior. A separate integration test in commercial-assembly.test.mjs uses the actual canonical CLI and FFmpeg to encode two distinct three-second synthetic commissions in 16:9 and 9:16, independently decode each output, and check aspect ratio, duration, codec, file digest, encoded audio QC and Clip custody. Run it via the existing Fallen approved commercial render workflow. Neither test demonstrates completed real-world creative production. The next acceptance test is two genuinely different Evercraft commissions, each with approved actual media, at least two aspect ratios per commission, rendered through the canonical path and independently watched/listened to. Preserve actual time, compute and creative rejection reasons. No auto-retry, unattended dispatch, unverified asset generation, external provider spend or publication. Interrupted attempts remain private partial directories; do not mistake them for completion. Use a new attempt and preserve evidence.
