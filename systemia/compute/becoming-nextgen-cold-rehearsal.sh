#!/usr/bin/env bash
# Explicit owner maintenance: quiesced BACKUP & restore rehearsal, never deploy.
# Any failure attempts to restart the unchanged old organism and health timer.
set -Eeuo pipefail
umask 077
(( $# == 3 )) || { echo "HOLD=USAGE: --preflight-only|--quiesce-and-rehearse STAGE_SHA LIVE_SHA" >&2; exit 2; }
MODE="$1"; STAGE_SHA="$2"; OLD_SHA="$3"
[[ "$MODE" == "--preflight-only" || "$MODE" == "--quiesce-and-rehearse" ]] || exit 2
[[ "$STAGE_SHA" =~ ^[a-f0-9]{40}$ && "$OLD_SHA" =~ ^[a-f0-9]{40}$ ]] || exit 2
STAGE="$(cd "$(dirname "$0")/../.." && pwd -P)"
LIVE="$HOME/.local/share/evercraft/forge-operator"
STATE="$HOME/.local/state/evercraft/organism"
CONFIG="$HOME/.config/evercraft/local-organism.env"
UNITS="$HOME/.config/systemd/user"
BACKUPS="$HOME/.local/share/evercraft/storage/engineering/becoming-recovery-private"
SERVICE=evercraft-local-organism.service
TIMER=evercraft-local-organism-health.timer
HEALTH=evercraft-local-organism-health.service
hold(){ echo "HOLD=$1" >&2; exit 2; }
[[ "$(id -u)" -ne 0 ]] || hold ROOT_FORBIDDEN
[[ ! -L "$STAGE" && ! -L "$LIVE" && -f "$STAGE/systemia/compute/becoming-nextgen-recovery-snapshot.py" && ! -L "$STAGE/systemia/compute/becoming-nextgen-recovery-snapshot.py" ]] || hold SOURCE_UNSAFE
[[ "$(git -C "$STAGE" rev-parse HEAD)" == "$STAGE_SHA" ]] || hold STAGE_PIN_CHANGED
[[ "$(git -C "$LIVE" rev-parse HEAD)" == "$OLD_SHA" ]] || hold LIVE_PIN_CHANGED
[[ -d "$STATE" && ! -L "$STATE" && -f "$CONFIG" && ! -L "$CONFIG" ]] || hold PRIVATE_INPUTS_INVALID
[[ "$(stat -c %a "$STATE")" == 700 && "$(stat -c %a "$CONFIG")" == 600 ]] || hold PRIVATE_MODES_UNSAFE
for unit in "$SERVICE" "$TIMER" "$HEALTH"; do
 [[ -f "$UNITS/$unit" && ! -L "$UNITS/$unit" ]] || hold UNIT_MISSING_OR_LINKED
done
systemctl --user is-active --quiet "$SERVICE" || hold ORIGINAL_SERVICE_INACTIVE
systemctl --user is-active --quiet "$TIMER" || hold HEALTH_TIMER_INACTIVE
pid="$(systemctl --user show "$SERVICE" -p MainPID --value)"
[[ "$pid" =~ ^[0-9]+$ ]] && (( pid > 0 )) || hold ORIGINAL_PID_INVALID
# A running process alone is not evidence of a healthy NodeSeed. Require a
# recent owner-private observation from the existing 60-second health watch.
python3 - "$STATE/health-watch.json" "$OLD_SHA" <<'PY'
import datetime as dt, json, pathlib, sys
p=pathlib.Path(sys.argv[1])
pin=sys.argv[2]
try:
 if p.is_symlink() or not p.is_file(): raise ValueError('receipt_not_regular')
 m=json.loads(p.read_text())
 stamp=dt.datetime.fromisoformat(str(m['observed_at']).replace('Z','+00:00'))
 age=(dt.datetime.now(dt.timezone.utc)-stamp).total_seconds()
 if not (-20<=age<=240): raise ValueError('watch_stale')
 if m.get('state')!='healthy': raise ValueError('watch_not_healthy')
 if m.get('nodeseed_health',{}).get('ok') is not True: raise ValueError('nodeseed_unhealthy')
 if m.get('source_release_ref')!=pin or m.get('organism_release_ref')!=pin:
  raise ValueError('release_receipt_mismatch')
except (OSError,ValueError,KeyError,TypeError,AttributeError) as exc:
 raise SystemExit('HOLD=ORIGINAL_NODESEED_HEALTH_NOT_VERIFIED')
print('ORIGINAL_NODESEED_HEALTH_FRESH=TRUE')
PY
echo "LIVE_SOURCE_PIN=$OLD_SHA"
echo "REHEARSAL_SOURCE_PIN=$STAGE_SHA"
echo "ORIGINAL_ORGANISM_PID=$pid"
if [[ "$MODE" == "--preflight-only" ]]; then
 echo "WOULD_QUIESCE=health.timer,health.service,organism.service"
 echo "WOULD_RESTART=original-organism.service,health.timer"
 echo "LIVE_MODIFIED=FALSE"
 echo "PREFLIGHT_ONLY=PASS"
 exit 0
fi
command -v flock >/dev/null || hold FLOCK_UNAVAILABLE
[[ ! -L "$BACKUPS" ]] || hold BACKUP_ROOT_SYMLINK
mkdir -p "$BACKUPS"
chmod 0700 "$BACKUPS"
exec 9>"$BACKUPS/.cold-rehearsal.lock"
chmod 0600 "$BACKUPS/.cold-rehearsal.lock"
flock -n 9 || hold ANOTHER_REHEARSAL_ACTIVE
# Validate that an EXISTING protected online rehearsal is recoverable at
# the exact original source pin before interrupting the healthy organism.
python3 - "$BACKUPS" "$OLD_SHA" <<'PY'
import hashlib, json, os, pathlib, stat, sys
root=pathlib.Path(sys.argv[1])
pin=sys.argv[2]
def digest(p):
 h=hashlib.sha256()
 with p.open('rb') as f:
  for buf in iter(lambda:f.read(1024*1024),b''): h.update(buf)
 return h.hexdigest()
found=False
for folder in sorted(root.glob('recovery-*'),reverse=True):
 try:
  manifest=folder/'manifest.json'
  archive=folder/'snapshot.tar'
  if folder.is_symlink() or manifest.is_symlink() or archive.is_symlink(): continue
  if not (folder.is_dir() and manifest.is_file() and archive.is_file()): continue
  if stat.S_IMODE(folder.stat().st_mode)&0o077: continue
  if stat.S_IMODE(manifest.stat().st_mode)&0o077: continue
  if stat.S_IMODE(archive.stat().st_mode)&0o077: continue
  m=json.loads(manifest.read_text())
  if m.get('source_sha')!=pin or m.get('offline_restore_bytes_verified') is not True:
   continue
  if m.get('archive_sha256')!=digest(archive): continue
  found=True
  break
 except (ValueError, OSError): continue
if not found: raise SystemExit('HOLD=NO_VERIFIED_PRIVATE_ONLINE_BASELINE')
print('VERIFIED_ONLINE_RECOVERY_BASELINE=TRUE')
print('VERIFIED_BASELINE_SOURCE_PIN='+pin)
print('OFF_DEVICE_RECOVERY=NOT_VERIFIED')
PY
STOP_ATTEMPTED=0
restore_original() {
 rc=$?
 trap - EXIT
 if (( STOP_ATTEMPTED )); then
  local restarted_after
  restarted_after="$(date +%s)"
  if ! systemctl --user start "$SERVICE"; then
    echo "CRITICAL=ORIGINAL_ORGANISM_START_FAILED" >&2; rc=1
  fi
  if ! systemctl --user start "$TIMER"; then
    echo "CRITICAL=HEALTH_TIMER_START_FAILED" >&2; rc=1
  fi
  if ! systemctl --user is-active --quiet "$SERVICE"; then
    echo "CRITICAL=ORIGINAL_ORGANISM_INACTIVE" >&2; rc=1
  fi
  if ! systemctl --user is-active --quiet "$TIMER"; then
    echo "CRITICAL=HEALTH_TIMER_INACTIVE" >&2; rc=1
  fi
  if [[ "$(git -C "$LIVE" rev-parse HEAD)" != "$OLD_SHA" ]]; then
    echo "CRITICAL=LIVE_SOURCE_PIN_CHANGED" >&2; rc=1
  fi
  # Systemd active can precede NodeSeed startup by several seconds. The
  # original quiesced rehearsal erroneously completed before that boundary.
  # This is a direct loopback read-only probe, not the mutating health-watch CLI.
  local readiness_timeout
  readiness_timeout="${SYSTEMIA_BECOMING_REHEARSAL_READINESS_TIMEOUT_SECONDS:-75}"
  if ! python3 "$STAGE/systemia/compute/becoming-nextgen-original-readiness.py" \
      --state "$STATE" \
      --expected-live-sha "$OLD_SHA" \
      --restart-started-epoch "$restarted_after" \
      --timeout-seconds "$readiness_timeout"; then
    echo "CRITICAL=ORIGINAL_RUNTIME_READINESS_NOT_VERIFIED" >&2
    rc=1
  fi
  if (( rc == 0 )); then
    echo "ORIGINAL_ORGANISM_RESTARTED=TRUE"
    echo "HEALTH_WATCH_TIMER_REARMED=TRUE"
    echo "ORIGINAL_SOURCE_UNCHANGED=TRUE"
    echo "RUNTIME_NODESEED_READINESS=VERIFIED_DIRECT_LOOPBACK"
    echo "CORE_POLICY_FINDINGS=NOT_ATTESTED_BY_THIS_REHEARSAL"
    echo "RELEASE_CUTOVER=NOT_PERFORMED"
  fi
 fi
 exit "$rc"
}
trap restore_original EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
STOP_ATTEMPTED=1
systemctl --user stop "$TIMER"
systemctl --user stop "$HEALTH"
systemctl --user stop "$SERVICE"
systemctl --user is-active --quiet "$SERVICE" && hold ORIGINAL_SERVICE_STILL_ACTIVE
systemctl --user is-active --quiet "$TIMER" && hold HEALTH_TIMER_STILL_ACTIVE
[[ "$(systemctl --user show "$SERVICE" -p MainPID --value)" == "0" ]] || hold MAINPID_STILL_RUNNING
echo "OWNER_SERVICE_QUIESCED=TRUE"
echo "HEALTH_WATCH_QUIESCED=TRUE"
python3 "$STAGE/systemia/compute/becoming-nextgen-recovery-snapshot.py" \
 --state "$STATE" --config "$CONFIG" --units "$UNITS" \
 --live "$LIVE" --out "$BACKUPS" --expected-live-sha "$OLD_SHA"
echo "COLD_RESTORE_BYTES=PASS"
echo "SNAPSHOT_ISOLATION=OWNER_SERVICE_ONLY"
echo "APPLICATION_TRANSACTION_CONSISTENCY=NOT_INDEPENDENTLY_PROVEN"
echo "OFF_DEVICE_RECOVERY=NOT_VERIFIED"
echo "SOURCE_FILES_MODIFIED=FALSE"
