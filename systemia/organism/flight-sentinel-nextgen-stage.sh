#!/usr/bin/env bash
# Flight Sentinel -> NextGen. ISOLATED, OFFLINE RESEARCH STAGING ONLY.
# Execute from a PINNED integration-PR checkout on NextGen WSL2.
# Never starts a scheduler, changes Systemia services, writes production
# source/state, accesses private ledgers, or touches aircraft/network I/O.
set -Eeuo pipefail
umask 077

PIN_AIRCRAFT="43e859908e220ef976ad36b6fadfe068e8b68ed3"
PIN_INFRA="19ac61a4cf2b247feb38a8f9d1c601153fa33abd"
REPO_URL="https://github.com/jgaethle10/forge-operator.git"
ROOT="$HOME/.local/share/evercraft/storage/engineering"
SELF_DIR="$(cd -- "$(dirname -- "$0")" && pwd -P)"
SOURCE_REPO="$(cd -- "$SELF_DIR/../.." && pwd -P)"

die(){ printf 'FLIGHT_SENTINEL_HOLD=%s\n' "$1" >&2; exit 1; }
if [[ $# -eq 1 && "$1" == "--help" ]]; then
  printf '%s\n' 'usage: bash systemia/organism/flight-sentinel-nextgen-stage.sh' \
    'Only stages pinned offline source and tests. Does not activate any resident.'
  exit 0
fi
[[ $# -eq 0 ]] || die "unsupported_arguments"
[[ -f "$SOURCE_REPO/registry/kaidance-flight-sentinel-continuity.v1.json" ]] || die "missing_integrator_contract"
[[ -f /proc/sys/kernel/osrelease ]] || die "linux_required"
grep -qi microsoft /proc/sys/kernel/osrelease || die "nextgen_wsl2_required"
for tool in git node python3 timeout; do
  command -v "$tool" >/dev/null 2>&1 || die "missing_tool"
done
node --version
python3 --version
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3,10) else 3)' || die "python_3_10_required"

mkdir -p -- "$ROOT"
[[ -d "$ROOT" && ! -L "$ROOT" ]] || die "unsafe_engineering_root"
STAGE="$(mktemp -d "$ROOT/flight-sentinel-nextgen.XXXXXXXX")"
printf 'FLIGHT_SENTINEL_STAGING=%s\n' "$STAGE"

fetch_pin(){
  local dest="$1" pin="$2"
  mkdir -p -- "$dest"
  git -C "$dest" init -q
  git -C "$dest" remote add origin "$REPO_URL"
  timeout 180s git -C "$dest" fetch --depth=1 --filter=blob:none --no-tags origin "$pin"
  [[ "$(git -C "$dest" rev-parse FETCH_HEAD)" == "$pin" ]] || die "pin_verification_failed"
  git -C "$dest" checkout -q --detach FETCH_HEAD
  [[ "$(git -C "$dest" rev-parse HEAD)" == "$pin" ]] || die "checkout_pin_mismatch"
}
printf 'FETCHING_PINNED_RESEARCH_SOURCES=TRUE\n'
fetch_pin "$STAGE/aircraft" "$PIN_AIRCRAFT"
fetch_pin "$STAGE/infrastructure" "$PIN_INFRA"

# Candidate is a COPY of draft integration, never an owner-resident checkout.
# Preserve all newer production code by avoiding any production installation.
mkdir -p "$STAGE/candidate"
cp -a -- "$SOURCE_REPO/." "$STAGE/candidate/"
for version in v0_3 v0_4 v0_5 v0_6; do
  from="$STAGE/aircraft/research/flight-sentinel/$version"
  into="$STAGE/candidate/research/flight-sentinel/$version"
  [[ -d "$from" && ! -e "$into" ]] || die "aircraft_source_missing_or_collision"
  mkdir -p "$(dirname "$into")"
  cp -a -- "$from" "$into"
done
for version in v0_1 v0_2; do
  from="$STAGE/infrastructure/research/flight-sentinel/infrastructure_guardian/$version"
  into="$STAGE/candidate/research/flight-sentinel/infrastructure_guardian/$version"
  [[ -d "$from" && ! -e "$into" ]] || die "infrastructure_source_missing_or_collision"
  mkdir -p "$(dirname "$into")"
  cp -a -- "$from" "$into"
done

# All tests operate on staged files and temporary fixtures.
printf 'OFFLINE_NODE_REGRESSIONS=START\n'
(
  cd "$STAGE/candidate"
  node --test \
    tests/kaidance-flight-sentinel-continuity.test.mjs \
    tests/kaidance-company-heartbeat.test.mjs \
    tests/kaidance-rd-continuity.test.mjs \
    tests/aiw-evidence-watch.test.mjs
  cd research/flight-sentinel/v0_6
  python3 -m unittest -v test_recovery_reference
  cd ../infrastructure_guardian/v0_2
  python3 -m unittest -v test_dependency_lab
)
printf 'OFFLINE_NODE_REGRESSIONS=PASS\n'

(
  cd "$STAGE/candidate"
  node --input-type=module - "$STAGE/candidate" <<'JS'
import {inspectFlightSentinelContinuity} from './systemia/organism/kaidance-flight-sentinel-continuity.mjs';
const report=inspectFlightSentinelContinuity({root:process.argv[2]});
const statuses=report.projects?.map(p=>p.source_status)||[];
if(report.tracked_projects!==2||
   statuses.length!==2||
   !statuses.every(s=>s==='source_present_not_runtime_verified')||
   report.worker_dispatched!==false||
   report.research_execution_verified!==false||
   report.systemia_mission_admission_verified!==false||
   report.review_candidates?.length!==2){
  console.error('FLIGHT_SENTINEL_HOLD=source_observer_invalid');
  process.exit(3);
}
console.log('TWO_RESEARCH_TRACKS_PRESENT=TRUE');
console.log('SYSTEMIA_MISSION_ADMISSION_VERIFIED=FALSE');
console.log('RESEARCH_EXECUTION_VERIFIED=FALSE');
JS
)

# Never inspect service environment because it can contain private secrets.
if command -v systemctl >/dev/null 2>&1; then
  printf '%s\n' '=== EXISTING SYSTEMIA SERVICE (READ ONLY) ==='
  systemctl --user show evercraft-systemia-core.service \
    -p LoadState -p ActiveState -p SubState -p MainPID 2>/dev/null || true
fi
printf 'RELEASE_SOURCE_SHA=%s\n' "$(git -C "$SOURCE_REPO" rev-parse HEAD 2>/dev/null || echo unverified)"
printf 'AIRCRAFT_SOURCE_SHA=%s\n' "$PIN_AIRCRAFT"
printf 'INFRA_SOURCE_SHA=%s\n' "$PIN_INFRA"
printf 'CANDIDATE=%s\n' "$STAGE/candidate"
printf '%s\n' 'PRODUCTION_MODIFIED=FALSE' 'SERVICES_RESTARTED=FALSE' \
 'NEW_SCHEDULER_CREATED=FALSE' 'KAIDANCE_LIVE_ACTIVATION=FALSE'
