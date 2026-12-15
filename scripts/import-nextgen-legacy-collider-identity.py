#!/usr/bin/env python3
"""Recover historical mission identities into private evidence custody, not admission."""
import argparse
import collections
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile

PIN = "dd07e71c995f107b50df61ff4d110126e1bb3fc2"
SCHEMA = "evercraft.systemia.historical-estate-identity-snapshot.v1"
LIMIT = 512_000
FILE_LIMIT = 50_000
JSON_LIMIT = 6_000
EXCLUDE = {".git", ".secrets", "secrets", "credentials", "vault", "node_modules",
           "commissioning", "backups", "backup", "cache", "downloads", "archives",
           "collider-recovery", "fixtures", "test", "tests"}

def sha(data):
    return hashlib.sha256(data).hexdigest()

def require(ok, label):
    if not ok:
        raise SystemExit("HOLD | " + label)

def ident(value):
    return isinstance(value, str) and 0 < len(value) <= 240 and not any(ord(c) < 32 for c in value)

def validate(raw):
    require(0 < len(raw) <= LIMIT, "historical packet size")
    obj = json.loads(raw)
    require(isinstance(obj, dict) and obj.get("schema") == SCHEMA and
            obj.get("source") == "base44_legacy_mission_ledger_and_standing_program" and
            obj.get("complete_current_estate") is False, "historical packet scope")
    rows, programs = obj.get("mission_records"), obj.get("standing_programs")
    require(isinstance(rows, list) and isinstance(programs, list) and
            0 < len(rows) <= 2000 and len(programs) <= 2000, "historical packet rows")
    counts = obj.get("source_counts")
    require(counts == {"mission_records": len(rows), "standing_programs": len(programs)},
            "source count mismatch")
    require(all(isinstance(r, dict) and ident(r.get("mission_key")) and
                ident(r.get("id")) and ident(r.get("status")) for r in rows),
            "historical mission identity missing")
    require(all(isinstance(r, dict) and ident(r.get("program_key")) and
                ident(r.get("mission_key")) and ident(r.get("id")) and ident(r.get("status"))
                for r in programs), "historical program identity missing")
    require(len({r["id"] for r in rows}) == len(rows) and
            len({r["id"] for r in programs}) == len(programs),
            "duplicate source row identity")
    return obj

def reconcile(obj, workflow, goals, plans):
    hist, progs = collections.defaultdict(list), collections.defaultdict(list)
    for r in obj["mission_records"]:
        hist[r["mission_key"]].append(r)
    for r in obj["standing_programs"]:
        progs[r["mission_key"]].append(r)
    keys = sorted(set(hist) | set(progs) | set(workflow) | set(goals) | set(plans))
    rows = []
    for key in keys:
        source_rows = hist.get(key, [])
        statuses = sorted({r["status"] for r in source_rows})
        rows.append({"mission_key":key,
                     "historical_record_ids":[r["id"] for r in source_rows],
                     "historical_statuses":statuses,
                     "historical_program_keys":sorted({r["program_key"] for r in progs.get(key, [])}),
                     "source_workflow_refs":workflow.get(key, []),
                     "goal_checkpoint_candidates":goals.get(key, []),
                     "original_plan_candidates":plans.get(key, []),
                     "review_status":("historical_duplicate_review_required" if len(source_rows)>1
                                      else "discovered_admission_unverified"),
                     "conflicting_historical_status":len(statuses)>1,
                     "retirement_verified":False, "execution_authorized":False})
    return {"schema":"evercraft.systemia.historical-estate-discovery-review.v1",
            "historical_records":len(obj["mission_records"]),
            "historical_unique_mission_keys":len(hist),
            "standing_programs":len(obj["standing_programs"]),
            "duplicate_mission_keys":sum(len(v)>1 for v in hist.values()),
            "conflicting_status_keys":sum(len({r["status"] for r in v})>1 for v in hist.values()),
            "programs_without_historical_mission":sum(r["mission_key"] not in hist for r in obj["standing_programs"]),
            "source_workflow_mission_keys":len(workflow),
            "historical_exact_workflow_matches":len(set(hist)&set(workflow)),
            "historical_exact_goal_matches":len(set(hist)&set(goals)),
            "historical_exact_plan_matches":len(set(hist)&set(plans)),
            "source_workflow_only_keys":len(set(workflow)-set(hist)),
            "discovered_candidate_keys":len(rows),
            "rows":rows, "coverage_verified":False, "authoritative_roster":False,
            "execution_authorized":False, "new_scheduler_created":False}

