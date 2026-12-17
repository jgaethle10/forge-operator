#!/usr/bin/env python3
"""Small, GET-only/locally read-only follow-up to the Visual byte observation.
Read at most 256 KiB per index, twice; never emit index contents or paths.
"""
import copy
import datetime
import importlib.util
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile

spec = importlib.util.spec_from_file_location("preservation", Path(__file__).with_name("probe-fabric-visual-preservation.py"))
preservation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preservation)
legacy = preservation.legacy
Hold = preservation.Hold
MAX_INDEX = 256 * 1024

def read_index(root_fd, uid):
    root = os.fstat(root_fd)
    if not preservation.private_directory(root, uid, root=True):
        raise Hold("visual_root_not_private")
    before = os.stat("index.json", dir_fd=root_fd, follow_symlinks=False)
    if (not stat.S_ISREG(before.st_mode) or before.st_uid != uid or before.st_mode & 0o022
        or before.st_nlink != 1 or before.st_dev != root.st_dev or before.st_size > MAX_INDEX):
        raise Hold("visual_index_unsafe_or_oversize")
    sig = preservation.signature
    fd = os.open("index.json", os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_NOATIME, dir_fd=root_fd)
    try:
        if sig(os.fstat(fd)) != sig(before):
            raise Hold("visual_index_changed")
        data = bytearray()
        while len(data) < before.st_size:
            chunk = os.read(fd, min(65536, before.st_size - len(data)))
            if not chunk:
                raise Hold("visual_index_changed")
            data.extend(chunk)
        if os.read(fd, 1) or sig(os.fstat(fd)) != sig(before) or sig(os.stat("index.json", dir_fd=root_fd, follow_symlinks=False)) != sig(before):
            raise Hold("visual_index_changed")
        if sig(os.fstat(root_fd)) != sig(root):
            raise Hold("visual_root_changed")
        return sig(root), sig(before), bytes(data)
    finally:
        os.close(fd)

