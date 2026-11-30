#!/usr/bin/env bash
# R1 -> R2 owner-local, same-origin update. Keep existing service and state.
set -Eeuo pipefail
umask 077
[[ "$(id -u)" != 0 ]]
SRC="$(cd "$(dirname "$0")" && pwd)/index.html"
ROOT="$HOME/.local/share/evercraft/systemia-internal-ops"
APP="$ROOT/app"
UNIT=evercraft-systemia-internal-ops.service
URL=http://127.0.0.1:18757
OLD=11941f0d9b399628ec23f24f7d5c6a34206f5b4f4345918603c490aa085f2ac6
hash(){ sha256sum "$1" | cut -d ' ' -f1; }
probe(){
  local expected="$1" observed="" body=""
  for i in {1..15}; do
    observed="$(curl --noproxy '*' -fsS --max-time 2 "$URL/healthz" 2>/dev/null || true)"
    body="$(curl --noproxy '*' -fsS --max-time 2 "$URL/" 2>/dev/null | sha256sum | cut -d ' ' -f1 || true)"
    [[ "$observed" == "$expected" && "$body" == "$expected" ]] && return 0
    sleep 1
  done
  return 1
}
[[ -d "$ROOT" && ! -L "$ROOT" && -O "$ROOT" ]]
[[ -d "$APP" && ! -L "$APP" && -O "$APP" ]]
[[ -f "$APP/index.html" && ! -L "$APP/index.html" && -O "$APP/index.html" ]]
systemctl --user is-active --quiet "$UNIT"
[[ "$(systemctl --user show "$UNIT" -p FragmentPath --value)" == "$HOME/.config/systemd/user/$UNIT" ]]
[[ "$(systemctl --user show "$UNIT" -p ExecStart --value)" == *"$APP/serve.py"* ]]
exec 9>"$ROOT/.upgrade.lock"
flock -n 9
NEW="$(hash "$SRC")"
CURRENT="$(hash "$APP/index.html")"
if [[ "$CURRENT" == "$NEW" ]]; then
  probe "$NEW"
  echo "DECISION_LAB_R2=ALREADY_ACTIVE"
  exit 0
fi
[[ "$CURRENT" == "$OLD" ]] || { echo "HOLD: unknown installed release"; exit 1; }
probe "$OLD" || { echo "HOLD: prior release not healthy"; exit 1; }
BACKUP="$(mktemp -d "$ROOT/r1-backup.XXXXXXXX")"
install -m 600 "$APP/index.html" "$BACKUP/index.html"
[[ "$(hash "$BACKUP/index.html")" == "$OLD" ]]
TMP="$(mktemp "$APP/.index.XXXXXXXX")"
trap 'rm -f -- "$TMP"' EXIT
install -m 600 "$SRC" "$TMP"
[[ "$(hash "$TMP")" == "$NEW" ]]
mv -T "$TMP" "$APP/index.html"
if ! systemctl --user restart "$UNIT" || ! probe "$NEW"; then
  install -m 600 "$BACKUP/index.html" "$TMP"
  mv -T "$TMP" "$APP/index.html"
  systemctl --user restart "$UNIT"
  probe "$OLD" || { echo "ROLLBACK_HEALTH=FAIL"; exit 1; }
  echo "R2=FAILED; R1_ROLLBACK=PASS"
  exit 1
fi
echo "DECISION_LAB_R2=PASS"
echo "SHA256=$NEW"
echo "URL=$URL/"
echo "R1_BACKUP=$BACKUP"
echo "ORIGIN_AND_STORAGE_KEY=UNCHANGED"
echo "KAIDANCE_AND_PUBLIC_ROUTE=UNCHANGED"
