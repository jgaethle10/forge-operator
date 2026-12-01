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
[[ ! -L "$STAGE" && ! -L "$LIVE" && -f "$STAGE/systemia/compute/becoming-nextgen-recovery-snapshot.py" ]] || hold SOURCE_UNSAFE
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
shopt -s nullglob
baseline=("$BACKUPS"/recovery-*/manifest.json)
(( ${#baseline[@]} > 0 )) || hold ONLINE_BASELINE_ABSENT
STOP_ATTEMPTED=0
restore_original() {
 rc=$?
 trap - EXIT
 if (( STOP_ATTEMPTED )); then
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
  if (( rc == 0 )); then
    echo "ORIGINAL_ORGANISM_RESTARTED=TRUE"
    echo "HEALTH_WATCH_TIMER_REARMED=TRUE"
    echo "ORIGINAL_SOURCE_UNCHANGED=TRUE"
    echo "RUNTIME_NODESEED_READINESS=NOT_YET_ATTESTED"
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
