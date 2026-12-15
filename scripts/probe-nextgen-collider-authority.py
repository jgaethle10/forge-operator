#!/usr/bin/env python3
"""Owner-local read-only discovery. No new roster, grant, checkpoint or worker."""
import datetime as dt
import hashlib
import json
import os
import re
import stat
import subprocess
from pathlib import Path

PIN = "dd07e71c995f107b50df61ff4d110126e1bb3fc2"
STATE = Path.home() / ".local/state/evercraft"
RELEASE = Path.home() / ".local/share/evercraft/releases/forge-operator" / PIN
SERVICE = "evercraft-local-organism.service"
ROOTS = [STATE / "systemia-authority", STATE / "organism"]
EXCLUDE = {".git", ".secrets", "secrets", "credentials", "vault", "node_modules",
           "commissioning", "backups", "backup", "cache", "downloads", "archives"}
MAX_FILES = 50000
MAX_JSON = 6000
MAX_BYTES = 2_000_000
NOW = dt.datetime.now(dt.timezone.utc)
UID = os.getuid()

def command(*args):
    return subprocess.check_output(args, text=True, timeout=10).strip()

def prop(name):
    return command("systemctl", "--user", "show", SERVICE, "-p", name, "--value")

def sha(data):
    return hashlib.sha256(data).hexdigest()

def private_chain(path, root):
    try:
        if path.resolve(strict=True) != path or not path.is_relative_to(root):
            return False
        current = path
        while True:
            s = current.lstat()
            if s.st_uid != UID or stat.S_IMODE(s.st_mode) & 0o077 or stat.S_ISLNK(s.st_mode):
                return False
            if current == path and stat.S_ISREG(s.st_mode) and s.st_nlink != 1:
                return False
            if current == root:
                return True
            current = current.parent
    except OSError:
        return False

def read_json(path):
    if path.resolve(strict=True) != path:
        return None
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        before = os.fstat(fd)
        if not stat.S_ISREG(before.st_mode) or before.st_uid != UID or before.st_size > MAX_BYTES:
            return None
        with os.fdopen(os.dup(fd), "rb") as stream:
            raw = stream.read(MAX_BYTES + 1)
        after = os.fstat(fd)
        if len(raw) != before.st_size or before.st_mtime_ns != after.st_mtime_ns:
            return None
        obj = json.loads(raw)
        return (obj, sha(raw)) if isinstance(obj, dict) else None
    finally:
        os.close(fd)

def age(value):
    try:
        return round((NOW - dt.datetime.fromisoformat(value.replace("Z", "+00:00"))).total_seconds())
    except (ValueError, TypeError, AttributeError):
        return None

def identity(value):
    return isinstance(value, str) and 0 < len(value) <= 240

