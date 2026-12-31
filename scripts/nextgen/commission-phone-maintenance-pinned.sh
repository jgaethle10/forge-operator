#!/usr/bin/env bash
# Review candidate: narrow owner-run phone-canary maintenance transaction.
# Never enables phone policy, creates credentials, or waives full portfolio gate.
# Historic transaction source: eeae4998d1e2035a4cfcf0971c2e9dbe4768db87.
set -Eeuo pipefail
set +H
umask 077
OLD=62744afb7550af005860719294476623dd9678ef
PIN=4b9ce5935fb5f73d677d9396ee9960847925fb5b
OBSERVER_SHA=17c61f51abddf8e069e4dede9151fccf1cd61f38
OBSERVER="${1:-}"
[[ $# == 1 && -f "$OBSERVER" && ! -L "$OBSERVER" ]]
[[ $(git hash-object "$OBSERVER") == "$OBSERVER_SHA" ]]
OBSERVER="$(realpath "$OBSERVER")"
BASE="$HOME/.local/share/evercraft/releases/forge-operator"
TARGET="$BASE/$PIN"
STATE="$HOME/.local/state/evercraft/organism"
SERVICE=evercraft-local-organism.service
WATCH=evercraft-local-organism-health.service
TIMER=evercraft-local-organism-health.timer
MAIN="$HOME/.config/systemd/user/$SERVICE.d/99-kaidance-owned-release.conf"
HEALTH="$HOME/.config/systemd/user/$WATCH.d/99-kaidance-owned-release.conf"
COMMERCIAL="$HOME/.config/systemd/user/$SERVICE.d/95-commercial-research.conf"
[[ $EUID != 0 && $(hostname -s) == NextGen ]]
POLICY="$HOME/.config/evercraft/phone-bridge-canary.json"
COMPANY="$STATE/compute/services/systemia-core/workspace/kaidance-company-heartbeat"
WORKER=evercraft-node002-outbound-worker.service
policy_off(){ [[ ! -e "$POLICY" && ! -L "$POLICY" ]]; }
worker_active(){ systemctl --user is-active --quiet "$WORKER"; }
observe(){ policy_off && worker_active && [[ $(git hash-object "$OBSERVER") == "$OBSERVER_SHA" ]] && python3 -B -I "$OBSERVER" "$COMPANY" "$@"; }
exact_delta(){
 [[ $(git -C "$TARGET" diff --name-status "$OLD" "$PIN") == $'A\tsystemia/mission-bridge/resident-phone-canary.mjs\nM\tsystemia/organism/kaidance-company-heartbeat-runner.mjs' &&
 $(git -C "$TARGET" rev-parse "$PIN:systemia/mission-bridge/resident-phone-canary.mjs") == 8f83daaeb92015f9610713eeeffb6806c73eebbe &&
 $(git -C "$TARGET" rev-parse "$PIN:systemia/organism/kaidance-company-heartbeat-runner.mjs") == ca2a18a95e74b83584950ddcf55bac973ff1abab ]]
}
prop(){ systemctl --user show "$1" -p "$2" --value; }
gate(){ local label="$1"; shift; if "$@"; then echo "PASS | $label"; else echo "HOLD | $label" >&2; exit 2; fi; }
clean_pin(){ [[ $(git -C "$1" rev-parse HEAD) == "$2" && -z $(git -C "$1" status --porcelain) ]]; }
no_shared_updater(){
 ! systemctl is-active --quiet evercraft-fabric-update.service &&
 ! systemctl is-active --quiet evercraft-fabric-update.timer &&
 [[ ! -e /var/lib/evercraft-release-authority/local-organism.lock && ! -L /var/lib/evercraft-release-authority/local-organism.lock ]]
}
baseline(){
 systemctl --user is-active --quiet "$SERVICE" &&
 systemctl --user is-active --quiet "$TIMER" &&
 [[ $(prop "$SERVICE" MainPID) == "$PID" &&
 $(readlink -f "/proc/$PID/cwd") == "$BASE/$OLD" &&
 $(prop "$SERVICE" WorkingDirectory) == "$BASE/$OLD" &&
 $(prop "$WATCH" WorkingDirectory) == "$BASE/$OLD" ]]
}
verify_health(){
 python3 -I - "$STATE" "$1" "$2" <<'PY'
import datetime,json,sys
from pathlib import Path
root=Path(sys.argv[1]); pin=sys.argv[2]
threshold=datetime.datetime.fromisoformat(sys.argv[3].replace('Z','+00:00'))
r=json.loads((root/'local-organism-receipt.json').read_text())
h=json.loads((root/'health-watch.json').read_text())
observed=datetime.datetime.fromisoformat(h['observed_at'].replace('Z','+00:00'))
assert threshold <= observed <= datetime.datetime.now(datetime.timezone.utc)
assert r['release_ref']==pin and r['zero_spend_capacity'] is True and r['public_ingress'] is False
assert h['state']=='healthy' and h['release_current'] is True and h['source_release_ref']==pin
assert h['nodeseed_health']['ok'] is True
print('RESIDENT_HEALTH_AND_RELEASE=PASS')
PY
}
atomic_install(){
 local src="$1" dst="$2" tmp
 tmp=$(mktemp "$(dirname "$dst")/.collider-binding.XXXXXXXX") || return 1
 if cp -p -- "$src" "$tmp" && mv -T -- "$tmp" "$dst"; then return 0; fi
 rm -f -- "$tmp"
 return 1
}
echo "=== EXACT RELEASE PREFLIGHT ==="
gate "candidate clean pin" clean_pin "$TARGET" "$PIN"
gate "previous clean pin" clean_pin "$BASE/$OLD" "$OLD"
gate "exact two-file reviewed delta" exact_delta
gate "phone policy absent" policy_off
gate "worker active" worker_active
PID="$(prop "$SERVICE" MainPID)"
[[ "$PID" =~ ^[1-9][0-9]*$ ]]
NODE="$(readlink -f "/proc/$PID/exe")"
gate "active baseline unchanged" baseline
gate "no shared updater detected" no_shared_updater
for F in "$MAIN" "$HEALTH" "$COMMERCIAL"; do
 [[ -f "$F" && ! -L "$F" && $(stat -c '%u:%h' "$F") == "$(id -u):1" ]]
done
source "$TARGET/systemia/compute/local-organism-release-lock.sh"
release_lock_acquire
CHANGED=0
COMMITTED=0
CHECKPOINT=""
cleanup(){
 local rc=$?
 trap - EXIT
 set +e
 if (( CHANGED == 1 && COMMITTED == 0 )); then
  echo "=== RELEASE CONFIGURATION ROLLBACK ==="
  if systemctl --user stop "$TIMER" "$WATCH" "$SERVICE" &&
     atomic_install "$CHECKPOINT/main.original" "$MAIN" &&
     atomic_install "$CHECKPOINT/health.original" "$HEALTH" &&
     systemctl --user daemon-reload &&
     systemctl --user start "$SERVICE" &&
     systemctl --user start "$TIMER" &&
     [[ $(prop "$SERVICE" WorkingDirectory) == "$BASE/$OLD" && $(prop "$WATCH" WorkingDirectory) == "$BASE/$OLD" ]] &&
     systemctl --user is-active --quiet "$SERVICE" &&
     systemctl --user is-active --quiet "$TIMER"; then
    echo "ROLLBACK_CONFIGURATION_RESTORED=true"
  else
    echo "ROLLBACK_CONFIGURATION_RESTORED=unverified"
    echo "MANUAL_RECOVERY_REQUIRED=true"
  fi
  echo "STATE_ARCHIVE_RESTORED=false"
  rc=1
 fi
 if (( COMMITTED == 0 )); then echo "ACTIVATION=HOLD"; fi
 if [[ -n "$CHECKPOINT" ]]; then echo "ROLLBACK_CHECKPOINT=$CHECKPOINT"; fi
 release_lock_close
 exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
gate "locked baseline" baseline
gate "locked updater check" no_shared_updater
gate "locked phone policy absent" policy_off
gate "locked exact delta" exact_delta
for UNIT in "$SERVICE" "$WATCH"; do
  case "$UNIT" in
    "$SERVICE") SCRIPT=local-organism.mjs ;;
    "$WATCH") SCRIPT=local-organism-health-watch.mjs ;;
  esac
  [[ "$(prop "$UNIT" ExecStart)" == *"$BASE/$OLD/systemia/compute/$SCRIPT"* ]] ||
    { echo "HOLD | existing $UNIT executable is not bound to previous release"; exit 2; }
done
CHECKPOINT="$(mktemp -d "$HOME/.local/state/evercraft/commissioning/phone-maintenance.XXXXXXXX")"
cp -p "$MAIN" "$CHECKPOINT/main.original"
cp -p "$HEALTH" "$CHECKPOINT/health.original"
sha256sum "$COMMERCIAL" > "$CHECKPOINT/commercial.sha256"
observe > "$CHECKPOINT/before.json"
# Preserve existing scoped environment settings by hashing their exact byte values.
python3 -I - "$PID" > "$CHECKPOINT/resident-env.sha256" <<'PY'
import hashlib,sys
from pathlib import Path
entries=Path("/proc/"+sys.argv[1]+"/environ").read_bytes().split(b"\0")
values=sorted(x for x in entries if x.startswith((b"SYSTEMIA_",b"EVERCRAFT_")) and not x.startswith(b"EVERCRAFT_RELEASE_REF="))
print(hashlib.sha256(b"\0".join(values)).hexdigest())
PY
python3 -I - "$CHECKPOINT" "$OLD" "$PIN" "$BASE" "$PID" <<'PY'
import os,re,sys
from pathlib import Path
root=Path(sys.argv[1]); old,new,base,pid=sys.argv[2:]
def require(ok,label):
    if not ok:
        raise SystemExit("HOLD | "+label)
env=dict(x.split(b'=',1) for x in Path('/proc/'+pid+'/environ').read_bytes().split(b'\0') if b'=' in x)
require(env.get(b'SYSTEMIA_KAIDANCE_COMPANY_HEARTBEAT_ENABLED')==b'true','existing company heartbeat not enabled')
require(env.get(b'SYSTEMIA_KAIDANCE_RD_CONTINUITY_ENABLED')!=b'true','R&D continuity already enabled')
require(not env.get(b'SYSTEMIA_KAIDANCE_RD_AUTHORITY_ROOT'),'private authority root already configured')
require(env.get(b'EVERCRAFT_RELEASE_REF') in (None,old.encode()),'active release environment differs from baseline')
# systemd may express the same owner home as %h instead of a literal path.
relative=Path(base).relative_to(Path.home()).as_posix()
prefixes=(base+'/', '%h/'+relative+'/')
for name in ('main','health'):
    original=(root/(name+'.original')).read_text()
    require(new not in original,name+': candidate pin already present')
    require(any(prefix+old in original for prefix in prefixes),
            name+': no recognized previous release path in existing drop-in')
    updated=original
    for prefix in prefixes:
        updated=updated.replace(prefix+old,prefix+new)
    # Some existing drop-ins rely on git HEAD rather than an explicit release env.
    # Preserve everything else and add only the required release identity.
    assignments=re.findall(r'EVERCRAFT_RELEASE_REF=([^\s"\x27]+)',original)
    require(all(a==old for a in assignments),name+': unexpected existing release environment assignment')
    if assignments:
        updated=updated.replace('EVERCRAFT_RELEASE_REF='+old,'EVERCRAFT_RELEASE_REF='+new)
        mode='existing release identity updated'
    else:
        updated=updated.rstrip('\n')+'\n\n[Service]\nEnvironment=EVERCRAFT_RELEASE_REF='+new+'\n'
        mode='explicit release identity added'
    require(old not in updated,name+': unreconciled previous pin in drop-in')
    p=root/(name+'.candidate'); p.write_text(updated); os.chmod(p,0o600)
    print('PASS | '+name+': '+mode)
print('RELEASE_BINDING_PREPARATION=PASS')
PY
BYTES="$(du -sb "$STATE" | cut -f1)"
FREE="$(df -B1 --output=avail "$STATE" | tail -1 | tr -d ' ')"
gate "checkpoint disk reserve" test "$FREE" -gt "$((BYTES+268435456))"
echo "The existing organism will briefly stop; state archive is private."
read -r -p "Type PHONE-MAINTENANCE to activate only the inert canary release: " ANSWER </dev/tty
[[ "$ANSWER" == PHONE-MAINTENANCE ]]
gate "baseline unchanged after confirmation" baseline
gate "updater check after confirmation" no_shared_updater
gate "exact delta after confirmation" exact_delta
gate "clean previous pin after confirmation" clean_pin "$BASE/$OLD" "$OLD"
gate "clean candidate pin after confirmation" clean_pin "$TARGET" "$PIN"
observe > "$CHECKPOINT/before.json"
cmp "$MAIN" "$CHECKPOINT/main.original"
cmp "$HEALTH" "$CHECKPOINT/health.original"
sha256sum -c --status "$CHECKPOINT/commercial.sha256"
CHANGED=1
systemctl --user stop "$TIMER" "$WATCH" "$SERVICE"
gate "old process stopped" test "$(prop "$SERVICE" MainPID)" = 0
tar --one-file-system -C "$(dirname "$STATE")" -czf "$CHECKPOINT/organism-state.tar.gz" "$(basename "$STATE")"
gzip -t "$CHECKPOINT/organism-state.tar.gz"
tar -tzf "$CHECKPOINT/organism-state.tar.gz" >/dev/null
( cd "$CHECKPOINT"; sha256sum organism-state.tar.gz > STATE-SHA256SUMS; sha256sum -c --status STATE-SHA256SUMS )
echo "PRIVATE_STATE_CHECKPOINT=PASS"
atomic_install "$CHECKPOINT/main.candidate" "$MAIN"
atomic_install "$CHECKPOINT/health.candidate" "$HEALTH"
sha256sum -c --status "$CHECKPOINT/commercial.sha256"
systemctl --user daemon-reload
gate "main binding" test "$(prop "$SERVICE" WorkingDirectory)" = "$TARGET"
gate "watch binding" test "$(prop "$WATCH" WorkingDirectory)" = "$TARGET"
for UNIT in "$SERVICE" "$WATCH"; do
  case "$UNIT" in
    "$SERVICE") SCRIPT=local-organism.mjs ;;
    "$WATCH") SCRIPT=local-organism-health-watch.mjs ;;
  esac
  [[ "$(prop "$UNIT" ExecStart)" == *"$TARGET/systemia/compute/$SCRIPT"* ]] ||
    { echo "HOLD | candidate $UNIT executable not aligned"; exit 2; }
