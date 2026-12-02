#!/usr/bin/env bash
# Founder-invoked, source-only NextGen preflight for Becoming Worlds.
# NEVER edits the live organism, Systemia supervisor, timers or production edge.
set -Eeuo pipefail
umask 077

PIN="81f67a1e50d0cf7246b02d1207dc665b9adab865"
REMOTE="https://github.com/jgaethle10/forge-operator.git"
ROOT="${HOME}/.local/share/evercraft/storage/engineering"
DEST="${ROOT}/becoming-worlds-pinned-${PIN:0:12}"

if [[ "$(hostname | tr '[:upper:]' '[:lower:]')" != nextgen* ]]; then
  echo "HOLD: run only in the owner's existing NextGen Linux environment"
  exit 2
fi
if [[ "$(id -u)" -eq 0 ]]; then echo "HOLD: refuse root execution"; exit 2; fi
if [[ "$(node -p 'Number(process.versions.node.split(".")[0])')" -lt 22 ]]; then
  echo "HOLD: Node 22+ required"; exit 2
fi
test -d "${HOME}/.local/share/evercraft/forge-operator" || {
  echo "HOLD: canonical existing organism checkout was not found"
  exit 2
}
mkdir -p "$ROOT"
if [[ -L "$ROOT" || -L "$DEST" ]]; then
  echo "HOLD: unexpected symlink in stage path"
  exit 2
fi

if [[ ! -d "$DEST" ]]; then
  STAGE="$(mktemp -d "$ROOT/becoming-worlds-stage.XXXXXXXX")"
  trap 'test -z "${STAGE:-}" || rm -rf -- "$STAGE"' EXIT
  git -C "$STAGE" init -q
  git -C "$STAGE" fetch -q --no-tags --depth=1 --filter=blob:none "$REMOTE" "refs/pull/1902/head"
  test "$(git -C "$STAGE" rev-parse FETCH_HEAD)" = "$PIN" || {
    echo "HOLD: PR #1902 moved; a fresh owner-reviewed source pin is required"
    exit 2
  }
  git -C "$STAGE" checkout -q --detach FETCH_HEAD
  test "$(git -C "$STAGE" rev-parse HEAD)" = "$PIN"
  if [[ -e "$DEST" ]]; then echo "HOLD: concurrent stage collision"; exit 2; fi
  mv -- "$STAGE" "$DEST"
  STAGE=""
fi

test "$(git -C "$DEST" rev-parse HEAD)" = "$PIN" || {
  echo "HOLD: pinned source identity mismatch";exit 2
}
test -z "$(git -C "$DEST" status --porcelain --untracked-files=normal)" || {
  echo "HOLD: source stage modified";exit 2
}
for file in \
  public/art-of-becoming/engine.mjs \
  public/art-of-becoming/world-engine.mjs \
  public/art-of-becoming/walk-engine.mjs \
  public/art-of-becoming/facility-interiors.mjs \
  public/art-of-becoming/campus-walk.mjs \
  public/art-of-becoming/worlds.html \
  public/art-of-becoming/campus-walk.html
do test -f "$DEST/$file" || { echo "HOLD: source file unavailable $file"; exit 2; }; done

(
  cd "$DEST"
  node --check public/art-of-becoming/engine.mjs
  node --check public/art-of-becoming/world-engine.mjs
  node --check public/art-of-becoming/walk-engine.mjs
  node --check public/art-of-becoming/facility-interiors.mjs
  node --check public/art-of-becoming/campus-walk.mjs
  node --test \
    tests/art-of-becoming.test.mjs \
    tests/art-of-becoming-worlds.test.mjs \
    tests/art-of-becoming-walk.test.mjs \
    tests/art-of-becoming-interiors.test.mjs
)
test "$(git -C "$DEST" rev-parse HEAD)" = "$PIN"
test -z "$(git -C "$DEST" status --porcelain --untracked-files=normal)"

echo
echo "NEXTGEN_BECOMING_STAGING=PASS"
echo "SOURCE_COMMIT=$PIN"
echo "SOURCE_STAGE=$DEST"
echo "SOURCE_QA=PASS"
echo "SYSTEMIA_ADMISSION=NOT_ACTIVATED"
echo "LIVE_ORGANISM_MODIFIED=FALSE"
echo "NEW_SCHEDULERS=0"
echo "AUTONOMOUS_CODE_WRITES=FALSE"