def command(*args):
    return subprocess.check_output(args, text=True, timeout=20).strip()

def private_dir(p):
    s = p.lstat()
    require(p.resolve(strict=True)==p and stat.S_ISDIR(s.st_mode) and
            s.st_uid==os.getuid() and stat.S_IMODE(s.st_mode)&0o077==0,
            "owner-private directory required")

def read_object(p):
    if p.resolve(strict=True)!=p:
        return None
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    try:
        s=os.fstat(fd)
        if not stat.S_ISREG(s.st_mode) or s.st_uid!=os.getuid() or not 0<s.st_size<=2_000_000:
            return None
        with os.fdopen(os.dup(fd),"rb") as f:
            data=f.read(2_000_001)
        after=os.fstat(fd)
        if len(data)!=s.st_size or after.st_mtime_ns!=s.st_mtime_ns:
            return None
        obj=json.loads(data)
        return obj if isinstance(obj,dict) else None
    finally:
        os.close(fd)

WORKFLOW_SCHEMAS = {"evercraft.systemia.workflow-manifest.v1", "evercraft.systemia.workflow.v1"}

def collect_workflows(release):
    result=collections.defaultdict(list)
    files=subprocess.check_output(["git","-C",str(release),"ls-files","-z"],timeout=20).split(b"\0")
    selected=[]
    for raw in files:
        if not raw:
            continue
        rel=os.fsdecode(raw)
        p=Path(rel)
        if p.is_absolute() or ".." in p.parts or set(p.parts)&EXCLUDE:
            continue
        if rel.endswith(".workflow.json") and rel.startswith("systemia/"):
            selected.append(rel)
    require(len(selected)<=5000,"source manifest scan bound exceeded")
    failed=unsupported=unbound=0
    schema_counts=collections.Counter()
    for rel in sorted(selected):
        try:
            obj=read_object(release/rel)
            if not obj:
                failed+=1
                continue
            schema=obj.get("schema")
            if schema not in WORKFLOW_SCHEMAS:
                unsupported+=1
                continue
            schema_counts[schema]+=1
            if ident(obj.get("mission_key")):
                result[obj["mission_key"]].append(rel)
            else:
                unbound+=1
        except (OSError,ValueError,UnicodeError,TypeError):
            failed+=1
    registry=read_object(release/"systemia/core/resident-services.json")
    require(isinstance(registry,dict) and registry.get("schema")=="evercraft.systemia.resident-supervisor-config.v1" and isinstance(registry.get("services"),list),"resident source registry schema")
    resident=registry["services"]
    require(len(resident)<=500,"resident source registry bound")
    mapped={rel:key for key,refs in result.items() for rel in refs}
    keys=set()
    resident_bound=0
    resident_unbound=0
    for svc in resident:
        require(isinstance(svc,dict) and ident(svc.get("service_key")) and svc["service_key"] not in keys,"duplicate or invalid resident service")
        keys.add(svc["service_key"])
        manifest=svc.get("manifest")
        require(isinstance(manifest,str) and manifest in selected,"resident manifest not tracked within source scan")
        if manifest in mapped:
            resident_bound+=1
        else:
            resident_unbound+=1
    return dict(result),{"workflow_files_examined":len(selected),"workflow_files_unreadable":failed,
        "workflow_schema_unsupported":unsupported,"workflow_without_mission_key":unbound,
        "workflow_schema_counts":dict(schema_counts),"resident_source_services":len(resident),
        "resident_services_with_explicit_mission_key":resident_bound,
        "resident_services_without_recognized_mission_key":resident_unbound,
        "resident_execution_verified":False}

