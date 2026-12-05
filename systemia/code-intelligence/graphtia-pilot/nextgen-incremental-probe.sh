#!/usr/bin/env bash
# Reversible one-line Graphita incremental-index test in the five-file public fixture.
# Operates ONLY on the explicit disposable Windows workspace, never live code.
set -Eeuo pipefail
umask 077

MODE="${1:---apply}"
case "$MODE" in
  --apply|--restore) ;;
  *) echo "Usage: bash $0 [--apply|--restore]" >&2; exit 2 ;;
esac

command -v powershell.exe >/dev/null
command -v wslpath >/dev/null
command -v sha256sum >/dev/null

WINDOWS_LOCAL="$(powershell.exe -NoProfile -NonInteractive -Command '[Environment]::GetFolderPath("LocalApplicationData")' | tr -d '\r' | tail -n 1)"
test -n "$WINDOWS_LOCAL"
LOCAL="$(wslpath -u "$WINDOWS_LOCAL")"
case "$LOCAL" in
  /mnt/[a-z]/*/AppData/Local) ;;
  *) echo "HOLD: Unexpected Windows app-data location" >&2; exit 1 ;;
esac

BASE="$LOCAL/Evercraft/Engineering/GraphtiaPilot"
WORKSPACE="$BASE/evercraft-public-heartbeat.OeFou1oA"
REL="tests/kaidance-company-heartbeat.test.mjs"
TARGET="$WORKSPACE/$REL"
MANIFEST="$WORKSPACE/SHA256SUMS.txt"
NOTES="$WORKSPACE/GRAPHTIA-PILOT-NOTES.txt"
BACKUP="$BASE/.evercraft-public-heartbeat.OeFou1oA.test-original.bak"
PROBE_LINE="export const graphtiaIncrementalProbeV1 = planCompanyHeartbeat; // GRAPHTIA_INCREMENTAL_PROBE_V1"
SOURCE_PIN="19e22bf941df9ed4dec9527409bb391f2e975d76"

echo "=== GRAPHTIA INCREMENTAL INDEX FIXTURE ==="
echo "MODE=$MODE"
test -d "$WORKSPACE" && test -f "$TARGET" && test -f "$MANIFEST" && test -f "$NOTES" || {
  echo "HOLD: Expected disposable public fixture missing" >&2
  exit 1
}
for path in "$BASE" "$WORKSPACE" "$WORKSPACE/tests" "$TARGET" "$MANIFEST" "$NOTES"; do
  test ! -L "$path" || { echo "HOLD: Symbolic link refused: $path" >&2; exit 1; }
done
grep -Fq "Pinned revision: $SOURCE_PIN" "$NOTES" || {
  echo "HOLD: Public source revision mismatch" >&2
  exit 1
}
test ! -d "$WORKSPACE/.git" || {
  echo "HOLD: Not a disposable export" >&2
  exit 1
}
EXPECTED="$(awk -v rel="$REL" '$2 == rel {print $1}' "$MANIFEST")"
[[ "$EXPECTED" =~ ^[0-9a-f]{64}$ ]] || {
  echo "HOLD: Bad or ambiguous SHA-256 manifest entry" >&2
  exit 1
}

if test "$MODE" = "--apply"; then
  test ! -e "$BACKUP" && test ! -L "$BACKUP" || {
    echo "HOLD: Existing backup; restore or investigate before reapplying" >&2
    exit 1
  }
  ACTUAL="$(sha256sum "$TARGET" | cut -d' ' -f1)"
  test "$ACTUAL" = "$EXPECTED" || {
    echo "HOLD: The fixture test file differs from its original SHA-256" >&2
    exit 1
  }
  grep -Fq "planCompanyHeartbeat" "$TARGET" || {
    echo "HOLD: Expected source symbol absent" >&2
    exit 1
  }
  cp -- "$TARGET" "$BACKUP"
  printf '%s\n' "$PROBE_LINE" >> "$TARGET"
  if command -v node >/dev/null; then
    if ! node --check "$TARGET"; then
      cp -- "$BACKUP" "$TARGET"
      rm -f -- "$BACKUP"
      echo "HOLD: Syntax validation failed; fixture restored" >&2
      exit 1
    fi
    echo "SYNTAX_CHECK=PASS"
  else
    echo "SYNTAX_CHECK=NOT_AVAILABLE"
  fi
  echo "EDIT=ONE_LINE_APPENDED"
  echo "ORIGINAL_SHA256=$ACTUAL"
  echo "EDITED_SHA256=$(sha256sum "$TARGET" | cut -d' ' -f1)"
  echo "BACKUP_OUTSIDE_INDEXED_WORKSPACE=$(wslpath -w "$BACKUP")"
  echo "SEARCH_SYMBOL=graphtiaIncrementalProbeV1"
else
  test -f "$BACKUP" && test ! -L "$BACKUP" || {
    echo "HOLD: Original backup missing or unsafe" >&2
    exit 1
  }
  BACKUP_SHA="$(sha256sum "$BACKUP" | cut -d' ' -f1)"
  test "$BACKUP_SHA" = "$EXPECTED" || {
    echo "HOLD: Backup does not match pinned original" >&2
    exit 1
  }
  cmp -s "$TARGET" <(cat "$BACKUP"; printf '%s\n' "$PROBE_LINE") || {
    echo "HOLD: Fixture has additional changes; refusing to overwrite" >&2
    exit 1
  }
  cp -- "$BACKUP" "$TARGET"
  test "$(sha256sum "$TARGET" | cut -d' ' -f1)" = "$EXPECTED"
  rm -f -- "$BACKUP"
  echo "RESTORED=TRUE"
  echo "ORIGINAL_SHA256=$EXPECTED"
fi

echo "WORKSPACE_WINDOWS=$(wslpath -w "$WORKSPACE")"
echo "PRODUCTION_MODIFIED=FALSE"
echo "MCP_CONFIG_CHANGED=FALSE"
echo "APPLICATION_RESTARTED=FALSE"
echo "INDEX_REFRESH_REQUESTED_BY_SCRIPT=FALSE"
