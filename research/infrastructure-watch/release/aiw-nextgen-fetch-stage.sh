#!/usr/bin/env bash
# Download the immutable public-only AIW courier + reviewed Evercraft branding
# and stage it on the owner's NextGen home storage. Never touches Penguin/DNS.
set -Eeuo pipefail
umask 077
[[ "$(id -u)" -ne 0 ]] || { echo "STOP: execute as regular NextGen user, no sudo" >&2; exit 2; }
ROOT="$HOME/.local/share/evercraft/storage/engineering/aiw-nextgen-public"
GIT="$ROOT/courier-git"
INPUT="$ROOT/inputs"
RELEASES="$ROOT/releases"
REMOTE="https://github.com/jgaethle10/forge-operator.git"
COURIER_SHA="4cad9f0bebb6ada6a7f1449e067f511c9ff2e470"
EXPORTER_SHA="df745ef6cde0632a6ecf7b9557b5e6d104fb3cf4"
SOURCE_SHA="270291e8a8c3b32f10ca3f6dc47142e9e3542238"
STAGER_SHA="247ab459518bc97409db8ebd8aae377ef5a65134"
RELEASE_ARCHIVE_SHA="47d8da45c45db533cad3556766195e077f62070bd683e5b90f120b01c32e16c7"
SCRIPTPATH="research/infrastructure-watch/release/aiw-nextgen-offline-stage.py"
ARCHIVE="$INPUT/$SOURCE_SHA.tar.gz"
RECEIPT="$INPUT/$SOURCE_SHA.receipt.json"
EXPORTER="$INPUT/aiw_public_beta_bundle.py"
STAGER="$INPUT/aiw-nextgen-offline-stage.py"

echo "=== NEXTGEN OWNED STAGING, NO PUBLIC CUTOVER ==="
for tool in git python3 sha256sum df cmp; do
  command -v "$tool" >/dev/null || { echo "STOP: missing $tool" >&2; exit 1; }
done
test -d "$HOME" && test ! -L "$HOME"
mkdir -p "$ROOT" "$INPUT" "$RELEASES"
for d in "$ROOT" "$INPUT" "$RELEASES"; do
  test -d "$d" && test ! -L "$d" || { echo "STOP: unsafe path $d" >&2; exit 1; }
done

echo "=== NEXTGEN STORAGE ==="
df -h "$ROOT"
FREE_KB="$(df -Pk "$ROOT" | awk 'END {print $4}')"
if [[ "$FREE_KB" -lt 500000 ]]; then
  echo "STOP: under 500 MB free on the NextGen stage filesystem" >&2
  exit 1
fi
if grep -qis microsoft /proc/version; then
  echo "nextgen_wsl_environment=DETECTED"
else
  echo "nextgen_wsl_environment=NOT_DETECTED; check this is the intended NextGen machine"
fi

if [[ ! -d "$GIT/.git" ]]; then
  test ! -e "$GIT" || { echo "STOP: existing non-repository input path" >&2; exit 1; }
  mkdir -m 0700 "$GIT"
  git -C "$GIT" init -q
fi
[[ "$(git -C "$GIT" rev-parse --is-inside-work-tree)" == "true" ]] ||
  { echo "STOP: invalid local courier git"; exit 1; }

# Pin all revisions in ONE fetch transaction. Repeated unrelated shallow
# fetches into one repo can fail with a concurrent-shallow-file error.
git -C "$GIT" fetch --no-tags --depth=1 "$REMOTE"   "$COURIER_SHA" "$EXPORTER_SHA" "$STAGER_SHA"
for PIN in "$COURIER_SHA" "$EXPORTER_SHA" "$STAGER_SHA"; do
  git -C "$GIT" cat-file -e "$PIN^{commit}" ||
    { echo "STOP: missing GitHub commit pin $PIN" >&2; exit 1; }
done

fetch_one() {
  local pin="$1" stored="$2" source="$3"
  local tmp
  if [[ -e "$stored" || -L "$stored" ]]; then
    test -f "$stored" && test ! -L "$stored" ||
      { echo "STOP: unsafe previously saved input $stored" >&2; exit 1; }
  fi
  tmp="$(mktemp "$INPUT/.aiw-input.XXXXXXXX")"
  git -C "$GIT" show "$pin:$source" > "$tmp"
  test -s "$tmp"
  if [[ -e "$stored" ]]; then
    if ! cmp -s "$tmp" "$stored"; then
      rm -f -- "$tmp"
      echo "STOP: locally saved input differs from pinned GitHub source: $stored" >&2
      exit 1
    fi
    rm -f -- "$tmp"
  else
    mv -- "$tmp" "$stored"
  fi
}

echo "=== RESOLVE PINNED GITHUB PUBLIC-SAFE INPUTS ==="
fetch_one "$COURIER_SHA" "$ARCHIVE" "artifacts/aiw-public-beta/$SOURCE_SHA.tar.gz"
fetch_one "$COURIER_SHA" "$RECEIPT" "artifacts/aiw-public-beta/$SOURCE_SHA.receipt.json"
fetch_one "$EXPORTER_SHA" "$EXPORTER" "research/infrastructure-watch/release/aiw_public_beta_bundle.py"
fetch_one "$STAGER_SHA" "$STAGER" "$SCRIPTPATH"
test "$(sha256sum "$ARCHIVE" | awk '{print $1}')" = "$RELEASE_ARCHIVE_SHA" ||
  { echo "STOP: archive SHA-256 mismatch" >&2; exit 1; }
python3 -m py_compile "$STAGER" "$EXPORTER"

echo "=== VERIFY & STAGE IDENTICAL EVERCRAFT-BRANDED PUBLIC BETA ==="
python3 "$STAGER" --archive "$ARCHIVE" --receipt "$RECEIPT" \
  --exporter "$EXPORTER" --stage-root "$RELEASES"

echo "=== NEXTGEN LISTENER AUDIT (READ ONLY) ==="
if command -v ss >/dev/null; then
  ss -lnt | grep -E ':(80|443|8443|8896)[[:space:]]' || true
fi
echo "NEXTGEN_STAGE_COMPLETE=TRUE"
echo "ROUTER_FORWARD_CHANGED=FALSE"
echo "CADDY_SERVICE_CHANGED=FALSE"
echo "PENGUIN_CHANGED=FALSE"
echo "EXTERNAL_PUBLIC_SITE_MIGRATED=FALSE"
echo "NEXT: prove the NextGen local map and Windows/WSL LAN reachability before any shared public-edge cutover."