def main():
    assert command("hostname", "-s") == "NextGen", "wrong host"
    pid = int(prop("MainPID"))
    assert pid > 1 and prop("ActiveState") == "active", "resident unavailable"
    assert Path(os.readlink(f"/proc/{pid}/cwd")) == RELEASE, "unexpected resident release"
    assert command("git", "-C", str(RELEASE), "rev-parse", "HEAD") == PIN
    counts = {"files_seen": 0, "json_examined": 0, "unreadable": 0}
    admissions, goals, rosters, ledgers, live = [], [], [], [], []
    truncated = False
    for root in ROOTS:
        if not root.is_dir() or root.resolve() != root:
            continue
        print(json.dumps({"root": str(root.relative_to(STATE)), "owner_private": private_chain(root, root)}))
        for directory, dirs, files in os.walk(root, followlinks=False):
            folder = Path(directory)
            dirs[:] = sorted(d for d in dirs if d not in EXCLUDE and not d.startswith(".") and
                             not (folder/d).is_symlink() and len((folder/d).relative_to(root).parts) <= 16)
            for name in sorted(files):
                counts["files_seen"] += 1
                if counts["files_seen"] > MAX_FILES or counts["json_examined"] >= MAX_JSON:
                    truncated = True
                    break
                p = folder / name
                if name in ("records.jsonl", "grants.jsonl"):
                    if private_chain(p, root) and p.is_file() and not p.is_symlink():
                        ledgers.append({"kind": name, "path": str(p.relative_to(STATE))})
                    continue
                lower = name.lower()
                # Only recognized state/receipt filenames, plus content-addressed originals.
                if not lower.endswith(".json") or not (
                    lower in {"health.json", "latest.json", "mission-snapshot.json", "state.json",
                              "company-expected-missions.json", "company-inventory-bindings.json",
                              "mission-export.json", "goal-state.json"}
                    or any(x in lower for x in ("admission", "goal", "roster", "mission"))
                    or re.fullmatch(r"[a-f0-9]{64}\.json", lower)):
                    continue
                counts["json_examined"] += 1
                try:
                    result = read_json(p)
                    if result is None:
                        continue
                    obj, digest = result
                except (OSError, ValueError, UnicodeError):
                    counts["unreadable"] += 1
                    continue
                schema = obj.get("schema")
                rel = str(p.relative_to(STATE))
                if schema == "evercraft.systemia.control-plane-plan.v1":
                    rec, goal = obj.get("receipt"), obj.get("goal")
                    if isinstance(rec, dict) and isinstance(goal, dict) and identity(rec.get("mission_key")) and identity(goal.get("goal_key")):
                        admissions.append((rec["mission_key"], goal["goal_key"], p, digest, rec.get("admitted") is True))
                elif schema == "evercraft.goal.state.v1" and identity(obj.get("mission_key")) and identity(obj.get("goal_key")):
                    goals.append((obj["mission_key"], obj["goal_key"], p))
                elif schema in ("evercraft.systemia.expected-mission-set.v1",
                                "evercraft.systemia.company-inventory-bindings.v1",
                                "evercraft.systemia.rd-continuity-export.v1"):
                    rows = obj.get("mission_keys", obj.get("records", obj.get("missions")))
                    rosters.append({"schema":schema,"path":rel,"entries":len(rows) if isinstance(rows,list) else None,
                                    "age_seconds":age(obj.get("observed_at")),"owner_private":private_chain(p,root)})
                elif schema == "evercraft.kaidance.company-heartbeat.v1":
                    live.append({"kind":"company_report","path":rel,"tick":obj.get("tick"),
                                 "age_seconds":age(obj.get("observed_at"))})
                elif schema == "evercraft.systemia.resident-supervisor-health.v1":
                    rows = obj.get("services", [])
                    if isinstance(rows,list):
                        for row in rows:
                            if isinstance(row,dict) and row.get("service_key")=="kaidance-company-heartbeat":
                                live.append({"kind":"company_supervisor","path":rel,
                                             "status":row.get("status"),"age_seconds":age(obj.get("observed_at"))})
            if truncated:
                break
        if truncated:
            break
    # Match only unambiguous original/goal identities; this is discovery, not admission validation.
    pairs = []
    for a in admissions:
        if not a[4]:
            continue
        matching = [g for g in goals if g[:2] == a[:2]]
        originals = [x for x in admissions if x[:2] == a[:2]]
        if len(matching) == 1 and len(originals) == 1:
            g = matching[0]
            for root in ROOTS:
                if private_chain(a[2],root) and private_chain(g[2],root):
                    pairs.append((a,g,root))
                    break
    assert int(prop("MainPID")) == pid and prop("ActiveState")=="active", "resident changed during observation"
    print(json.dumps({"schema":"evercraft.nextgen.collider-authority-discovery.v1",
        "release":PIN,"bounded_scan":counts,"scan_truncated":truncated,
        "original_plan_candidates":len(admissions),"goal_checkpoint_candidates":len(goals),
        "unique_private_identity_pairs":len(pairs),
        "unique_observed_missions":len({x[0] for x in admissions+goals}),
        "roster_candidates":rosters[:30],"ledger_candidates":ledgers[:30],
        "resident_receipts":live[:30],
        "pair_validation":"not_admitted_or_independently_verified",
        "coverage_verified":False,"execution_authorized":False,
        "production_modified":False},indent=2))
if __name__ == "__main__":
    main()
