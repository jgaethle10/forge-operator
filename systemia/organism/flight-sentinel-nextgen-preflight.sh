#!/usr/bin/env bash
# Evercraft Flight Sentinel -> Kaidance / NextGen, PRE-DEPLOYMENT ONLY.
# Run from a SHA-pinned checkout of the current-mainline integration review PR.
# No service restarts, no new scheduler, no deployment, no private export reads,
# no aircraft/network I/O, no source modifications, no branch switching.
set -Eeuo pipefail
umask 077

if [[ "$#" == 1 && "$1" == "--help" ]]; then
  printf '%s\n' "Flight Sentinel NextGen staging preflight, read-only live inspection." \
    "Run: bash systemia/organism/flight-sentinel-nextgen-preflight.sh" \
    "Do not call this a production deployment."
  exit 0
fi
[[ "$#" -eq 0 ]] || { echo "PREFLIGHT_HOLD=unsupported_argument" >&2; exit 2; }
for bin in git node python3 systemctl; do
  command -v "$bin" >/dev/null 2>&1 || {
    echo "PREFLIGHT_HOLD=missing_dependency" >&2; exit 2;
  }
done
[[ -f /proc/sys/kernel/osrelease ]] &&
  grep -qi microsoft /proc/sys/kernel/osrelease || {
    echo "PREFLIGHT_HOLD=NextGen_WSL2_required" >&2;exit 2;
  }

SELF="$(cd "$(dirname "$0")" && pwd -P)"
SOURCE="$(cd "$SELF/../.." && pwd -P)"
INSTALL="$HOME/.local/share/evercraft/forge-operator"
STATE="$HOME/.local/state/evercraft/organism"
EVIDENCE_ROOT="$HOME/.local/share/evercraft/storage/engineering"

[[ -d "$SOURCE/.git" && -f "$SOURCE/registry/kaidance-flight-sentinel-continuity.v1.json" ]] || {
 echo "PREFLIGHT_HOLD=unverified_integration_checkout" >&2; exit 2;
}
[[ "$SOURCE" != "$INSTALL" ]] || { echo "PREFLIGHT_HOLD=production_checkout_refused" >&2; exit 2; }
mkdir -p "$EVIDENCE_ROOT"
[[ ! -L "$EVIDENCE_ROOT" ]] || { echo "PREFLIGHT_HOLD=engineering_root_symlink" >&2;exit 2; }
REPORT="$(mktemp -d "$EVIDENCE_ROOT/flight-sentinel-nextgen-preflight.XXXXXXXX")"
echo "=== READ ONLY NEXTGEN FLIGHT SENTINEL PREFLIGHT ==="
echo "CANDIDATE_SHA=$(git -C "$SOURCE" rev-parse HEAD)"
echo "PREFLIGHT_REPORT_DIR=$REPORT"

# Do not expose environment variables or resident secrets. Only these
# particular approved fields may leave the owner machine.
python3 - "$STATE" "$INSTALL" "$SOURCE" "$REPORT" <<'PY'
import json
import subprocess
import sys
from pathlib import Path
state, install, candidate, report_dir = map(Path, sys.argv[1:])
def load(file):
    try:
        if file.is_symlink() or not file.is_file() or file.stat().st_size > 1000000:
            return None
        return json.loads(file.read_text())
    except (OSError, ValueError, TypeError):
        return None
def gitsha(repo):
    if not repo.is_dir(): return None
    try:
        return subprocess.run(["git","-C",str(repo),"rev-parse","HEAD"],
                              capture_output=True,text=True,timeout=5,
                              check=True).stdout.strip()
    except (OSError, subprocess.SubprocessError): return None
def gitdirty(repo):
    try:
        s=subprocess.run(["git","-C",str(repo),"status","--porcelain=v1",
                          "--untracked-files=no"],capture_output=True,text=True,
                         timeout=8,check=True).stdout
        return bool(s.strip())
    except (OSError,subprocess.SubprocessError): return None
def reg(repo):
    j=load(repo/"systemia/core/resident-services.json")
    if not isinstance(j,dict):return None
    return {s.get("service_key"):s for s in j.get("services",[])
            if isinstance(s,dict) and isinstance(s.get("service_key"),str)}
