#!/usr/bin/env python3
"""Owner-local read-only discovery. No new roster, grant, checkpoint or worker."""
import argparse
import datetime as dt
import hashlib
import json
import os
import re
import stat
import subprocess
import tempfile
from pathlib import Path

STATE = Path.home() / ".local/state/evercraft"
RELEASES = Path.home() / ".local/share/evercraft/releases/forge-operator"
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
    expected = path.lstat()
    if not stat.S_ISREG(expected.st_mode):
        return None
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        before = os.fstat(fd)
        if (not stat.S_ISREG(before.st_mode) or before.st_uid != UID or
                before.st_mode & 0o077 or before.st_nlink != 1 or
                before.st_size > MAX_BYTES or
                (before.st_dev, before.st_ino) != (expected.st_dev, expected.st_ino)):
            return None
        with os.fdopen(os.dup(fd), "rb") as stream:
            raw = stream.read(MAX_BYTES + 1)
        after = os.fstat(fd)
        if (len(raw) != before.st_size or len(raw) > MAX_BYTES or
                before.st_mtime_ns != after.st_mtime_ns or before.st_ctime_ns != after.st_ctime_ns):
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

def valid_pin(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{40}", value) is not None

def require(condition, reason):
    if not condition:
        raise SystemExit("HOLD: " + reason)

def resident_identity(pin):
    require(valid_pin(pin), "explicit reviewed full release SHA required")
    require(UID != 0 and command("hostname", "-s").lower() == "nextgen", "owner NextGen session required")
    pid = int(prop("MainPID"))
    started = prop("ExecMainStartTimestampMonotonic")
    require(pid > 1 and prop("ActiveState") == "active" and started.isdecimal() and int(started) > 0,
            "resident unavailable")
    release = RELEASES / pin
    require(release.resolve(strict=True) == release and release.is_dir(),
            "noncanonical release")
    require(Path(os.readlink(f"/proc/{pid}/cwd")) == release, "unexpected resident release")
    require(command("git", "-C", str(release), "rev-parse", "HEAD") == pin,
            "release revision mismatch")
    return pid, started

def main(pin):
    identity_before = resident_identity(pin)
    counts = {"files_seen": 0, "json_examined": 0, "unreadable": 0}
    admissions, goals, rosters, ledgers, live = [], [], [], [], []
    truncated = False
    for root in ROOTS:
        if not root.is_dir() or root.resolve() != root:
            continue
        print(json.dumps({"root": root.name, "owner_private": private_chain(root, root)}))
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
                        ledgers.append({"kind": name})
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
                    rosters.append({"schema":schema,"entries":len(rows) if isinstance(rows,list) else None,
                                    "age_seconds":age(obj.get("observed_at", obj.get("exported_at"))),"owner_private":private_chain(p,root)})
                elif schema == "evercraft.kaidance.company-heartbeat.v1":
                    live.append({"kind":"company_report","tick":obj.get("tick") if type(obj.get("tick")) is int else None,
                                 "age_seconds":age(obj.get("observed_at"))})
                elif schema == "evercraft.systemia.resident-supervisor-health.v1":
                    rows = obj.get("services", [])
                    if isinstance(rows,list):
                        for row in rows:
                            if isinstance(row,dict) and row.get("service_key", row.get("key"))=="kaidance-company-heartbeat":
                                status = row.get("status", row.get("state"))
                                live.append({"kind":"company_supervisor",
                                             "status":status if status in ("idle","running","healthy","held","failed","disabled","stopped") else "unknown",
                                             "run_count":row.get("run_count") if type(row.get("run_count")) is int else None,
                                             "age_seconds":age(obj.get("observed_at"))})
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
    require(resident_identity(pin) == identity_before, "resident changed during observation")
    print(json.dumps({"schema":"evercraft.nextgen.collider-authority-discovery.v1",
        "release":pin,"bounded_scan":counts,"scan_truncated":truncated,
        "original_plan_candidates":len(admissions),"goal_checkpoint_candidates":len(goals),
        "unique_private_identity_pairs":len(pairs),
        "unique_observed_missions":len({x[0] for x in admissions+goals}),
        "roster_candidates":rosters[:30],"ledger_candidates":ledgers[:30],
        "resident_receipts":live[:30],
        "pair_validation":"not_admitted_or_independently_verified",
        "coverage_verified":False,"execution_authorized":False,
        "production_modified":False},indent=2))
def self_test():
    require(valid_pin("a" * 40), "valid pin test failed")
    for bad in ("", "main", "A" * 40, "a" * 39, "../" + "a" * 40):
        require(not valid_pin(bad), "invalid pin accepted")
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp).resolve()
        item = root / "state.json"
        item.write_text('{"schema":"fixture"}')
        item.chmod(0o600)
        require(read_json(item)[0] == {"schema":"fixture"}, "private read failed")
        item.chmod(0o644)
        require(read_json(item) is None, "public file accepted")
        item.chmod(0o600)
        alias = root / "alias.json"
        os.link(item, alias)
        require(read_json(item) is None, "hardlinked file accepted")
        alias.unlink()
        alias.symlink_to(item)
        require(read_json(alias) is None, "symlink accepted")
        require(read_json(item)[0] == {"schema":"fixture"}, "private read after refusal failed")
    print("OWNER_AUTHORITY_PROBE_SELF_TEST=PASS")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--expected-release", help="Explicit independently reviewed live 40-character Git SHA")
    mode.add_argument("--self-test", action="store_true", help="Temporary synthetic files only")
    args = parser.parse_args()
    if args.self_test:
        self_test()
    else:
        main(args.expected_release)
