#!/usr/bin/env bash
# Owner-only commissioning transaction for the existing Penguin organism.
# No source mutation in the live checkout, public route change or new scheduler.
# The caller must independently approve the exact candidate's CI and ancestry.
set -Eeuo pipefail
umask 077
trap 'echo "COMMISSIONING_FAILED_AT_LINE=$LINENO" >&2' ERR
[[ $EUID != 0 && $# == 2 ]]
PIN="$1"
BASE="$2"
[[ "$PIN" =~ ^[a-f0-9]{40}$ && "$BASE" =~ ^[a-f0-9]{40}$ ]]
LIVE="$HOME/.local/share/evercraft/forge-operator"
TARGET="$HOME/.local/share/evercraft/releases/forge-operator/$PIN"
STATE="$HOME/.local/state/evercraft/organism"
CUSTODY="$HOME/.local/state/evercraft/commissioning"
SERVICE=evercraft-local-organism.service
WATCH=evercraft-local-organism-health.service
TIMER=evercraft-local-organism-health.timer
UPDATER=evercraft-fabric-update.service
LOCK=/var/lib/evercraft-release-authority/local-organism.lock
MAIN_DROP="$HOME/.config/systemd/user/$SERVICE.d/90-fabric-commissioning.conf"
WATCH_DROP="$HOME/.config/systemd/user/$WATCH.d/90-fabric-commissioning.conf"
ENV_FILE="$HOME/.config/evercraft/local-organism.env"
NODE=/usr/bin/node
CHECKPOINT=""
changed=0
main_created=0
watch_created=0
committed=0

gate() {
    local label="$1"; shift
    if "$@"; then echo "PASS | $label"; else echo "HOLD | $label" >&2; exit 2; fi
}
prop(){ systemctl --user show "$1" -p "$2" --value; }
checkout(){
    local head status
    head="$(git -C "$1" rev-parse HEAD)" || return 1
    status="$(git -C "$1" status --porcelain)" || return 1
    [[ "$head" == "$2" && -z "$status" ]]
}
absent(){ [[ ! -e "$1" && ! -L "$1" ]]; }
port_free(){
    local listeners
    listeners="$(ss -H -ltn 'sport = :18787')" || return 1
    [[ -z "$listeners" ]]
}
updater_wired(){
    local raw
    raw="$(systemctl show "$UPDATER" -p ExecStart --value)" || return 1
    [[ "$raw" == *"argv[]=/usr/bin/flock --nonblock --conflict-exit-code 75 --no-fork $LOCK /bin/bash $LIVE/scripts/update-fabric-owned-edge.sh --repo-root $LIVE ;"* && "$raw" != *"} {"* ]]
}
no_conflicts(){
    local rc=0
    grep -Eq '^[[:space:]]*(EVERCRAFT_RELEASE_REF|EVERCRAFT_FABRIC_MANAGED_LOOPBACK_PORT|EVERCRAFT_FABRIC_MANAGED_EDGE_CREDENTIALS)[[:space:]]*=' "$ENV_FILE" || rc=$?
    [[ "$rc" == 1 ]]
}
cleanup(){
    local rc=$?
    trap - EXIT
    set +e
    if ((changed && !committed)); then
        echo "=== CONFIGURATION ROLLBACK UNDER SHARED LOCK ==="
        systemctl --user stop "$TIMER" "$WATCH" "$SERVICE"
        ((main_created)) && rm -f -- "$MAIN_DROP"
        ((watch_created)) && rm -f -- "$WATCH_DROP"
        systemctl --user daemon-reload
        if checkout "$LIVE" "$ORIGINAL"; then
            systemctl --user start "$SERVICE"
            echo "ORIGINAL_RESTART_EXIT_CODE=$?"
            systemctl --user start "$TIMER"
            echo "WATCHDOG_RESTORE_EXIT_CODE=$?"
        else
            echo "ORIGINAL_SOURCE_CHANGED_DURING_TRANSACTION=HOLD"
            echo "PRESERVED_SOURCE=$CHECKPOINT/original-source"
            echo "MANUAL_RECOVERY_REQUIRED=true"
        fi
        echo "STATE_ARCHIVE_RESTORED=false"
        echo "COMMISSIONING=HOLD"
        rc=1
    fi
    exec 9<&-
    exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "=== IMMUTABLE CANDIDATE PREFLIGHT ==="
gate "candidate exact clean pin" checkout "$TARGET" "$PIN"
gate "candidate contains approved main baseline" git -C "$TARGET" merge-base --is-ancestor "$BASE" "$PIN"
gate "existing updater lock wiring" updater_wired
gate "root-owned lock metadata" test "$(stat -c '%u:%g:%a:%h' "$LOCK")" = 0:0:644:1
gate "stable lock path" test "$(realpath -e "$LOCK")" = "$LOCK"
gate "root-owned lock parent" test "$(stat -c '%u:%g:%a' "${LOCK%/*}")" = 0:0:755
echo "This temporarily stops Local Organism and refreshes its private rollback archive."
echo "The existing public Fabric route remains unchanged."
read -r -p 'Type ACTIVATE to authorize the locked deployment: ' answer
[[ "$answer" == ACTIVATE ]]
exec 9<"$LOCK"
gate "exclusive shared release lock" flock -n -E 75 9
echo "=== LOCKED BASELINE ==="
gate "updater lock wiring still matches" updater_wired
gate "original organism active" systemctl --user is-active --quiet "$SERVICE"
gate "watchdog timer active" systemctl --user is-active --quiet "$TIMER"
gate "standalone Fabric active" systemctl is-active --quiet evercraft-fabric.service
gate "updater timer active" systemctl is-active --quiet evercraft-fabric-update.timer
ORIGINAL="$(git -C "$LIVE" rev-parse HEAD)"
gate "original checkout clean" checkout "$LIVE" "$ORIGINAL"
# The live checkout may be older than the candidate's approved main baseline,
# but may not include newer or divergent work that the candidate lacks.
if [[ "$ORIGINAL" != "$BASE" ]]; then
    gate "live release is ancestor of approved baseline" git -C "$TARGET" merge-base --is-ancestor "$ORIGINAL" "$BASE"
fi
gate "original working directory" test "$(prop "$SERVICE" WorkingDirectory)" = "$LIVE"
gate "original watchdog working directory" test "$(prop "$WATCH" WorkingDirectory)" = "$LIVE"
for unit in "$SERVICE" "$WATCH"; do
    gate "$unit has no preexisting drop-ins" test -z "$(prop "$unit" DropInPaths)"
    for hook in ExecCondition ExecStartPre ExecStartPost ExecStop ExecStopPost; do
        gate "$unit $hook absent" test -z "$(prop "$unit" "$hook")"
    done
done
main_argv="$(prop "$SERVICE" ExecStart)"
watch_argv="$(prop "$WATCH" ExecStart)"
[[ "$main_argv" == *"argv[]=$NODE $LIVE/systemia/compute/local-organism.mjs --root $STATE ;"* && "$main_argv" != *"} {"* ]] || { echo "HOLD | unexpected original organism command"; exit 2; }
[[ "$watch_argv" == *"argv[]=$NODE $LIVE/systemia/compute/local-organism-health-watch.mjs --root $STATE ;"* && "$watch_argv" != *"} {"* ]] || { echo "HOLD | unexpected original watchdog command"; exit 2; }
gate "main override absent" absent "$MAIN_DROP"
gate "watchdog override absent" absent "$WATCH_DROP"
gate "private env has no release override" no_conflicts
gate "stable managed port free" port_free
gate "candidate still clean" checkout "$TARGET" "$PIN"
gate "checkpoint directory private" test "$(stat -c '%u:%a' "$CUSTODY")" = "$(id -u):700"
gate "checkpoint directory not symlink" test ! -L "$CUSTODY"
gate "expected Node executable" test "$(readlink -f "/proc/$(prop "$SERVICE" MainPID)/exe")" = "$NODE"
python3 -I - "$STATE" "$ORIGINAL" <<'PY'
import datetime,json,os,sys,stat,hmac,http.client
from pathlib import Path
root=Path(sys.argv[1]); pin=sys.argv[2]
try:
    r=json.loads((root/'local-organism-receipt.json').read_text())
    w=json.loads((root/'health-watch.json').read_text())
    h=w.get('after',{}) if w.get('state')=='recovered' else w
    t=datetime.datetime.fromisoformat(w['observed_at'].replace('Z','+00:00'))
    age=(datetime.datetime.now(datetime.timezone.utc)-t).total_seconds()
    assert r.get('release_ref')==pin and r.get('zero_spend_capacity') is True
    assert w.get('state') in ('healthy','recovered') and 0<=age<=180
    assert h.get('release_current') is True and h.get('nodeseed_health',{}).get('ok') is True
    p=root/'.secrets/fabric-edge-credentials.json'
    st=p.lstat()
    assert stat.S_ISREG(st.st_mode) and st.st_uid==os.getuid() and stat.S_IMODE(st.st_mode)==0o600 and st.st_nlink==1
    profile=json.loads(p.read_text())
    c=http.client.HTTPConnection('127.0.0.1',8787,timeout=10)
    c.request('GET','/.well-known/openai-apps-challenge')
    resp=c.getresponse()
    assert resp.status==200 and hmac.compare_digest(resp.read(8192),profile['openai_challenge_token'].encode())
    c.close()
except Exception:
    print('LOCKED_ORIGINAL_HEALTH_OR_PROFILE=HOLD'); raise SystemExit(2)
print('LOCKED_ORIGINAL_HEALTH_OR_PROFILE=PASS')
PY
echo "ORIGINAL_RELEASE=$ORIGINAL"
echo "CANDIDATE_RELEASE=$PIN"
# Do not consume the last free disk blocks while archiving persistent state.
bytes="$(du -sb -- "$STATE" | cut -f1)"
available="$(df -B1 --output=avail "$STATE" | tail -1 | tr -d ' ')"
gate "conservative checkpoint disk reserve" test "$available" -ge "$((bytes + 268435456))"
CHECKPOINT="$(mktemp -d "$CUSTODY/locked-rollback.XXXXXXXX")"
for unit in "$SERVICE" "$WATCH" "$TIMER"; do systemctl --user cat "$unit" > "$CHECKPOINT/$unit"; done
cp -- "$ENV_FILE" "$CHECKPOINT/local-organism.env"
printf '%s\n' "$ORIGINAL" > "$CHECKPOINT/original-release.txt"
(
    cd "$CHECKPOINT"
    sha256sum "$SERVICE" "$WATCH" "$TIMER" local-organism.env original-release.txt > SHA256SUMS
)
echo "CHECKPOINT=$CHECKPOINT"
# Preserve a standalone, shallow Git object store, not a linked worktree or
# alternates reference into the mutable checkout. Do this before downtime.
SOURCE="$CHECKPOINT/original-source"
git -C "$CHECKPOINT" init -q original-source
git -C "$SOURCE" fetch --depth=1 --no-tags "$LIVE" "$ORIGINAL"
git -C "$SOURCE" checkout --detach -q FETCH_HEAD
gate "independent rollback source pin" checkout "$SOURCE" "$ORIGINAL"
gate "no external Git alternates" absent "$SOURCE/.git/objects/info/alternates"
git -C "$SOURCE" fsck --full --no-dangling
gate "original source unchanged after preservation" checkout "$LIVE" "$ORIGINAL"
echo "ROLLBACK_SOURCE_CUSTODY=PASS"
available="$(df -B1 --output=avail "$STATE" | tail -1 | tr -d ' ')"
gate "checkpoint disk reserve after source custody" test "$available" -ge "$((bytes + 268435456))"
echo "=== QUIESCE AND CHECKPOINT UNDER LOCK ==="
changed=1
systemctl --user stop "$TIMER" "$WATCH" "$SERVICE"
gate "original process stopped" test "$(prop "$SERVICE" MainPID)" = 0
gate "original source still exact" checkout "$LIVE" "$ORIGINAL"
gate "port still free" port_free
tar --one-file-system -C "${STATE%/*}" -czf "$CHECKPOINT/organism-state.tar.gz" "${STATE##*/}"
gzip -t "$CHECKPOINT/organism-state.tar.gz"
tar -tzf "$CHECKPOINT/organism-state.tar.gz" >/dev/null
tar -dzf "$CHECKPOINT/organism-state.tar.gz" -C "${STATE%/*}" >/dev/null
(
    cd "$CHECKPOINT"
    sha256sum organism-state.tar.gz > STATE-SHA256SUMS
    sha256sum -c --status SHA256SUMS
    sha256sum -c --status STATE-SHA256SUMS
)
echo "FRESH_STATE_CHECKPOINT=PASS"
mkdir -p "${MAIN_DROP%/*}" "${WATCH_DROP%/*}"
(
    set -o noclobber
    cat > "$MAIN_DROP" <<EOF
[Service]
WorkingDirectory=$TARGET
Environment=EVERCRAFT_RELEASE_REF=$PIN
Environment=EVERCRAFT_FABRIC_MANAGED_LOOPBACK_PORT=18787
Environment=EVERCRAFT_FABRIC_MANAGED_EDGE_CREDENTIALS=true
ExecStart=
ExecStart=$NODE $TARGET/systemia/compute/local-organism.mjs --root $STATE
EOF
)
main_created=1
(
    set -o noclobber
    cat > "$WATCH_DROP" <<EOF
[Service]
WorkingDirectory=$TARGET
Environment=EVERCRAFT_RELEASE_REF=$PIN
ExecStart=
ExecStart=$NODE $TARGET/systemia/compute/local-organism-health-watch.mjs --root $STATE
EOF
)
watch_created=1
systemctl --user daemon-reload
gate "paired organism binding" test "$(prop "$SERVICE" WorkingDirectory)" = "$TARGET"
gate "paired watchdog binding" test "$(prop "$WATCH" WorkingDirectory)" = "$TARGET"
threshold="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
systemctl --user start "$SERVICE"
admitted=0
for ((i=0;i<60;i++)); do
    if "$NODE" "$TARGET/systemia/compute/local-organism-release-admission.mjs" --expected-release "$PIN" --not-before "$threshold" > "$CHECKPOINT/candidate-admission.json"; then
        admitted=1; break
    fi
    sleep 5
done
gate "fresh candidate admission" test "$admitted" = 1
python3 -I - "$STATE" "$PIN" <<'PY'
import json,sys,hmac,http.client
from pathlib import Path
root=Path(sys.argv[1]); pin=sys.argv[2]
def request(port,route,method='GET',headers=None,body=None):
    c=http.client.HTTPConnection('127.0.0.1',port,timeout=10)
    try:
        c.request(method,route,body,headers or {})
        r=c.getresponse(); return r.status,r.read(1048576)
    finally: c.close()
try:
    r=json.loads((root/'local-organism-receipt.json').read_text())
    d=json.loads((root/'compute/control/yard/evercraft-fabric-local-resident.json').read_text())
    p=json.loads((root/'.secrets/fabric-edge-credentials.json').read_text())
    status,b=request(18787,'/health'); h=json.loads(b)
    oldstatus,old=request(8787,'/health')
    cs,challenge=request(18787,'/.well-known/openai-apps-challenge')
    checks={
        'release_matches':r.get('release_ref')==pin,
        'zero_spend_preserved':r.get('zero_spend_capacity') is True,
        'public_ingress_disabled':r.get('public_ingress') is False,
        'stable_origin':d['result']['local_url']=='http://127.0.0.1:18787',
        'deployment_ready':d.get('state')=='ready',
        'managed_healthy':status==200 and h.get('ok') is True,
        'managed_source_matches':h.get('source_release_ref')==pin,
        'instance_matches':h.get('instance_id')==d['result']['instance_id'],
        'receipt_matches':h.get('deployment_receipt_bound') is True and h.get('deployment_receipt_ref')==d['receipt']['receipt_hash'],
        'challenge_matches':cs==200 and hmac.compare_digest(challenge,p['openai_challenge_token'].encode()),
        'visual_ingest_ready':h.get('visual_desk_ingest_ready') is True,
        'standalone_healthy':oldstatus==200 and json.loads(old).get('ok') is True,
    }
    print(json.dumps(checks,indent=2)); assert all(checks.values())
    denied,_=request(18787,'/api/visuals/ingest','POST',{'Content-Type':'application/json'},'{}')
    accepted,response=request(18787,'/api/visuals/ingest','POST',{'Content-Type':'application/json','Authorization':'Bearer '+p['visual_ingest_token']},'{}')
    assert denied==401 and accepted==400 and json.loads(response).get('error')=='visual_transport_envelope_schema_invalid'
except Exception:
    print('MANAGED_FABRIC_LIVE_PROOF=HOLD'); raise SystemExit(2)
print('MANAGED_FABRIC_LIVE_PROOF=PASS')
print('CREDENTIAL_VALUES_DISCLOSED=false')
PY
EVERCRAFT_RELEASE_REF="$PIN" "$NODE" "$TARGET/systemia/compute/local-organism-health-watch.mjs" --root "$STATE" --observe-only > "$CHECKPOINT/candidate-watchdog.json"
python3 -I - "$CHECKPOINT/candidate-watchdog.json" <<'PY'
import json,sys
r=json.load(open(sys.argv[1]))
assert r.get('state')=='healthy' and r.get('release_current') is True and r.get('nodeseed_health',{}).get('ok') is True
print('WATCHDOG_RELEASE_ALIGNMENT=PASS')
PY
candidate_pid="$(prop "$SERVICE" MainPID)"
systemctl --user start "$WATCH"
python3 -I - "$STATE" "$PIN" <<'PY'
import datetime,json,sys
from pathlib import Path
r=json.loads((Path(sys.argv[1])/"health-watch.json").read_text())
age=(datetime.datetime.now(datetime.timezone.utc)-datetime.datetime.fromisoformat(r["observed_at"].replace("Z","+00:00"))).total_seconds()
assert r.get("state")=="healthy" and r.get("source_release_ref")==sys.argv[2] and r.get("release_current") is True and r.get("nodeseed_health",{}).get("ok") is True and 0<=age<=60
print("ACTUAL_WATCHDOG_UNIT=PASS")
PY
gate "watchdog did not replace admitted process" test "$(prop "$SERVICE" MainPID)" = "$candidate_pid"
systemctl --user start "$TIMER"
gate "watchdog timer restored" systemctl --user is-active --quiet "$TIMER"
gate "managed organism active" systemctl --user is-active --quiet "$SERVICE"
gate "standalone preserved" systemctl is-active --quiet evercraft-fabric.service
gate "original source unchanged under lock" checkout "$LIVE" "$ORIGINAL"
committed=1
echo "MANAGED_RESIDENT_ACTIVATED=true"
echo "STABLE_LOOPBACK_PORT=18787"
echo "PUBLIC_ROUTE_CHANGED=false"
echo "PUBLIC_CUTOVER_AUTHORIZED=false"