done
STARTED="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
systemctl --user start "$SERVICE"
ADMITTED=0
for ((I=0; I<60; I++)); do
 if "$NODE" "$TARGET/systemia/compute/local-organism-release-admission.mjs" --expected-release "$PIN" --not-before "$STARTED" > "$CHECKPOINT/admission.json"; then
  ADMITTED=1
  break
 fi
 sleep 5
done
cat "$CHECKPOINT/admission.json"
gate "fresh release admission" test "$ADMITTED" = 1
NEWPID="$(prop "$SERVICE" MainPID)"
EVERCRAFT_RELEASE_REF="$PIN" "$NODE" "$TARGET/systemia/compute/local-organism-health-watch.mjs" --root "$STATE" --observe-only > "$CHECKPOINT/health-observation.json"
verify_health "$PIN" "$STARTED"
systemctl --user start "$WATCH"
verify_health "$PIN" "$STARTED"
gate "watchdog preserved candidate PID" test "$(prop "$SERVICE" MainPID)" = "$NEWPID"
python3 -I - "$NEWPID" <<'PY'
import sys
from pathlib import Path
env=dict(x.split(b'=',1) for x in Path('/proc/'+sys.argv[1]+'/environ').read_bytes().split(b'\0') if b'=' in x)
assert env.get(b'SYSTEMIA_KAIDANCE_COMPANY_HEARTBEAT_ENABLED')==b'true'
assert env.get(b'SYSTEMIA_KAIDANCE_RD_CONTINUITY_ENABLED')!=b'true'
assert not env.get(b'SYSTEMIA_KAIDANCE_RD_AUTHORITY_ROOT')
print('EXISTING_HEARTBEAT_FLAGS_PRESERVED=true')
PY
CONTINUITY=0
for ((I=0; I<96; I++)); do
 gate "candidate PID preserved" test "$(prop "$SERVICE" MainPID)" = "$NEWPID"
 gate "phone policy remains absent" policy_off
 if observe "$CHECKPOINT/before.json" > "$CHECKPOINT/after.json"; then
   CONTINUITY=1
   break
 fi
 sleep 5
