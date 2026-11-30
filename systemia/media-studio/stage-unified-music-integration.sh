#!/usr/bin/env bash
# Isolated One Body recovery integration. NEVER mutate live sources or services.
set -Eeuo pipefail
umask 077
usage(){ echo "Usage: bash $0 --base /ABS/one-body/repo [--output-root /ABS/engineering]" >&2; exit 2; }
BASE=""
OUTPUT_ROOT="$HOME/.local/share/evercraft/storage/engineering"
while (($#)); do
  case "$1" in
    --base) (($#>=2)) || usage; BASE="$2"; shift 2 ;;
    --output-root) (($#>=2)) || usage; OUTPUT_ROOT="$2"; shift 2 ;;
    *) usage ;;
  esac
done
test -n "$BASE" || usage
command -v git >/dev/null
command -v node >/dev/null
command -v python3 >/dev/null
MUSIC="$(cd "$(dirname "$0")/../.." && pwd -P)"
BASE="$(cd "$BASE" && pwd -P)"
BASE_PIN="6aec295c8f6c12a6bd9238d966e53997e63a91bc"
test "$BASE" != "$MUSIC" || { echo "ERROR: base and source are the same" >&2; exit 1; }
test "$(git -C "$BASE" rev-parse HEAD)" = "$BASE_PIN" || {
  echo "ERROR: recovery release HEAD changed" >&2; exit 1;
}
# The recovered checkout may contain important current work. Never mutate it.
# Clone from its pinned committed HEAD, not from its dirty working tree.
# In-progress work remains local-only and MUST be separately reconciled before release.
RECOVERY_DIRTY=FALSE
RECOVERY_CHANGED_FILES="$(git -C "$BASE" status --porcelain --untracked-files=all | wc -l | tr -d '[:space:]')"
if (( RECOVERY_CHANGED_FILES > 0 )); then
  RECOVERY_DIRTY=TRUE
  echo "RECOVERY_DIRTY=TRUE"
  echo "RECOVERY_UNCOMMITTED_PATH_COUNT=$RECOVERY_CHANGED_FILES"
  echo "UNCOMMITTED_CHANGES_INCLUDED=FALSE"
  echo "SOURCE_ONLY_INTEGRATION=TRUE"
  echo "RELEASE_RECONCILIATION_REQUIRED=TRUE"
fi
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
echo "UNCOMMITTED_CHANGES_INCLUDED=FALSE"
echo "RELEASE_RECONCILIATION_REQUIRED=$RECOVERY_DIRTY"
echo "HEARTBEAT_TRANSPORT_VERIFIED=FALSE"