def collect_local(state):
    goals,plans=collections.defaultdict(list),collections.defaultdict(list)
    scanned=examined=failed=0
    truncated=False
    for root in (state/"systemia-authority",state/"organism"):
        if not root.is_dir() or root.resolve()!=root:
            continue
        for directory,dirs,files in os.walk(root,followlinks=False):
            folder=Path(directory)
            dirs[:]=sorted(d for d in dirs if d not in EXCLUDE and not d.startswith(".") and
                           not (folder/d).is_symlink() and len((folder/d).relative_to(root).parts)<=16)
            for name in sorted(files):
                scanned+=1
                if scanned>FILE_LIMIT or examined>=JSON_LIMIT:
                    truncated=True
                    break
                lower=name.lower()
                if not lower.endswith(".json"):
                    continue
                # Read candidate state envelopes only; no credentials, prose or raw ledgers.
                if not (any(x in lower for x in ("goal","mission","admission","state","plan")) or
                        (len(lower)==69 and all(c in "0123456789abcdef" for c in lower[:-5]))):
                    continue
                examined+=1
                p=folder/name
                try:
                    obj=read_object(p)
                    if not obj:
                        continue
                    rel=str(p.relative_to(state))
                    if obj.get("schema")=="evercraft.goal.state.v1" and ident(obj.get("mission_key")):
                        goals[obj["mission_key"]].append(rel)
                    elif obj.get("schema")=="evercraft.systemia.control-plane-plan.v1":
                        receipt=obj.get("receipt")
                        if isinstance(receipt,dict) and ident(receipt.get("mission_key")):
                            plans[receipt["mission_key"]].append(rel)
                except (OSError,ValueError,UnicodeError):
                    failed+=1
            if truncated:
                break
        if truncated:
            break
    return dict(goals),dict(plans),{"files_seen":scanned,"json_examined":examined,
                                    "unreadable":failed,"truncated":truncated}

