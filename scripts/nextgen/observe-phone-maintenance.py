#!/usr/bin/env python3
"""Private host observation for the exact phone-canary maintenance release.
No service operations, policy writes, credential reads or activation authority.
Do not use as the full portfolio release gate.
"""
import datetime as dt
import json
import sys
from pathlib import Path

SCHEMA = "evercraft.systemia.resident-supervisor-health.v1"
SENTINEL = "portfolio-sentinel"
COMPANY = "kaidance-company-heartbeat"
def require(condition, code):
    if not condition:
        raise ValueError(code)

def age_seconds(value, now):
    return (now-dt.datetime.fromisoformat(value.replace("Z","+00:00"))).total_seconds()

def assess(core, sentinel, company, latest, worker, now):
    require(core.get("schema")==SCHEMA and core.get("running") is True,"core_not_running")
    require(0 <= age_seconds(core["observed_at"],now) <= 120,"core_stale")
    rows=core["services"]
    keys=[r["service_key"] for r in rows]
    require(len(keys)>0 and len(set(keys))==len(keys)==core["service_count"],"core_inventory_invalid")
    failed=sorted(r["service_key"] for r in rows if r["status"]=="failed")
    held=sorted(r["service_key"] for r in rows if r["status"]=="held")
    require(core["failed_count"]==len(failed) and core["held_count"]==len(held),"core_count_mismatch")
    require(not held and all(k==SENTINEL for k in failed),"unexpected_core_failure_or_hold")
    if failed:
        require(sentinel.get("schema")=="evercraft.portfolio-sentinel.cycle.v1","sentinel_report_invalid")
        require(0 <= age_seconds(sentinel["observed_at"],now) <= 900,"sentinel_report_stale")
        blocking=sentinel["summary"]["blocking_findings"]
        require(type(blocking) is int and blocking>0,"sentinel_failure_not_explained")
        require(sum(r.get("severity") in ("high","critical") for r in sentinel["findings"])==blocking,"sentinel_count_mismatch")
    c=[r for r in rows if r["service_key"]==COMPANY]
    require(len(c)==1 and c[0]["status"] in ("running","healthy","idle"),"company_lane_unavailable")
    tick=company["tick"]
    require(type(tick) is int and tick>0 and latest["tick"]==tick,"committed_tick_mismatch")
    require(0 <= now.timestamp()-tick*300 <= 900,"company_tick_stale")
    require(worker.get("schema")=="evercraft.node002.persistent-outbound-worker-status.v1" and
            worker.get("node_id")=="evercraft-node002-nextgen" and
            worker.get("ready") is True and worker.get("state")=="registered" and
            worker.get("last_error_code") is None and
            worker.get("command_policy")=="content-hash-only" and
            worker.get("workload_allowlist")==["systemia.content-hash.v1"] and
            all(worker.get(k) is True for k in ("no_remote_exec","no_remote_fs","no_service_lifecycle")),
            "worker_not_ready_or_scope_changed")
    require(0 <= age_seconds(worker["observed_at"],now)<=20 and
            0 <= age_seconds(worker["last_successful_poll_at"],now)<=35,"worker_poll_stale")
    return {"service_keys":sorted(keys),"failed":failed,"held":held,"tick":tick,
            "portfolio_release_health_waived":False,"activation_authorized":False}

def compare(before, after):
    require(before["service_keys"]==after["service_keys"],"service_inventory_changed")
    require(set(after["failed"])<=set(before["failed"]),"new_core_failure")
    require(not after["held"],"new_core_hold")
    require(after["tick"]>before["tick"],"no_new_committed_tick")
    return {"state":"maintenance_continuity_observed","activation_authorized":False,
            "execution_authorized":False,"portfolio_release_health_waived":False,
            "before_tick":before["tick"],"after_tick":after["tick"]}

def read(path):
    return json.loads(path.read_text())

def main():
    if len(sys.argv) not in (2,3):
        raise ValueError("usage: observe-phone-maintenance.py COMPANY_OUT_DIR [PRIVATE_BASELINE_JSON]")
    root=Path.home()/".local/state/evercraft/organism"
    core=root/"compute/services/systemia-core"
    company=Path(sys.argv[1])
    require(company.is_absolute() and company.name=="kaidance-company-heartbeat" and
            company.resolve()==company and company.is_relative_to(root),"company_path_invalid")
    require(not (Path.home()/".config/evercraft/phone-bridge-canary.json").exists(),"phone_policy_must_be_off")
    require(not (Path.home()/".config/evercraft/phone-bridge-canary.json").is_symlink(),"phone_policy_must_be_off")
    seed=read(root/"compute/nodeseed-receipt.json")
    require(seed["node_id"]=="evercraft-node002-nextgen","wrong_node")
    health=read(core/"supervisor/health.json")
    sentinel=read(core/"workspace/portfolio-sentinel/latest.json") if health["failed_count"] else {}
    evidence=assess(health,sentinel,read(company/"state.json"),read(company/"latest.json"),
                    read(root/"outbound-worker/status.json"),dt.datetime.now(dt.timezone.utc))
    if len(sys.argv)==3:
        evidence=compare(read(Path(sys.argv[2])),evidence)
    print(json.dumps(evidence))

if __name__=="__main__":
    try:
        main()
    except (ValueError,KeyError,TypeError,OSError) as e:
        # Never expose input data or private paths.
        print(json.dumps({"state":"hold","reason":"maintenance_observation_failed",
                          "activation_authorized":False}))
        sys.exit(2)