def timestamp(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z", value):
        return False
    try:
        datetime.datetime.fromisoformat(value.replace("Z", "+00:00"))
        return True
    except ValueError:
        return False

def strict_object(pairs):
    out = {}
    for key, value in pairs:
        if key in out:
            raise ValueError("duplicate_key")
        out[key] = value
    return out

def reject_constant(value):
    raise ValueError("nonstandard_json")

def parse(data):
    value = json.loads(data, object_pairs_hook=strict_object, parse_constant=reject_constant)
    if not isinstance(value, dict) or value.get("schema") != "evercraft.fabric.visual-desk-index.v1":
        raise ValueError("index_schema")
    entries = value.get("stories")
    if not isinstance(entries, list) or type(value.get("count")) is not int or value["count"] != len(entries):
        raise ValueError("index_entries")
    if not all(isinstance(e, dict) and e.get("kind") in ("evidence_story", "commercial_campaign") for e in entries):
        raise ValueError("index_entry_kind")
    return value

def classify(a, b):
    try:
        x, y = parse(a), parse(b)
    except (ValueError, UnicodeError, RecursionError):
        return "index_unrecognized"
    if a == b:
        return "index_bytes_identical"
    # Canonical serialization distinguishes booleans from integers and
    # integer from floating-point values, unlike Python object equality.
    canonical = lambda z: json.dumps(z, sort_keys=True, separators=(",", ":"), ensure_ascii=True, allow_nan=False)
    if canonical(x) == canonical(y):
        return "index_serialization_only"
    xx, yy = copy.deepcopy(x), copy.deepcopy(y)
    changed = 0
    for left, right in zip(xx["stories"], yy["stories"]):
        if left.get("kind") == right.get("kind") == "commercial_campaign":
            l, r = left.get("publishedAt"), right.get("publishedAt")
            if l != r and timestamp(l) and timestamp(r):
                left["publishedAt"] = right["publishedAt"] = None
                changed += 1
    if changed and canonical(xx) == canonical(yy):
        return "only_campaign_published_at_differs"
    return "other_index_content_difference"

def one(port, pid, health):
    _, _, _, identity = legacy.custody.snapshot(pid)
    proc = Path("/proc") / str(pid)
    argv = [os.fsdecode(v) for v in (proc / "cmdline").read_bytes().split(b"\0") if v]
    env = {os.fsdecode(k): os.fsdecode(v) for k, v in
           (x.split(b"=", 1) for x in (proc / "environ").read_bytes().split(b"\0") if b"=" in x)}
    selection, candidate = legacy.visual_candidate(port, argv, env, health[1])
    if selection != "instance_temporary_candidate":
        raise Hold("temporary_visual_candidate_not_matched")
    proc_fd = os.open(proc / "root", os.O_PATH | os.O_DIRECTORY)
    try:
        st = os.fstat(proc_fd)
        if (st.st_dev, st.st_ino) != identity[3:]:
            raise Hold("process_root_changed")
        fd = preservation.open_root(proc_fd, candidate, identity[1])
        try:
            result = read_index(fd, identity[1])
        finally:
            os.close(fd)
    finally:
        os.close(proc_fd)
    if legacy.custody.snapshot(pid)[3] != identity:
        raise Hold("process_identity_changed")
    return identity, result

def observe():
    before = {p: (legacy.pid_at(p), legacy.health(p)) for p in legacy.PINS}
    if before[8787][0] == before[18787][0]:
        raise Hold("distinct_residents_required")
    first = {p: one(p, *before[p]) for p in before}
    second = {p: one(p, *before[p]) for p in before}
    if first != second or any((legacy.pid_at(p), legacy.health(p)) != before[p] for p in before):
        raise Hold("index_observation_changed")
    a, b = first[8787][1], first[18787][1]
    if a[0][:2] == b[0][:2]:
        raise Hold("visual_candidates_not_distinct")
    return {"schema": "evercraft.fabric.visual-index-diagnostic.v1", "status": "OBSERVED_INDEX_ONLY",
            "classification": classify(a[2], b[2]), "standalone_index_bytes": len(a[2]), "managed_index_bytes": len(b[2]),
            "two_passes_matched": True, "full_tree_rescanned": False, "archive_created": False,
            "actual_binding_verified": False, "production_mutations": 0, "cutover_authorized": False}

def self_test():
    def fixture():
        return {"schema":"evercraft.fabric.visual-desk-index.v1", "count":2,
                "stories":[{"kind":"evidence_story","publishedAt":"2026-12-15T00:00:00.000Z"},
                           {"kind":"commercial_campaign","publishedAt":"2026-12-15T00:00:00.000Z","title":"fixture"}]}
    encode = lambda x: json.dumps(x).encode()
    a, b = fixture(), fixture()
    assert classify(encode(a), encode(b)) == "index_bytes_identical"
    assert classify(encode(a), json.dumps(b, indent=2).encode()) == "index_serialization_only"
    b["stories"][1]["publishedAt"] = "2026-12-15T00:01:00.000Z"
    assert classify(encode(a), encode(b)) == "only_campaign_published_at_differs"
    b["stories"][0]["publishedAt"] = "2026-12-15T00:02:00.000Z"
    assert classify(encode(a), encode(b)) == "other_index_content_difference"
    b = fixture()
    b["stories"][1]["publishedAt"] = "not-a-timestamp"
    assert classify(encode(a), encode(b)) == "other_index_content_difference"
    assert classify(b"{}", b"{}") == "index_unrecognized"
    assert classify(b'{"schema":"x","schema":"y"}', encode(a)) == "index_unrecognized"
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        index = root / "index.json"
        index.write_bytes(encode(a))
        fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_NOATIME)
        try:
            assert read_index(fd, os.geteuid())[2] == encode(a)
            index.unlink()
            index.symlink_to("/dev/null")
            try:
                read_index(fd, os.geteuid())
            except Hold:
                pass
            else:
                raise AssertionError("symlink_accepted")
        finally:
            os.close(fd)
    print("9 bounded Visual index diagnostic cases PASS")

if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--self-test"]:
            self_test()
        elif not sys.argv[1:]:
            print(json.dumps(observe(), indent=2, sort_keys=True))
        else:
            raise Hold("usage")
    except Exception as exc:
        print(json.dumps({"status":"HOLD","reason":str(exc) if isinstance(exc, Hold) else "index_observation_unavailable",
                          "archive_created":False,"production_mutations":0,"cutover_authorized":False}))
        sys.exit(2)
