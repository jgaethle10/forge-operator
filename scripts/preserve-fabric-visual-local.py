#!/usr/bin/env python3
"""Explicit owner-local preservation of two legacy Visual candidates.

No production writes, source deletion, service restart, publication, or
network transfer. A verified copy of observed bytes is NOT a quiesced
snapshot, an independent trust anchor, or a migration admission.
Incomplete directories have no COMPLETE.json and must not be adopted.
"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import stat
import sys
import tempfile

spec = importlib.util.spec_from_file_location("preservation", Path(__file__).with_name("probe-fabric-visual-preservation.py"))
preservation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preservation)
legacy = preservation.legacy
Hold = preservation.Hold
MAX_ROOT = 32 * 1024 * 1024
MAX_COMBINED = 64 * 1024 * 1024
MIN_FREE_AFTER = 768 * 1024 * 1024
CHUNK = 256 * 1024
DIR_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_NOATIME

def same_content(a,b):
    return (set(a["dirs"]) == set(b["dirs"]) and
            {k:(v[0][5],v[1]) for k,v in a["files"].items()} ==
            {k:(v[0][5],v[1]) for k,v in b["files"].items()})

def sync_dir(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)

def copy_file(source_fd, name, dest, expected):
    sig, digest = expected
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_NOATIME, dir_fd=source_fd)
    try:
        if preservation.signature(os.fstat(fd)) != sig:
            raise Hold("source_file_changed")
        out = os.open(dest, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        try:
            h = hashlib.sha256()
            remaining = sig[5]
            while remaining:
                data = os.read(fd, min(CHUNK, remaining))
                if not data:
                    raise Hold("source_file_changed")
                h.update(data)
                view = memoryview(data)
                while view:
                    n = os.write(out, view)
                    if n <= 0:
                        raise Hold("copy_write_failed")
                    view = view[n:]
                remaining -= len(data)
            if (os.read(fd, 1) or h.digest() != digest or
                preservation.signature(os.fstat(fd)) != sig or
                preservation.signature(os.stat(name, dir_fd=source_fd, follow_symlinks=False)) != sig):
                raise Hold("source_file_changed")
            os.fsync(out)
        finally:
            os.close(out)
    finally:
        os.close(fd)

def copy_tree(source_fd, uid, initial, target):
    if initial["bytes"] > MAX_ROOT:
        raise Hold("visual_root_exceeds_copy_budget")
    if preservation.signature(os.fstat(source_fd)) != initial["root"]:
        raise Hold("source_root_changed")
    target.mkdir(mode=0o700)
    for rel in sorted(initial["dirs"]):
        (target / rel).mkdir(mode=0o700)
    for rel, expected in sorted(initial["files"].items()):
        parts = rel.split("/")
        if len(parts) == 1:
            copy_file(source_fd, parts[0], target / rel, expected)
        elif len(parts) == 2 and parts[0] in initial["dirs"]:
            child = os.open(parts[0], DIR_FLAGS, dir_fd=source_fd)
            try:
                if preservation.signature(os.fstat(child)) != initial["dirs"][parts[0]]:
                    raise Hold("source_directory_changed")
                copy_file(child, parts[1], target / rel, expected)
            finally:
                os.close(child)
        else:
            raise Hold("source_layout_changed")
    for rel in initial["dirs"]:
        sync_dir(target / rel)
    sync_dir(target)
    # Detect ongoing source changes and verify the durable destination bytes.
    if preservation.scan(source_fd, uid) != initial:
        raise Hold("source_changed_during_copy")
    dest_fd = os.open(target, DIR_FLAGS)
    try:
        readback = preservation.scan(dest_fd, os.geteuid())
    finally:
        os.close(dest_fd)
    if not same_content(initial, readback):
        raise Hold("archive_readback_mismatch")
    return readback

def open_resident(port, pid, health):
    _, _, _, identity = legacy.custody.snapshot(pid)
    proc = Path("/proc") / str(pid)
    argv = [os.fsdecode(v) for v in (proc / "cmdline").read_bytes().split(b"\0") if v]
    env = {os.fsdecode(k): os.fsdecode(v) for k,v in
           (x.split(b"=",1) for x in (proc / "environ").read_bytes().split(b"\0") if b"=" in x)}
    selection, candidate = legacy.visual_candidate(port, argv, env, health[1])
    if selection != "instance_temporary_candidate":
        raise Hold("temporary_visual_candidate_not_matched")
    proc_fd = os.open(proc / "root", os.O_PATH | os.O_DIRECTORY)
    try:
        st = os.fstat(proc_fd)
        if (st.st_dev, st.st_ino) != identity[3:]:
            raise Hold("process_root_changed")
        fd = preservation.open_root(proc_fd, candidate, identity[1])
    finally:
        os.close(proc_fd)
    try:
        if legacy.custody.snapshot(pid)[3] != identity:
            raise Hold("process_identity_changed")
        return fd, identity
    except BaseException:
        os.close(fd)
        raise

def check_destination(path):
    if not path.is_absolute() or path != Path(os.path.realpath(path)):
        raise Hold("archive_destination_not_canonical")
    st = path.stat()
    if not preservation.private_directory(st, os.geteuid(), root=True):
        raise Hold("archive_destination_not_private")
    if shutil.disk_usage(path).free < MIN_FREE_AFTER + MAX_COMBINED:
        raise Hold("insufficient_archive_disk_headroom")

def write_json(path, value):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(value, f, sort_keys=True, indent=2)
        f.write("\n")
        f.flush()
        os.fsync(f.fileno())

def manifest_for(inventory):
    return {"directories": sorted(inventory["dirs"]),
            "files": [{"path":k,"bytes":v[0][5],"sha256":v[1].hex()}
                      for k,v in sorted(inventory["files"].items())]}

def preserve(destination):
    check_destination(destination)
    before = {p:(legacy.pid_at(p),legacy.health(p)) for p in legacy.PINS}
    if before[8787][0] == before[18787][0]:
        raise Hold("distinct_residents_required")
    opened, inventories, copied = {}, {}, {}
    stage = None
    completed = False
    try:
        for port in before:
            fd, identity = open_resident(port,*before[port])
            opened[port] = (fd, identity)
            inventories[port] = preservation.scan(fd, identity[1])
            if inventories[port]["bytes"] > MAX_ROOT:
                raise Hold("visual_root_exceeds_copy_budget")
        if inventories[8787]["root"][:2] == inventories[18787]["root"][:2]:
            raise Hold("visual_candidates_not_distinct")
        # Destination must not be either source root or a descendant.
        source_ids = {v["root"][:2] for v in inventories.values()}
        for path in (destination,*destination.parents):
            st = path.stat()
            if (st.st_dev,st.st_ino) in source_ids:
                raise Hold("archive_destination_inside_source")
        total = sum(v["bytes"] for v in inventories.values())
        if total > MAX_COMBINED or shutil.disk_usage(destination).free < MIN_FREE_AFTER + total:
            raise Hold("insufficient_archive_disk_headroom")
        stage = Path(tempfile.mkdtemp(prefix="visual-preservation-", dir=destination))
        for port,role in ((8787,"standalone"),(18787,"managed")):
            fd, identity = opened[port]
            copied[port] = copy_tree(fd,identity[1],inventories[port],stage / role)
        # Reopen the live candidate path and compare to retained source
        # inventories to reject replacement or resident restart.
        for port in before:
            if (legacy.pid_at(port),legacy.health(port)) != before[port]:
                raise Hold("resident_changed_during_copy")
            fd, identity = open_resident(port,*before[port])
            try:
                if identity != opened[port][1] or preservation.scan(fd,identity[1]) != inventories[port]:
                    raise Hold("source_changed_before_archive_completion")
            finally:
                os.close(fd)
        if any((legacy.pid_at(p),legacy.health(p)) != before[p] for p in before):
            raise Hold("resident_changed_during_copy")
        write_json(stage / "inventory.json", {"schema":"evercraft.visual-preservation-inventory.v1",
            "standalone":{"reported_release_ref":legacy.PINS[8787],**manifest_for(copied[8787])},
            "managed":{"reported_release_ref":legacy.PINS[18787],**manifest_for(copied[18787])}})
        result = {"schema":"evercraft.visual-preservation-receipt.v1",
                  "status":"LOCAL_ARCHIVE_READBACK_VERIFIED","archive_id":stage.name,
                  "standalone_files":len(copied[8787]["files"]),"managed_files":len(copied[18787]["files"]),
                  "source_bytes":total,"archive_bytes":sum(v["bytes"] for v in copied.values()),
                  "both_versions_preserved":True,"byte_readback_verified":True,
                  "quiesced_snapshot":False,"actual_binding_verified":False,
                  "independent_attestation_verified":False,"external_backup_verified":False,
                  "production_mutations":0,"cutover_authorized":False}
        # Persist both trees and the inventory before exposing the completion marker.
        sync_dir(stage)
        sync_dir(destination)
        write_json(stage / ".complete-pending.json",result)
        os.rename(stage / ".complete-pending.json",stage / "COMPLETE.json")
        sync_dir(stage)
        sync_dir(destination)
        completed = True
        return result
    finally:
        for fd,_ in opened.values():
            os.close(fd)
        if stage is not None and not completed:
            shutil.rmtree(stage)
            sync_dir(destination)

def self_test():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        source = root / "source"
        source.mkdir(mode=0o700)
        (source / "bundle").mkdir(mode=0o700)
        (source / "index.json").write_bytes(b"index")
        (source / "bundle" / "manifest.json").write_bytes(b"fixture")
        fd = os.open(source,DIR_FLAGS)
        try:
            initial = preservation.scan(fd,os.geteuid())
            dest = root / "copy"
            readback = copy_tree(fd,os.geteuid(),initial,dest)
            assert same_content(initial,readback)
            assert (dest / "index.json").read_bytes() == b"index"
            assert stat.S_IMODE((dest / "index.json").stat().st_mode) == 0o600
            assert manifest_for(readback)["files"] == manifest_for(initial)["files"]
            try:
                copy_tree(fd,os.geteuid(),initial,dest)
            except FileExistsError:
                pass
            else:
                raise AssertionError("existing_destination_accepted")
            (source / "index.json").write_bytes(b"changed")
            try:
                copy_tree(fd,os.geteuid(),initial,root / "changed")
            except Hold:
                pass
            else:
                raise AssertionError("changed_source_accepted")
            (dest / "index.json").write_bytes(b"wrong")
            df = os.open(dest,DIR_FLAGS)
            try:
                assert not same_content(initial,preservation.scan(df,os.geteuid()))
            finally:
                os.close(df)
        finally:
            os.close(fd)
    print("7 bounded Visual archive fixture cases PASS")

if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--self-test"]:
            self_test()
        elif len(sys.argv) == 3 and sys.argv[1] == "--preserve-to":
            print(json.dumps(preserve(Path(sys.argv[2])),indent=2,sort_keys=True))
        else:
            raise Hold("explicit_destination_required")
    except Exception as exc:
        print(json.dumps({"status":"HOLD","reason":str(exc) if isinstance(exc,Hold) else "archive_unavailable",
                          "production_mutations":0,"cutover_authorized":False}))
        sys.exit(2)
