#!/usr/bin/env bash
# Owner-authorized installation of an additive lock on the EXISTING root updater.
# No new root-executed repository program, no source promotion, no public cutover.
set -Eeuo pipefail
umask 077
trap 'echo "UPDATER_COMMISSIONING_FAILED_AT_LINE=$LINENO" >&2' ERR
[[ $EUID != 0 ]] || { echo "HOLD: run as ordinary owner"; exit 2; }
LOCK=/var/lib/evercraft-release-authority/local-organism.lock
UNIT=evercraft-fabric-update.service
TIMER=evercraft-fabric-update.timer
DIR=/etc/systemd/system/$UNIT.d
DROP=$DIR/90-shared-release-lock.conf
LIVE="$HOME/.local/share/evercraft/forge-operator"
[[ "$LIVE" =~ ^/[a-zA-Z0-9_./-]+$ ]] || { echo "HOLD: unexpected checkout path"; exit 2; }
ORIGINAL="/bin/bash $LIVE/scripts/update-fabric-owned-edge.sh --repo-root $LIVE"
WRAPPED="/usr/bin/flock --nonblock --conflict-exit-code 75 --no-fork $LOCK $ORIGINAL"
prop(){ systemctl show "$1" -p "$2" --value; }
argv_matches(){
    local raw
    raw="$(prop "$UNIT" ExecStart)" || return 1
    [[ "$raw" == *"argv[]=$1 ;"* ]] && [[ "$raw" != *"} {"* ]]
}
# systemctl's serialized argv contains no quoting for the validated paths above.
# Reject unexpected effective commands instead of guessing/reconstructing them.
argv_matches "$ORIGINAL" || { echo "HOLD: unexpected updater ExecStart"; exit 2; }
for p in ExecCondition ExecStartPre ExecStartPost ExecStop ExecStopPost; do
    [[ -z "$(prop "$UNIT" "$p")" ]] || { echo "HOLD: unexpected updater hook $p"; exit 2; }
done
[[ "$(prop "$UNIT" Type)" == oneshot ]]
[[ -z "$(prop "$UNIT" User)" || "$(prop "$UNIT" User)" == root ]]
[[ ! -e "$DROP" && ! -L "$DROP" ]]
[[ -x /usr/bin/flock && -f "$LIVE/scripts/update-fabric-owned-edge.sh" ]]
[[ "$(stat -c '%u:%g:%a:%h' "$LOCK")" == 0:0:644:1 && ! -L "$LOCK" ]]
[[ "$(realpath -e "$LOCK")" == "$LOCK" ]]
[[ "$(stat -c '%u:%g:%a' "${LOCK%/*}")" == 0:0:755 ]]
systemctl is-active --quiet "$TIMER"
systemctl is-active --quiet evercraft-fabric.service
systemctl --user is-active --quiet evercraft-local-organism.service
echo "UPDATER_PREFLIGHT=PASS"
echo "Temporarily pauses only the updater timer; tests the existing updater under contention."
read -r -p 'Type WIRE to authorize the additive updater override: ' answer
[[ "$answer" == WIRE ]]
sudo -v
created=0
timer_touched=0
committed=0
cleanup(){
    local rc=$?
    trap - EXIT
    set +e
    if [[ $committed == 0 && $created == 1 ]]; then
        sudo rm -- "$DROP" && sudo systemctl daemon-reload
        echo "OVERRIDE_ROLLBACK_EXIT=$?"
    fi
    exec 9<&-
    if [[ $timer_touched == 1 ]]; then
        sudo systemctl start "$TIMER"
        local timer_rc=$?
        echo "TIMER_RESTORE_EXIT=$timer_rc"
        if ((timer_rc != 0)); then rc=1; fi
    fi
    exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
timer_touched=1
sudo systemctl stop "$TIMER"
# Do not terminate an updater already in progress.
for ((i=0;i<120;i++)); do
    state="$(prop "$UNIT" ActiveState)"
    [[ "$state" == inactive || "$state" == failed ]] && break
    sleep 2
done
[[ "$state" == inactive || "$state" == failed ]] || { echo "HOLD: updater did not drain"; exit 2; }
if systemctl list-jobs --no-legend --no-pager | awk -v unit="$UNIT" '$2 == unit {found=1} END {exit !found}'; then
    echo "HOLD: updater job still queued"; exit 2
fi
exec 9<"$LOCK"
flock -n -E 75 9 || { echo "HOLD: another release transaction"; exit 2; }
before="$(git -C "$LIVE" rev-parse HEAD)"
before_pid="$(systemctl --user show evercraft-local-organism.service -p MainPID --value)"
# Recheck exact authority after drain.
argv_matches "$ORIGINAL"
if [[ ! -e "$DIR" ]]; then sudo mkdir -m 0755 -- "$DIR"; fi
[[ ! -L "$DIR" && "$(stat -c '%u:%g:%a' "$DIR")" == 0:0:755 ]]
# noclobber: only this transaction's file may be removed on rollback.
sudo bash -c 'set -eu; umask 022; set -o noclobber; cat > "$1"' _ "$DROP" <<EOF
[Service]
ExecStart=
ExecStart=$WRAPPED
SuccessExitStatus=75
EOF
created=1
sudo systemctl daemon-reload
argv_matches "$WRAPPED" || { echo "HOLD: effective wrapper mismatch"; exit 2; }
# With the owner still holding the inode, the existing updater must not execute.
sudo systemctl start "$UNIT"
[[ "$(prop "$UNIT" ExecMainStatus)" == 75 ]]
[[ "$(prop "$UNIT" Result)" == success ]]
[[ "$(git -C "$LIVE" rev-parse HEAD)" == "$before" ]]
[[ "$(systemctl --user show evercraft-local-organism.service -p MainPID --value)" == "$before_pid" ]]
systemctl is-active --quiet evercraft-fabric.service
systemctl --user is-active --quiet evercraft-local-organism.service
echo "EXISTING_UPDATER_CONTENTION=PASS"
echo "SOURCE_UNCHANGED_DURING_PROOF=true"
echo "ORGANISM_PID_UNCHANGED_DURING_PROOF=true"
committed=1
echo "UPDATER_WIRING_CHANGED=true"
echo "PUBLIC_ROUTE_CHANGED=false"
echo "TIMER_RESTORE_PENDING=true"
