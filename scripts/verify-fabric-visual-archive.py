#!/usr/bin/env python3
"""Offline readback of a completed local Visual preservation archive.

No live process inspection, network access, source writes or archive repair.
Prints aggregate counts and inventory digest, never individual names or content.
The inventory and receipt share archive custody; consistency is not provenance.
"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import stat
import sys
import tempfile

spec = importlib.util.spec_from_file_location("preserver", Path(__file__).with_name("preserve-fabric-visual-local.py"))
preserver = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preserver)
p = preserver.preservation
Hold = preserver.Hold
FLAGS = preserver.DIR_FLAGS

def strict_pairs(pairs):
    result = {}
    for k,v in pairs:
        if k in result:
            raise Hold("duplicate_json_key")
        result[k] = v
    return result

def read_json(fd,name,limit):
    st = os.stat(name,dir_fd=fd,follow_symlinks=False)
    if (not stat.S_ISREG(st.st_mode) or st.st_uid != os.geteuid()
        or st.st_mode & 0o077 or st.st_nlink != 1 or st.st_size > limit):
        raise Hold("archive_metadata_unsafe")
    f = os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_NOATIME,dir_fd=fd)
    try:
        if p.signature(os.fstat(f)) != p.signature(st):
            raise Hold("archive_metadata_changed")
        with os.fdopen(os.dup(f),"rb") as reader:
            data = reader.read(limit+1)
        if len(data) != st.st_size or p.signature(os.fstat(f)) != p.signature(st):
            raise Hold("archive_metadata_changed")
        if p.signature(os.stat(name,dir_fd=fd,follow_symlinks=False)) != p.signature(st):
            raise Hold("archive_metadata_changed")
        value = json.loads(data,object_pairs_hook=strict_pairs)
        if not isinstance(value,dict):
            raise Hold("archive_metadata_invalid")
        return value,data
    finally:
        os.close(f)

def verify(path, expected_digest=None):
    if not path.is_absolute() or path != Path(os.path.realpath(path)):
        raise Hold("archive_path_not_canonical")
    if not re.fullmatch(r"visual-preservation-[a-z0-9_]+",path.name):
        raise Hold("archive_id_invalid")
    fd = os.open(path,FLAGS)
    try:
        initial = p.signature(os.fstat(fd))
        if not p.private_directory(os.fstat(fd),os.geteuid(),root=True):
            raise Hold("archive_not_private")
        if set(os.listdir(fd)) != {"standalone","managed","inventory.json","COMPLETE.json"}:
            raise Hold("archive_layout_mismatch")
        inv,raw = read_json(fd,"inventory.json",2*1024*1024)
        receipt,receipt_raw = read_json(fd,"COMPLETE.json",16*1024)
        digest = hashlib.sha256(raw).hexdigest()
        if expected_digest is not None and digest != expected_digest:
            raise Hold("independent_inventory_digest_mismatch")
        if set(inv) != {"schema","standalone","managed"} or inv["schema"] != "evercraft.visual-preservation-inventory.v1":
            raise Hold("inventory_schema_invalid")
        if (receipt.get("schema") != "evercraft.visual-preservation-receipt.v1"
            or receipt.get("status") != "LOCAL_ARCHIVE_READBACK_VERIFIED"
            or receipt.get("archive_id") != path.name
            or receipt.get("both_versions_preserved") is not True
            or receipt.get("byte_readback_verified") is not True
            or receipt.get("cutover_authorized") is not False):
            raise Hold("completion_receipt_invalid")
        scans = {}
        for role in ("standalone","managed"):
            expected = inv[role]
            if (not isinstance(expected,dict) or set(expected) != {"reported_release_ref","directories","files"}
                or not re.fullmatch(r"[a-f0-9]{40}",str(expected["reported_release_ref"]))):
                raise Hold("inventory_role_invalid")
            child = os.open(role,FLAGS,dir_fd=fd)
            try:
                scans[role] = p.scan(child,os.geteuid())
            finally:
                os.close(child)
            actual = preserver.manifest_for(scans[role])
            if actual != {k:expected[k] for k in ("directories","files")}:
                raise Hold("inventory_readback_mismatch")
            if scans[role]["bytes"] > preserver.MAX_ROOT:
                raise Hold("archive_budget_exceeded")
        total = sum(x["bytes"] for x in scans.values())
        if (total > preserver.MAX_COMBINED or receipt.get("archive_bytes") != total
            or receipt.get("source_bytes") != total
            or any(receipt.get(role+"_files") != len(scans[role]["files"]) for role in scans)):
            raise Hold("receipt_count_mismatch")
        for role in scans:
            child = os.open(role,FLAGS,dir_fd=fd)
            try:
                if p.scan(child,os.geteuid()) != scans[role]:
                    raise Hold("archive_changed_during_verification")
            finally:
                os.close(child)
        if read_json(fd,"inventory.json",2*1024*1024)[1] != raw or read_json(fd,"COMPLETE.json",16*1024)[1] != receipt_raw:
            raise Hold("archive_metadata_changed")
        if p.signature(os.fstat(fd)) != initial or p.signature(path.stat()) != initial:
            raise Hold("archive_root_changed")
        return {"schema":"evercraft.visual-offline-verification.v1","status":"OFFLINE_READBACK_VERIFIED",
                "archive_id":path.name,"inventory_sha256":digest,
                "standalone_files":len(scans["standalone"]["files"]),
                "managed_files":len(scans["managed"]["files"]),"total_bytes":total,
                "external_digest_supplied_and_matched":expected_digest is not None,
                "independent_attestation_verified":False,"external_backup_verified":False,
                "live_residents_contacted":False,"production_mutations":0,"cutover_authorized":False}
    finally:
        os.close(fd)

def self_test():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)/"visual-preservation-fixture"
        root.mkdir(mode=0o700)
        manifest = {"schema":"evercraft.visual-preservation-inventory.v1"}
        for role in ("standalone","managed"):
            target=root/role
            target.mkdir(mode=0o700)
            (target/"index.json").write_bytes(role.encode())
            fd=os.open(target,FLAGS)
            try:
                manifest[role]={"reported_release_ref":"a"*40,**preserver.manifest_for(p.scan(fd,os.geteuid()))}
            finally:
                os.close(fd)
        preserver.write_json(root/"inventory.json",manifest)
        receipt={"schema":"evercraft.visual-preservation-receipt.v1","status":"LOCAL_ARCHIVE_READBACK_VERIFIED",
            "archive_id":root.name,"both_versions_preserved":True,"byte_readback_verified":True,
            "cutover_authorized":False,"standalone_files":1,"managed_files":1,"archive_bytes":17,"source_bytes":17}
        preserver.write_json(root/"COMPLETE.json",receipt)
        def denied(fn):
            try:
                fn()
            except Hold:
                return
            raise AssertionError("invalid_archive_accepted")
        valid=verify(root)
        assert valid["total_bytes"] == 17
        assert verify(root,valid["inventory_sha256"])["external_digest_supplied_and_matched"]
        denied(lambda:verify(root,"0"*64))
        (root/"managed"/"index.json").write_bytes(b"changed")
        denied(lambda:verify(root))
        (root/"managed"/"index.json").write_bytes(b"managed")
        (root/"managed"/"extra").touch()
        denied(lambda:verify(root))
        (root/"managed"/"extra").unlink()
        (root/"COMPLETE.json").unlink()
        denied(lambda:verify(root))
        preserver.write_json(root/"COMPLETE.json",{**receipt,"archive_bytes":1})
        denied(lambda:verify(root))
    print("7 offline archive verification fixture cases PASS")

if __name__=="__main__":
    try:
        args=sys.argv[1:]
        if args==["--self-test"]:
            self_test()
        elif len(args) in (1,2):
            expected=args[1] if len(args)==2 else None
            if expected is not None and not re.fullmatch(r"[a-f0-9]{64}",expected):
                raise Hold("expected_digest_invalid")
            print(json.dumps(verify(Path(args[0]),expected),indent=2,sort_keys=True))
        else:
            raise Hold("explicit_archive_path_required")
    except Exception as exc:
        print(json.dumps({"status":"HOLD","reason":str(exc) if isinstance(exc,Hold) else "offline_verification_unavailable",
                          "production_mutations":0,"cutover_authorized":False}))
        sys.exit(2)