health=load(state/"compute/services/systemia-core/supervisor/health.json")
organism=load(state/"local-organism-receipt.json")
installed=reg(install)
proposed=reg(candidate)
installed_keys=set(installed or {})
candidate_keys=set(proposed or {})
added_service_keys=sorted(candidate_keys-installed_keys)
removed_service_keys=sorted(installed_keys-candidate_keys)
new_nonoptional_keys=sorted(
    key for key in added_service_keys
    if proposed[key].get("optional_when_unconfigured") is not True
)
company="kaidance-company-heartbeat"
publisher="kaidance-mission-publisher"
state_rows=health.get("services",[]) if isinstance(health,dict) else []
state_rows=[r for r in state_rows if isinstance(r,dict)]
# The historical public-demand document cycle has 371 observed scheduler
# runs on NextGen. Its removal must never be mistaken for a clean handoff.
sys.path.insert(0,str(candidate/"systemia/organism"))
from flight_sentinel_service_migration import summarize_removal_history
removal_risk=summarize_removal_history(removed_service_keys,state_rows)
active_company=[r for r in state_rows if r.get("service_key")==company]
active_publisher=[r for r in state_rows if r.get("service_key")==publisher]
candidate_company=proposed.get(company) if proposed else None
candidate_valid=(
    isinstance(candidate_company,dict) and
    candidate_company.get("cadence_seconds")==300 and
    candidate_company.get("optional_when_unconfigured") is True and
    candidate_company.get("mode")=="cycle" and
    candidate_company.get("env_args",{}).get("--out")=="SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR"
)
report={
  "schema":"evercraft.flight-sentinel.nextgen-preflight.v1",
  "installed_sha":gitsha(install),
  "installed_tracked_modifications_present":gitdirty(install),
  "candidate_sha":gitsha(candidate),
  "installed_registry_count":len(installed) if installed is not None else None,
  "candidate_registry_count":len(proposed) if proposed is not None else None,
  "candidate_added_service_count":len(added_service_keys),
  "candidate_removed_service_count":len(removed_service_keys),
  "candidate_removed_service_keys":removed_service_keys,
  "candidate_new_nonoptional_service_keys":new_nonoptional_keys,
  "service_registry_migration_review_required":bool(
       removed_service_keys or new_nonoptional_keys),
  "removed_service_continuity":removal_risk,
  "legacy_removed_service_requires_owner_decision":bool(removed_service_keys),
  "installed_company_registered":bool(installed and company in installed),
  "candidate_company_registration_valid":bool(candidate_valid),
  "nested_supervisor_present":isinstance(health,dict),
  "nested_supervisor_running":health.get("running") is True if isinstance(health,dict) else False,
  "nested_company_service_rows":len(active_company),
  "nested_publisher_service_rows":len(active_publisher),
  "organism_receipt_present":isinstance(organism,dict),
  "source_observer_present":(candidate/"systemia/organism/kaidance-flight-sentinel-continuity.mjs").is_file(),
  "research_registry_present":(candidate/"registry/kaidance-flight-sentinel-continuity.v1.json").is_file(),
  "resident_release_approved":False,
  "systemia_private_mission_admission_verified":False,
  "three_live_300s_company_receipts_verified":False,
  "no_production_changes_made":True,
  "no_services_restarted":True,
  "no_new_timers_created":True
}
dest=report_dir/"readback.json"
dest.write_text(json.dumps(report,indent=2)+"\n")
dest.chmod(0o600)
for key,value in report.items():
    print(f"{key.upper()}={value}")
if not candidate_valid or not report["source_observer_present"] or not report["research_registry_present"]:
    print("PREFLIGHT_HOLD=invalid_candidate_registration",file=sys.stderr)
    sys.exit(3)
PY

(
cd "$SOURCE"
echo "=== SOURCE CONTINUITY TESTS ==="
node --test tests/kaidance-flight-sentinel-continuity.test.mjs \
            tests/kaidance-company-heartbeat.test.mjs \
            tests/kaidance-rd-continuity.test.mjs \
            tests/aiw-evidence-watch.test.mjs \
            tests/kaidance-gems-research-continuity.test.mjs \
            tests/flight-sentinel-unified-source-proof.test.mjs
echo "=== SOURCE REGISTRY OBSERVATION ==="
node --input-type=module - "$SOURCE" <<'JS'
import {inspectFlightSentinelContinuity} from './systemia/organism/kaidance-flight-sentinel-continuity.mjs';
const report=inspectFlightSentinelContinuity({root:process.argv[2]});
const known=new Set(['source_present_not_runtime_verified']);
if(report.tracked_projects!==2 || report.review_candidates?.length!==2 ||
  !report.projects.every(p=>known.has(p.source_status)) ||
  report.systemia_mission_admission_verified!==false ||
  report.research_execution_verified!==false ||
  report.worker_dispatched!==false ||
  report.new_scheduler_created!==false)throw Error("source_observer_invalid");
console.log("TWO_SOURCE_REVIEW_CANDIDATES=TRUE");
console.log("PROJECT_STATES="+report.projects.map(p=>p.project_key+":"+p.source_status).join(","));
console.log("PRIVATE_SYSTEMIA_ADMISSION=UNVERIFIED");
console.log("SOURCE_CHECK_IS_NOT_RESEARCH_EXECUTION=TRUE");
JS
)
echo "=== INDEPENDENT SYNTHETIC RESEARCH TESTS ==="
(
  cd "$SOURCE/research/flight-sentinel/v0_6"
  python3 -m unittest -q test_recovery_reference
  cd "$SOURCE/research/flight-sentinel/infrastructure_guardian/v0_1"
  python3 -m unittest -q test_infrastructure
  cd "$SOURCE/research/flight-sentinel/infrastructure_guardian/v0_2"
  python3 -m unittest -q test_dependency_lab
)
echo "SYNTHETIC_RESEARCH_REGRESSIONS=PASS"
echo "=== REMOVED SERVICE MIGRATION REGRESSIONS ==="
(
  cd "$SOURCE"
  python3 -m unittest -q tests/test_flight_sentinel_service_migration.py
)
echo "REMOVED_SERVICE_CONTINUITY_TESTS=PASS"
echo "NEXTGEN_PREFLIGHT=PASS"
echo "LIVE_DEPLOYMENT=NOT_PERFORMED"
echo "LIVE_RELEASE_GATE=HOLD_PENDING_SERVICE_REGISTRY_MIGRATION_AND_OWNER_APPROVAL"
echo "PRODUCTION_MODIFIED=FALSE"
echo "SERVICES_RESTARTED=FALSE"
echo "NEW_SCHEDULER_CREATED=FALSE"