done
gate "fresh committed company tick and worker continuity" test "$CONTINUITY" = 1
python3 -I - "$NEWPID" "$CHECKPOINT/resident-env.sha256" <<'PY'
import hashlib,sys
from pathlib import Path
entries=Path("/proc/"+sys.argv[1]+"/environ").read_bytes().split(b"\0")
values=sorted(x for x in entries if x.startswith((b"SYSTEMIA_",b"EVERCRAFT_")) and not x.startswith(b"EVERCRAFT_RELEASE_REF="))
assert hashlib.sha256(b"\0".join(values)).hexdigest()==Path(sys.argv[2]).read_text().strip()
PY
systemctl --user start "$TIMER"
systemctl --user is-active --quiet "$SERVICE"
systemctl --user is-active --quiet "$TIMER"
sha256sum -c --status "$CHECKPOINT/commercial.sha256"
COMMITTED=1
echo "PHONE_MAINTENANCE_RELEASE_ACTIVATED=true"
echo "PHONE_POLICY_ENABLED=false"
echo "REMOTE_EXECUTION_AUTHORIZED=false"
echo "PORTFOLIO_RELEASE_GATE_WAIVED=false"
echo "COMMERCIAL_CONFIGURATION_PRESERVED=true"
echo "WATCHDOG_ALIGNED=true"
echo "NEW_SCHEDULER_CREATED=false"
echo "RD_CONTINUITY_ACTIVATED=false"
