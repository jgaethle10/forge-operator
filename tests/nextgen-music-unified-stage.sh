#!/usr/bin/env bash
# Synthetic-only regression for isolated NextGen staging from a dirty Git worktree.
# Not evidence of a real One Body release, private receipt, or live deployment.
set -Eeuo pipefail
umask 077
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
TMP="$(mktemp -d)"
cleanup() {
  # A transient Git auto-maintenance process can race with /tmp cleanup on CI.
  # Never mask a staging test failure, but leave final disposable-runner
  # cleanup to the runner if an asynchronous .git writer still owns a file.
  for attempt in 1 2 3; do
    if rm -rf -- "$TMP" 2>/dev/null; then return 0; fi
    sleep 0.2
  done
  echo 'SYNTHETIC_CLEANUP_DEFERRED_TO_EPHEMERAL_RUNNER' >&2
  return 0
}
trap cleanup EXIT
BASE="$TMP/base"
mkdir -p "$BASE"
git archive HEAD | tar -xf - -C "$BASE"
for f in \
 systemia/media-studio/nextgen-music-heartbeat.mjs \
 systemia/media-studio/nextgen-music-heartbeat.workflow.json \
 systemia/media-studio/nextgen-music-v16-source-pins.json \
 systemia/media-studio/nextgen-music-stage.sh \
 systemia/media-studio/NEXTGEN-MUSIC-HEARTBEAT.md \
 systemia/media-studio/stage-unified-music-integration.sh \
 tests/nextgen-music-heartbeat.test.mjs \
 .github/workflows/nextgen-music-heartbeat.yml
do
  rm -f -- "$BASE/$f"
done
python3 - "$BASE" <<'PY'
import json,sys,pathlib
p=pathlib.Path(sys.argv[1])/"systemia/core/resident-services.json"
c=json.loads(p.read_text())
services=[x for x in c["services"] if x.get("service_key")!="kaidance-music-nextgen-review"]
# GitHub pull_request checks out a synthetic merge commit, not necessarily the
# music branch's 32-service tree. Fixture size must not rely on merge-base.
assert any(x.get("service_key")=="kaidance-company-heartbeat" for x in services)
assert len(services)>=1
if len(services)>35:
    services=services[:35]
existing={x.get("service_key") for x in services}
i=0
while len(services)<35:
    fixture=dict(services[i % len(services)])
    fixture["service_key"]=f"synthetic-ci-service-{i}"
    assert fixture["service_key"] not in existing
    existing.add(fixture["service_key"])
    services.append(fixture)
    i+=1
c["services"]=services
assert len(c["services"])==35
p.write_text(json.dumps(c,indent=2)+"\n")
PY
printf 'ORIGINAL\n' > "$BASE/MUSIC_SYNTHETIC_TRACKED_FIXTURE.txt"
git -C "$BASE" init -q
git -C "$BASE" config gc.auto 0
git -C "$BASE" config user.name 'Music Synthetic CI'
git -C "$BASE" config user.email 'synthetic-ci@example.invalid'
git -C "$BASE" add -A
git -C "$BASE" commit -qm 'Synthetic 35-service fixture only'
PIN="$(git -C "$BASE" rev-parse HEAD)"
printf 'ORIGINAL\nTRACKED_CHANGE_PRESERVED\n' > "$BASE/MUSIC_SYNTHETIC_TRACKED_FIXTURE.txt"
printf 'UNTRACKED_SHOULD_BE_EXCLUDED\n' > "$BASE/MUSIC_SYNTHETIC_UNTRACKED_FIXTURE.txt"
bash "$ROOT/systemia/media-studio/stage-unified-music-integration.sh" \
  --base "$BASE" --base-pin "$PIN" --output-root "$TMP" \
  > "$TMP/result.log" 2>&1 || {
    cat "$TMP/result.log"; exit 1;
  }
DEST="$(sed -n 's/^INTEGRATED_CHECKOUT=//p' "$TMP/result.log" | tail -1)"
test -n "$DEST" && test -d "$DEST"
test "$(cat "$DEST/MUSIC_SYNTHETIC_TRACKED_FIXTURE.txt")" = "$(cat "$BASE/MUSIC_SYNTHETIC_TRACKED_FIXTURE.txt")"
test ! -e "$DEST/MUSIC_SYNTHETIC_UNTRACKED_FIXTURE.txt"
test "$(cat "$BASE/MUSIC_SYNTHETIC_UNTRACKED_FIXTURE.txt")" = 'UNTRACKED_SHOULD_BE_EXCLUDED'
git -C "$BASE" diff --quiet HEAD -- MUSIC_SYNTHETIC_TRACKED_FIXTURE.txt && {
  echo 'ERROR: staging unexpectedly changed dirty source tree' >&2; exit 1;
}
grep -qx 'ONE_BODY_BASE_SERVICES=35' "$TMP/result.log"
grep -qx 'INTEGRATED_SERVICES=36' "$TMP/result.log"
grep -qx 'RECOVERY_TRACKED_CHANGES_REPLAYED=1' "$TMP/result.log"
grep -qx 'UNTRACKED_INPUTS_EXCLUDED=1' "$TMP/result.log"
grep -qx 'LIVE_SERVICE_RESTARTS=0' "$TMP/result.log"
grep -qx 'PRODUCTION_DEPLOYED=FALSE' "$TMP/result.log"
echo 'SYNTHETIC_DIRTY_WORKTREE_35_TO_36_INTEGRATION_PASS=TRUE'
echo 'REAL_NEXTGEN_RELEASE_AND_HEARTBEAT_STILL_NOT_VERIFIED=TRUE'
