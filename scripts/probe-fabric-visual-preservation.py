#!/usr/bin/env python3
"""Bounded, read-only visual preservation comparison in the resident mount view.

Hashes Visual Desk bytes locally; emits aggregate counts only. No archive,
checkpoint, lock, customer-store reads, or publication authority. A stable
double observation is not a quiesced snapshot or independent attestation.
"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import stat
import sys
import tempfile

spec = importlib.util.spec_from_file_location("legacy", Path(__file__).with_name("probe-fabric-legacy-custody-observation.py"))
legacy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(legacy)
MAX_FILES = 4096
MAX_DIRS = 512
MAX_FILE = 32 * 1024 * 1024
MAX_TOTAL = 512 * 1024 * 1024

class Hold(RuntimeError):
    pass

def signature(st):
    return (st.st_dev, st.st_ino, st.st_uid, st.st_mode, st.st_nlink,
            st.st_size, st.st_mtime_ns, st.st_ctime_ns)

def private_directory(st, uid, root=False):
    return (stat.S_ISDIR(st.st_mode) and st.st_uid == uid
            and not st.st_mode & (0o077 if root else 0o022))

def open_root(proc_fd, candidate, uid):
    parts = candidate.split("/")[1:]
    if not candidate.startswith("/") or not parts or any(x in ("", ".", "..") for x in parts):
        raise Hold("visual_path_not_canonical")
    fd = os.dup(proc_fd)
    try:
        for part in parts[:-1]:
            child = os.open(part, os.O_PATH | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=fd)
            os.close(fd)
            fd = child
        child = os.open(parts[-1], os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_NOATIME, dir_fd=fd)
        if not private_directory(os.fstat(child), uid, root=True):
            os.close(child)
            raise Hold("visual_root_not_private")
        return child
    finally:
        os.close(fd)

def scan(root_fd, uid):
    root_before = os.fstat(root_fd)
    if not private_directory(root_before, uid, root=True):
        raise Hold("visual_root_not_private")
    files, dirs = {}, {}
    total = 0

    def walk(fd, prefix="", depth=0):
        nonlocal total
        start = os.fstat(fd)
        if not private_directory(start, uid, root=(depth == 0)) or start.st_dev != root_before.st_dev:
            raise Hold("visual_directory_unsafe")
        with os.scandir(fd) as entries:
            for e in entries:
                name = e.name
                rel = prefix + name
                before = os.stat(name, dir_fd=fd, follow_symlinks=False)
                if before.st_dev != root_before.st_dev:
                    raise Hold("visual_mount_boundary")
                if stat.S_ISDIR(before.st_mode):
                    if depth != 0 or len(dirs) >= MAX_DIRS or not private_directory(before, uid):
                        raise Hold("visual_directory_layout_or_limit")
                    child = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_NOATIME, dir_fd=fd)
                    try:
                        if signature(os.fstat(child)) != signature(before):
                            raise Hold("visual_directory_changed")
                        dirs[rel] = signature(before)
                        walk(child, rel + "/", depth + 1)
                        if signature(os.stat(name, dir_fd=fd, follow_symlinks=False)) != signature(before):
                            raise Hold("visual_directory_changed")
                    finally:
                        os.close(child)
                    continue
                if (not stat.S_ISREG(before.st_mode) or before.st_uid != uid
                    or before.st_mode & 0o022 or before.st_nlink != 1):
                    raise Hold("visual_file_unsafe")
                if len(files) >= MAX_FILES or before.st_size > MAX_FILE or total + before.st_size > MAX_TOTAL:
                    raise Hold("visual_inventory_limit")
                f = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_NOATIME, dir_fd=fd)
                try:
                    if signature(os.fstat(f)) != signature(before):
                        raise Hold("visual_file_changed")
                    digest = hashlib.sha256()
                    remaining = before.st_size
                    while remaining:
                        block = os.read(f, min(remaining, 1024 * 1024))
                        if not block:
                            raise Hold("visual_file_changed")
                        digest.update(block)
                        remaining -= len(block)
                    if os.read(f, 1) or signature(os.fstat(f)) != signature(before):
                        raise Hold("visual_file_changed")
                    if signature(os.stat(name, dir_fd=fd, follow_symlinks=False)) != signature(before):
                        raise Hold("visual_file_changed")
                    files[rel] = (signature(before), digest.digest())
                    total += before.st_size
                finally:
                    os.close(f)
        if signature(os.fstat(fd)) != signature(start):
            raise Hold("visual_directory_changed")
    walk(root_fd)
    if signature(os.fstat(root_fd)) != signature(root_before):
        raise Hold("visual_root_changed")
    return {"root": signature(root_before), "dirs": dirs, "files": files, "bytes": total}

def compare(a, b):
    af, bf = a["files"], b["files"]
    common = set(af) & set(bf)
    def describe(s):
        files = s["files"]
        bundles = [d for d in s["dirs"] if d + "/manifest.json" in files]
        return {"files": len(files), "bytes": s["bytes"], "directories": len(s["dirs"]),
                "manifest_candidates": len(bundles),
                "story_source_candidates": sum(d + "/story.json" in files for d in bundles),
                "campaign_source_candidates": sum(d + "/campaign.json" in files for d in bundles),
                "landing_index_present": "index.html" in files,
                "catalog_index_present": "index.json" in files}
    return {"standalone": describe(a), "managed": describe(b),
            "same_relative_path_and_bytes": sum(af[k][1] == bf[k][1] for k in common),
            "same_relative_path_different_bytes": sum(af[k][1] != bf[k][1] for k in common),
            "standalone_only_paths": len(set(af) - set(bf)),
            "managed_only_paths": len(set(bf) - set(af))}

def observe_one(port, pid, health):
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
        fd = open_root(proc_fd, candidate, identity[1])
        try:
            result = scan(fd, identity[1])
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
    first = {p: observe_one(p, *before[p]) for p in before}
    second = {p: observe_one(p, *before[p]) for p in before}
    if first != second or any((legacy.pid_at(p), legacy.health(p)) != before[p] for p in before):
        raise Hold("live_visual_observation_changed")
    a, b = first[8787][1], first[18787][1]
    if a["root"][:2] == b["root"][:2]:
        raise Hold("visual_candidates_not_distinct")
    return {"schema": "evercraft.fabric.visual-preservation-observation.v1",
            "status": "STABLE_OBSERVED_BYTES", **compare(a, b),
            "two_passes_matched": True, "candidate_roots_distinct": True,
            "archive_created": False, "quiesced_snapshot": False,
            "actual_binding_verified": False, "independent_attestation_verified": False,
            "production_mutations": 0, "cutover_authorized": False}

def self_test():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        a, b = root / "a", root / "b"
        for p in (a, b):
            p.mkdir(mode=0o700)
            (p / "bundle").mkdir(mode=0o700)
            (p / "index.html").write_bytes(b"landing")
            (p / "bundle" / "manifest.json").write_bytes(b"fixture")
        (a / "bundle" / "story.json").write_bytes(b"story-a")
        (b / "bundle" / "story.json").write_bytes(b"story-b")
        (b / "bundle" / "only.png").write_bytes(b"fixture")
        def take(p):
            fd = os.open(p, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_NOATIME)
            try:
                return scan(fd, os.geteuid())
            finally:
                os.close(fd)
        first, second = take(a), take(b)
        assert take(a) == first
        out = compare(first, second)
        assert out["same_relative_path_and_bytes"] == 2 and out["same_relative_path_different_bytes"] == 1
        assert out["managed_only_paths"] == 1 and out["standalone_only_paths"] == 0
        assert out["standalone"]["story_source_candidates"] == 1
        assert "story-a" not in json.dumps(out) and "only.png" not in json.dumps(out)
        for kind in ("symlink", "hardlink", "nested", "writable"):
            target = a / "bundle" / "bad"
            if kind == "symlink":
                target.symlink_to(a / "index.html")
            elif kind == "hardlink":
                os.link(a / "index.html", target)
            elif kind == "nested":
                target.mkdir()
            else:
                target.write_bytes(b"bad")
                target.chmod(0o666)
            try:
                take(a)
            except Hold:
                pass
            else:
                raise AssertionError("unsafe_fixture_accepted")
            finally:
                if kind == "nested":
                    target.rmdir()
                else:
                    target.unlink()
        (a / "bundle" / "story.json").write_bytes(b"story-c")
        assert take(a) != first
    print("10 visual preservation observation cases PASS")

if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--self-test"]:
            self_test()
        elif not sys.argv[1:]:
            print(json.dumps(observe(), indent=2, sort_keys=True))
        else:
            raise Hold("usage")
    except Exception as exc:
        reason = str(exc) if isinstance(exc, Hold) else "visual_observation_unavailable"
        print(json.dumps({"status": "HOLD", "reason": reason, "archive_created": False,
                          "production_mutations": 0, "cutover_authorized": False}))
        sys.exit(2)
