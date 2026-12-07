#!/usr/bin/env bash
# Stage a bounded public-code fixture for Graphtia Explorer on NextGen Windows.
# Does NOT run source code, launch Graphtia, grant MCP access, or touch production.
set -Eeuo pipefail
umask 077

PIN="19e22bf941df9ed4dec9527409bb391f2e975d76"
REMOTE="https://github.com/jgaethle10/forge-operator.git"

command -v git >/dev/null
command -v powershell.exe >/dev/null
command -v wslpath >/dev/null
command -v sha256sum >/dev/null

printf '=== EVERCRAFT GRAPHTIA PUBLIC FIXTURE ===\n'
WINDOWS_LOCAL="$(powershell.exe -NoProfile -NonInteractive -Command '[Environment]::GetFolderPath("LocalApplicationData")' | tr -d '\r' | tail -n 1)"
test -n "$WINDOWS_LOCAL"
LOCAL="$(wslpath -u "$WINDOWS_LOCAL")"

case "$LOCAL" in
  /mnt/[a-z]/*/AppData/Local) ;;
  *) echo "HOLD: unexpected Windows local-app-data path: $LOCAL" >&2; exit 1 ;;
esac

BASE="$LOCAL/Evercraft/Engineering/GraphtiaPilot"
mkdir -p -- "$BASE"
OUT="$(mktemp -d "$BASE/evercraft-public-heartbeat.XXXXXXXX")"
RUN="$(mktemp -d)"
trap 'rm -rf -- "$RUN"' EXIT

git -C "$RUN" init -q
git -C "$RUN" fetch --depth=1 "$REMOTE" "$PIN"
test "$(git -C "$RUN" rev-parse FETCH_HEAD)" = "$PIN"

# Explicit source-only allowlist: public files, no worktrees or secrets/runtime.
FILES=(
  systemia/organism/kaidance-company-heartbeat.mjs
  systemia/organism/kaidance-company-heartbeat-runner.mjs
  systemia/organism/kaidance-next-action.mjs
  tests/kaidance-company-heartbeat.test.mjs
  tests/kaidance-next-action.test.mjs
)
for REL in "${FILES[@]}"; do
  mkdir -p -- "$OUT/$(dirname "$REL")"
  git -C "$RUN" show "FETCH_HEAD:$REL" > "$OUT/$REL"
  test -s "$OUT/$REL"
done

cat > "$OUT/GRAPHTIA-PILOT-NOTES.txt" <<NOTES
Evercraft Graphtia isolated pilot (public source snapshot)
Source: $REMOTE
Pinned revision: $PIN
Five explicitly allowlisted public files only.
This is a partial code snapshot: imports to omitted files will be unresolved.
Never use this folder as a production checkout.
No live state, credentials, customer data, or local Systemia state copied.
Open this folder from the installed Graphtia Explorer Windows desktop app.
Do not configure MCP or agent access until separate authorization/review.
NOTES
(
  cd "$OUT"
  sha256sum "${FILES[@]}" > SHA256SUMS.txt
)
printf 'FIXTURE_FILES=%s\n' "${#FILES[@]}"
printf 'PUBLIC_SOURCE_PIN=%s\n' "$PIN"
printf 'WINDOWS_WORKSPACE=%s\n' "$(wslpath -w "$OUT")"
printf 'LINUX_WORKSPACE=%s\n' "$OUT"
printf 'INDEXED_BY_SCRIPT=FALSE\n'
printf 'EXECUTED_SOURCE=FALSE\n'
printf 'MCP_CONFIG_CHANGED=FALSE\n'
printf 'PRODUCTION_MODIFIED=FALSE\n'