def persist(root,prefix,data):
    target=root/(prefix+"-"+sha(data)+".json")
    fd,temp=tempfile.mkstemp(prefix=".custody-",dir=root)
    try:
        with os.fdopen(fd,"wb") as f:
            f.write(data); f.flush(); os.fsync(f.fileno())
        try:
            os.link(temp,target,follow_symlinks=False)
        except FileExistsError:
            pass
        s=target.lstat()
        require(stat.S_ISREG(s.st_mode) and s.st_uid==os.getuid() and
                stat.S_IMODE(s.st_mode)==0o600 and s.st_size==len(data),
                "existing custody target unsafe")
        fd2=os.open(target,os.O_RDONLY|os.O_NOFOLLOW)
        with os.fdopen(fd2,"rb") as f:
            require(f.read(len(data)+1)==data,"existing custody bytes differ")
    finally:
        os.unlink(temp)
    require(target.stat().st_nlink==1,"custody link count")
    dfd=os.open(root,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        os.fsync(dfd)
    finally:
        os.close(dfd)
    return target

def self_test():
    obj={"schema":SCHEMA,"source":"base44_legacy_mission_ledger_and_standing_program",
         "complete_current_estate":False,"source_counts":{"mission_records":3,"standing_programs":1},
         "mission_records":[{"id":"a","mission_key":"same","status":"active"},
                            {"id":"b","mission_key":"same","status":"superseded"},
                            {"id":"c","mission_key":"other","status":"completed"}],
         "standing_programs":[{"id":"p","program_key":"p","mission_key":"same","status":"active"}]}
    checked=validate(json.dumps(obj).encode())
    review=reconcile(checked,{"same":["source"],"new":["source2"]},{"other":["goal"]},{})
    assert review["historical_unique_mission_keys"]==2 and review["duplicate_mission_keys"]==1
    assert review["conflicting_status_keys"]==1 and review["historical_exact_workflow_matches"]==1
    assert review["historical_exact_goal_matches"]==1 and review["discovered_candidate_keys"]==3
    assert not review["coverage_verified"] and not review["execution_authorized"]
    assert all(not r["retirement_verified"] for r in review["rows"])
    with tempfile.TemporaryDirectory() as d:
        root=Path(d)
        p=persist(root,"fixture",b"{}")
        assert persist(root,"fixture",b"{}")==p and p.read_bytes()==b"{}"
    obj["mission_records"][1]["id"]="a"
    try:
        validate(json.dumps(obj).encode())
    except SystemExit:
        pass
    else:
        raise AssertionError("duplicate record ID accepted")
    with tempfile.TemporaryDirectory() as d:
        root=Path(d)
        subprocess.run(["git","init","-q",str(root)],check=True)
        (root/"systemia/core").mkdir(parents=True)
        manifests=[
            ("one","evercraft.systemia.workflow-manifest.v1","mission-one"),
            ("two","evercraft.systemia.workflow.v1","mission-two"),
            ("three","evercraft.systemia.workflow-manifest.v1",None),
            ("four","unrecognized.schema","false-match"),
        ]
        for name,schema,key in manifests:
            obj={"schema":schema}
            if key is not None:
                obj["mission_key"]=key
            (root/("systemia/"+name+".workflow.json")).write_text(json.dumps(obj))
        (root/"systemia/core/resident-services.json").write_text(json.dumps({
            "schema":"evercraft.systemia.resident-supervisor-config.v1",
            "services":[{"service_key":name,"manifest":"systemia/"+name+".workflow.json"}
                        for name,_,_ in manifests]}))
        subprocess.run(["git","-C",str(root),"add","systemia"],check=True)
        result,summary=collect_workflows(root)
        assert set(result)=={"mission-one","mission-two"}
        assert summary["workflow_schema_unsupported"]==1
        assert summary["workflow_without_mission_key"]==1
        assert summary["resident_source_services"]==4
        assert summary["resident_services_with_explicit_mission_key"]==2
        assert summary["resident_services_without_recognized_mission_key"]==2
        assert summary["resident_execution_verified"] is False
    print("HISTORICAL_IMPORT_SELF_TEST=PASS")

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--self-test",action="store_true")
    ap.add_argument("--expected-sha256")
    args=ap.parse_args()
    if args.self_test:
        self_test();return
    os.umask(0o077)
    require(command("hostname","-s")=="NextGen","owner host")
    require(os.getuid()!=0,"owner user only")
    state=Path.home()/".local/state/evercraft"
    release=Path.home()/".local/share/evercraft/releases/forge-operator"/PIN
    service="evercraft-local-organism.service"
    pid=int(command("systemctl","--user","show",service,"-p","MainPID","--value"))
    require(pid>1 and Path(os.readlink(f"/proc/{pid}/cwd"))==release,"active pinned release")
    require(command("git","-C",str(release),"rev-parse","HEAD")==PIN and
            command("git","-C",str(release),"status","--porcelain")=="","clean active source")
    raw=sys.stdin.buffer.read(LIMIT+1)
    require(sha(raw)==args.expected_sha256,"historical transfer digest mismatch")
    obj=validate(raw)
    workflow,wscan=collect_workflows(release)
    goals,plans,lscan=collect_local(state)
    review=reconcile(obj,workflow,goals,plans)
    require(int(command("systemctl","--user","show",service,"-p","MainPID","--value"))==pid,
            "resident changed during collection")
    authority=state/"systemia-authority"
    private_dir(authority)
    root=authority/"collider-recovery"
    try:
        root.mkdir(mode=0o700)
    except FileExistsError:
        pass
    private_dir(root)
    source=persist(root,"historical-identity",raw)
    review.update({"source_sha256":sha(raw),"source_release":PIN,
                   "observed_at":dt.datetime.now(dt.timezone.utc).isoformat(),
                   "workflow_scan":wscan,"local_scan":lscan})
    report=persist(root,"discovery-review",json.dumps(review,separators=(",",":"),ensure_ascii=True).encode())
    summary={k:v for k,v in review.items() if k!="rows"}
    summary.update({"private_source":str(source),"private_review":str(report),
                    "production_service_modified":False,"authority_grants_created":False})
    print(json.dumps(summary,indent=2))
    print("HISTORICAL_ESTATE_CUSTODY=PASS")
if __name__=="__main__":
    main()
