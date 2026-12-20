#!/usr/bin/env bash
# Isolated One Body recovery integration. NEVER mutate live sources or services.
set -Eeuo pipefail
umask 077
usage(){ echo "Usage: bash $0 --base /ABS/one-body/repo --base-pin 40_HEX_SHA [--output-root /ABS/engineering]" >&2; exit 2; }
BASE=""
BASE_PIN=""
OUTPUT_ROOT="$HOME/.local/share/evercraft/storage/engineering"
while (($#)); do
  case "$1" in
    --base) (($#>=2)) || usage; BASE="$2"; shift 2 ;;
    --base-pin) (($#>=2)) || usage; BASE_PIN="$2"; shift 2 ;;
    --output-root) (($#>=2)) || usage; OUTPUT_ROOT="$2"; shift 2 ;;
    *) usage ;;
  esac
done
test -n "$BASE" && [[ "$BASE_PIN" =~ ^[0-9a-f]{40}$ ]] || usage
command -v git >/dev/null
command -v node >/dev/null
command -v python3 >/dev/null
MUSIC="$(cd "$(dirname "$0")/../.." && pwd -P)"
BASE="$(cd "$BASE" && pwd -P)"
test "$BASE" != "$MUSIC" || { echo "ERROR: base and source are the same" >&2; exit 1; }
test "$BASE" != "$(cd "$HOME/.local/share/evercraft/forge-operator" 2>/dev/null && pwd -P)" || { echo "ERROR: live checkout cannot be a staging base" >&2; exit 1; }
test "$(git -C "$BASE" rev-parse HEAD)" = "$BASE_PIN" || {
  echo "ERROR: recovery release HEAD changed" >&2; exit 1;
}
# A linked Git worktree can have a .git FILE. Never require a .git directory.
# Snapshot all TRACKED worktree modifications on top of the pinned local commit,
# but never mutate the recovered original, or import unknown untracked files.
RECOVERY_TRACKED_COUNT="$(git -C "$BASE" diff --name-only HEAD | wc -l | tr -d '[:space:]')"
RECOVERY_UNTRACKED_COUNT="$(git -C "$BASE" ls-files --others --exclude-standard | wc -l | tr -d '[:space:]')"
RECOVERY_DIRTY=FALSE
if (( RECOVERY_TRACKED_COUNT + RECOVERY_UNTRACKED_COUNT > 0 )); then
  RECOVERY_DIRTY=TRUE
fi
echo "RECOVERY_BASE_HEAD=$BASE_PIN"
echo "RECOVERY_TRACKED_CHANGES=$RECOVERY_TRACKED_COUNT"
echo "RECOVERY_UNTRACKED_PATHS=$RECOVERY_UNTRACKED_COUNT"
echo "INTEGRATION_SCOPE=COMMITTED_BASE_PLUS_TRACKED_WORKTREE_CHANGES"
echo "UNTRACKED_FILES_INCLUDED=FALSE"
echo "PRODUCTION_ACTIVATION_ALLOWED=FALSE"
test -z "$(git -C "$MUSIC" status --porcelain)" || {
  echo "ERROR: music checkout is not clean" >&2; exit 1;
}
OUTPUT_ROOT="$(mkdir -p "$OUTPUT_ROOT" && cd "$OUTPUT_ROOT" && pwd -P)"
test "$OUTPUT_ROOT" != "$MUSIC" && test "$OUTPUT_ROOT" != "$BASE" || {
  echo "ERROR: output root conflicts with source" >&2; exit 1;
}
test ! -L "$OUTPUT_ROOT" || { echo "ERROR: output symlink refused" >&2; exit 1; }
RUN="$(mktemp -d "$OUTPUT_ROOT/music-one-body-integration.XXXXXXXX")"
DEST="$RUN/repo"
echo "=== COPY EXACT 35-SERVICE RECOVERY INTO ISOLATED CHECKOUT ==="
git clone -q --local --no-hardlinks "$BASE" "$DEST"
git -C "$DEST" checkout -q --detach "$BASE_PIN"
test "$(git -C "$DEST" rev-parse HEAD)" = "$BASE_PIN"
test -z "$(git -C "$DEST" status --porcelain)" || {
  echo "ERROR: isolated committed baseline checkout is unexpectedly dirty" >&2; exit 1;
}
# Captures staged AND unstaged tracked changes. Private patch never leaves
# the staging area and is removed once applied. No source tree modification.
PATCH="$RUN/recovery-tracked.patch"
git -C "$BASE" diff --binary HEAD -- > "$PATCH"
PATCH_SHA="$(sha256sum "$PATCH" | awk '{print $1}')"
if (( RECOVERY_TRACKED_COUNT > 0 )); then
  git -C "$DEST" apply --binary "$PATCH" || {
    echo "ERROR: unable to apply recovered tracked worktree changes to isolated copy" >&2; exit 1;
  }
fi
rm -f -- "$PATCH"
# Fail if another engineering process changed the source during snapshot.
AFTER_PATCH_SHA="$(git -C "$BASE" diff --binary HEAD -- | sha256sum | awk '{print $1}')"
test "$PATCH_SHA" = "$AFTER_PATCH_SHA" || {
  echo "ERROR: recovery checkout changed while staging; reconcile manually" >&2; exit 1;
}
echo "RECOVERY_TRACKED_CHANGES_REPLAYED=$RECOVERY_TRACKED_COUNT"
echo "UNTRACKED_INPUTS_EXCLUDED=$RECOVERY_UNTRACKED_COUNT"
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
  test -f "$MUSIC/$f" && test ! -L "$MUSIC/$f" || {
    echo "ERROR: missing or symlinked music file: $f" >&2; exit 1;
  }
  if test -e "$DEST/$f" || test -L "$DEST/$f"; then
    echo "ERROR: recovered release already owns file: $f" >&2; exit 1
  fi
  mkdir -p "$(dirname "$DEST/$f")"
  cp -p "$MUSIC/$f" "$DEST/$f"
done
python3 - "$MUSIC" "$DEST" <<'PY'
import json,sys,pathlib
music,dest=map(pathlib.Path,sys.argv[1:])
source=json.loads((music/"systemia/core/resident-services.json").read_text())
target=dest/"systemia/core/resident-services.json"
obj=json.loads(target.read_text())
key="kaidance-music-nextgen-review"
source_rows=[r for r in source["services"] if r.get("service_key")==key]
assert len(source_rows)==1,"music service missing or duplicated"
row=source_rows[0]
assert row["mode"]=="cycle" and row["cadence_seconds"]==300
assert row["optional_when_unconfigured"] is True
assert len(obj["services"])==35,"expected exactly 35 recovered services"
assert not any(x.get("service_key")==key for x in obj["services"])
obj["services"].append(row)
target.write_text(json.dumps(obj,indent=2)+"\n")
assert len(json.loads(target.read_text())["services"])==36
print("ONE_BODY_BASE_SERVICES=35")
print("OPTIONAL_MUSIC_CHILD_ADDED=1")
print("INTEGRATED_SERVICES=36")
PY
(
 cd "$DEST"
 echo "=== MUSIC SAFETY TESTS ==="
 node --test tests/nextgen-music-heartbeat.test.mjs
 echo "=== COMPANY HEARTBEAT CONTINUITY ==="
 node --test tests/kaidance-company-heartbeat.test.mjs
)
git -C "$DEST" diff --check
echo "=== REVIEW-ONLY INTEGRATION DIFF ==="
git -C "$DEST" status --short
echo "INTEGRATED_CHECKOUT=$DEST"
echo "SOURCE_BASE_PIN=$BASE_PIN"
echo "MUSIC_SOURCE_SHA=$(git -C "$MUSIC" rev-parse HEAD)"
echo "LIVE_CHECKOUT_MODIFIED=FALSE"
echo "RECOVERED_BASE_MODIFIED=FALSE"
echo "MUSIC_SOURCE_MODIFIED=FALSE"
echo "LIVE_SERVICE_RESTARTS=0"
echo "NEW_SCHEDULERS=0"
echo "PRODUCTION_DEPLOYED=FALSE"
echo "RECOVERY_WORKTREE_WAS_DIRTY=$RECOVERY_DIRTY"
if (( RECOVERY_TRACKED_COUNT > 0 )); then
  echo "TRACKED_UNCOMMITTED_CHANGES_INCLUDED=TRUE"
else
  echo "TRACKED_UNCOMMITTED_CHANGES_INCLUDED=FALSE"
fi
echo "RELEASE_RECONCILIATION_REQUIRED=TRUE"
echo "INTEGRATION_IS_REVIEW_ONLY=TRUE"
echo "HEARTBEAT_TRANSPORT_VERIFIED=FALSE"
