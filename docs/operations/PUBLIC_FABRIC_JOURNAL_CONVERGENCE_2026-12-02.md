# Evercraft Public Fabric + Journal: source-to-live convergence (2026-12-02)

**Owner directive:** fix the actual blockers, not CI appearance.  
**State:** SOURCE REVIEW ONLY. No live release, restart, payment, account, or editorial approval created by this document.  
**Production owner:** Penguin/Crostini Fabric edge and existing verified Systemia/NextGen organism; no Base44, TinyFish, or DigitalOcean substitutions.

## Independent observations

The Dec. 2 GitHub `Owned Fabric developer external acceptance` probe confirmed the public `https://fabric.systemiacommandcenters.com/health` returned HTTP 200. It reported:

- Served release ref: `8af59cf10daa941baafe8ea22e5a011b2cd568b2`.
- Probe expected source ref: `0be6a85349c6b300e0c5640b036a9fb34479196e` (the source at the time of that run).
- `deployment_receipt_bound=false`, `source_matches_expected=false`.
- Public developer HTML/JSON responded HTTP 200; six specialist cards and 125 published capability entries were observed in discovery-only mode.
- MCP protocol test identified three read-only discovery tools, with checkout held. **The public Fabric was not entirely down**. The primary shared gating failure is *release/lineage drift and missing verified deployment receipt*, not simply lack of an HTTP listener.

The Dec. 2 Journal external canary separately confirmed `transport_verified=true`, `archive_verified=true`, `source_archive_count=4`, and `source_live_edition=false`. It legitimately failed `journal_live_edition_missing`; the archive cannot be re-labeled a current issue. This requires a *new editorially approved current story*, not a changed CI assertion or artificial freshness timestamp.

Additional latest-main workflows failed on specific real public gates: CHUM owned-origin/measurement hold, owned checkout deployment receipt missing and five incomplete buyer contracts, FAIE history health, HUDSON stale source timestamp, EarthWorks live controller parity, public Lineage/MCP, and cross-revision Fabric parity. **Do not batch-rerun all 12** until their underlying external dependencies change. The current medical PR’s green 55/55 source tests do not establish public release parity.

## Diagnosis before any public release

The authorized source checkout is `jgaethle10/forge-operator`; the owned Fabric updater is `scripts/update-fabric-owned-edge.sh`. It is **root-owned and mutating**, including guarded Git fast-forward, service and environment reconciliation, and rollback. Do not run it as a blind fix.

The existing **read-only** owner-host doctor already exists:
`scripts/diagnose-fabric-owned-edge-release.sh --repo-root <actual Fabric checkout>`.
It reports local HEAD versus tracked main, dirty path/journal guards, updater service and timer status, a sanitized updater receipt, recent HOLD/ERROR lines and locally served FindMyPart and Aiden’s Lab statuses. It does not fetch, clean, reset or restart. If the current source checkout lacks the doctor, never copy a new updater in-place without an evidence-preserving handoff.

Use it *on the actual Fabric edge host*, not just on an unrelated NextGen checkout:

```bash
(
 set -Eeuo pipefail
 FABRIC_UNIT=evercraft-fabric.service
 ROOT="$(systemctl show -p WorkingDirectory --value "$FABRIC_UNIT" 2>/dev/null || true)"
 if [[ -z "$ROOT" || ! -d "$ROOT/.git" ]]; then
   echo "HOLD: FABRIC_OWNER_HOST_OR_CHECKOUT_NOT_IDENTIFIED"
   exit 2
 fi
 [[ -f "$ROOT/scripts/diagnose-fabric-owned-edge-release.sh" ]] || {
   echo "HOLD: EXISTING_READ_ONLY_FABRIC_DOCTOR_MISSING"; exit 3;
 }
 bash "$ROOT/scripts/diagnose-fabric-owned-edge-release.sh" --repo-root "$ROOT"
 echo "NO_MUTATION=true"
)
```

No root terminal environment variables or tokens should be printed. On receipt of the sanitized diagnosis, classify one of:
1. **Dirty Journal source:** preserve unpublished work; snapshot and reconcile it. Never `git reset --hard` or delete.
2. **Update service/timer stopped:** inspect its existing unit/holds, disk space and owner authorization. Do not enable unreviewed ingress routes.
3. **Fast-forward impossible:** compare current Git ancestry and reconcile source in isolated checkout, not in the live one.
4. **Existing updater receipt rolled back:** find exact failed proof/health check and create a source fix, preserving prior rollback state.
5. **Local source current but external ref stale:** inspect systemd WorkingDirectory, actual Executable, runtime-release-ref, Caddy/TLS router and ChromeOS host port forwards separately. Public DNS and HTTP 200 alone do not prove the release.
6. **Signed deployment receipt unbound:** review the existing Yard/NodeSeed attestation and file custody. Never synthesize a receipt to turn health green.

Before any approved cutover: immutable old commit, exact files/database snapshot, backup-restore integrity proof, env/token custody and immutable rollback receipt, test of private intake state, no overlapping timers, and independent external `/health`, `/mcp`, Journal article, FindMyPart intake and buyer no-charge acceptance.

## Journal editorial recovery

The original evidence-backed draft at
`systemia/newsroom/editorial-queue/2026-12-02-antarctic-ozone-hole-weather-vs-recovery.md` is a **candidate only**. Sources include NASA, NOAA and the WMO/NOAA scientific assessment. The publication hold is deliberate: rights-cleared hero, Fallen production brief, independent source/claim review and 10/10 editorial acceptance are still required.

Once independently accepted, move it into the existing `evercraft.journal.story.v1` schema, build `public/journal` in isolation using `journal-publisher.mjs`, run `journal-build-verifier.mjs` and reader visual QA, and deploy via the approved owner Fabric updater. Only a verified live HTTPS permalink, exact commit and receipt-bound canary may promote `newsroom_active=true`. Do not rewrite an expired archive or fabricate `live_edition=true`.

## Human-readable release priority

- **P0:** public Fabric release SHA/receipt parity, so customer-facing capabilities are served from a known reviewed version.
- **P1:** truly approved current Journal story with original visual and external edition verification, not fake freshness.
- **P2:** individually resolve the remaining independent remote evidence/freshness/checkout holds.
- **Never:** weaken Sentinel, claim paid checkout, rerun away missing assets, reset dirty owner data, publish unapproved news, or restart an unrelated NextGen organism.
