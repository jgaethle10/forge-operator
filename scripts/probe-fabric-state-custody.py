#!/usr/bin/env python3
"""Read-only owner-local inventory. Never prints paths, keys or record names.
Environment/default candidates are not proof of actual in-process bindings.
"""
import json
import errno
import tempfile
import os
import pwd
import stat
import sys
from pathlib import Path

class InventoryHold(RuntimeError):
    pass

def metadata_at_root(root_fd, path, uid, is_file=False):
    result = {"absolute": os.path.isabs(path), "exists": False}
    if not result["absolute"]:
        return {**result, "resolution": "relative_rejected"}, None
    # Reject ambiguous traversal and symlinks at every component. The only
    # followed magic link is the caller's pinned /proc/PID/root directory.
    parts = path.split("/")[1:]
    if not parts or any(p in ("", ".", "..") for p in parts):
        return {**result, "resolution": "noncanonical_rejected"}, None
    fd = os.dup(root_fd)
    try:
        for part in parts[:-1]:
            child = os.open(part, os.O_PATH | os.O_NOFOLLOW | os.O_DIRECTORY, dir_fd=fd)
            os.close(fd)
            fd = child
        st = os.stat(parts[-1], dir_fd=fd, follow_symlinks=False)
        symlink = stat.S_ISLNK(st.st_mode)
        expected = stat.S_ISREG(st.st_mode) if is_file else stat.S_ISDIR(st.st_mode)
        result.update(exists=True, expected_type=expected, symlink=symlink,
                      canonical_path=not symlink, owner_matches_effective_uid=st.st_uid==uid,
                      private_mode=(st.st_mode & 0o077)==0,
                      resolution="symlink_rejected" if symlink else "metadata_observed")
        if is_file:
            result["single_link"] = st.st_nlink == 1
        return result, (st.st_dev, st.st_ino) if expected and not symlink else None
    except OSError as exc:
        reason = ("missing" if exc.errno == errno.ENOENT else
                  "ancestor_not_directory_or_symlink" if exc.errno in (errno.ENOTDIR, errno.ELOOP)
                  else "metadata_unavailable")
        return {**result, "resolution": reason}, None
    finally:
        os.close(fd)

def snapshot(pid):
    proc = Path("/proc") / str(int(pid))
    def identity():
        # comm can contain spaces/parentheses; fields after final ')' start at 3.
        tail = (proc / "stat").read_text().rsplit(")", 1)[1].split()
        uid = next(x for x in (proc / "status").read_text().splitlines()
                   if x.startswith("Uid:")).split()
        root = os.stat(proc / "root")
        return (tail[19], int(uid[2]), os.readlink(proc / "ns/mnt"), root.st_dev, root.st_ino)
    start = identity()
    env = dict(x.split(b"=", 1) for x in (proc / "environ").read_bytes().split(b"\0") if b"=" in x)
    def get(key):
        return os.fsdecode(env.get(key.encode(), b""))
    home = get("HOME") or pwd.getpwuid(start[1]).pw_dir
    temp = get("TMPDIR") or get("TMP") or get("TEMP") or "/tmp"
    state = os.path.join(home, ".local/state/evercraft")
    candidates = {
        "findmypart": ("EVERCRAFT_FINDMYPART_LEADS_DIR", os.path.join(state, "findmypart-leads")),
        "signal": ("EVERCRAFT_SIGNAL_LEADS_DIR", "/var/lib/evercraft/signal-intake/leads"),
        "website_audit": ("EVERCRAFT_WEBSITE_AUDIT_LEADS_DIR", os.path.join(state, "website-audit-leads")),
        "partners": ("EVERCRAFT_PARTNERS_LEADS_DIR", os.path.join(state, "partner-applications")),
        "closeout": ("EVERCRAFT_CLOSEOUT_LEADS_DIR", os.path.join(state, "closeout-leads")),
        "studio": ("EVERCRAFT_STUDIO_LEADS_DIR", os.path.join(state, "studio-leads")),
        "faie": ("FAIE_EDGE_STATE_DIR", os.path.join(temp, "evercraft-fabric-faIE")),
    }
    # /proc/PID/root gives the resident's mount view, including PrivateTmp.
    # Only O_PATH descriptors and lstat-style metadata; no setns, subprocess
    # execution in that namespace, key reads or customer content access.
    root_fd = os.open(proc / "root", os.O_PATH | os.O_DIRECTORY)
    try:
        pinned = os.fstat(root_fd)
        if (pinned.st_dev, pinned.st_ino) != start[3:]:
            raise InventoryHold("process_root_changed")
        stores = {}
        ids = {}
        for name, (key, fallback) in candidates.items():
            selected = get(key)
            result, inode = metadata_at_root(root_fd, selected or fallback, start[1])
            stores[name] = {"selection": "environment" if selected else "source_default_candidate", **result}
            ids[name] = inode
        key_file, key_id = metadata_at_root(root_fd, get("EVERCRAFT_SIGNAL_INTAKE_KEY_FILE") or "/var/lib/evercraft/signal-intake/key.b64", start[1], True)
    finally:
        os.close(root_fd)
    credential_names = ["EVERCRAFT_FINDMYPART_INTAKE_KEY_B64", "EVERCRAFT_SIGNAL_INTAKE_KEY_B64",
                        "EVERCRAFT_PARTNERS_INTAKE_KEY_B64", "EVERCRAFT_NOTIFICATION_INGEST_TOKEN",
                        "EVERCRAFT_NOTIFICATION_BASE_URL", "EVERCRAFT_FINDMYPART_OWNER_PRINCIPAL",
                        "EVERCRAFT_SIGNAL_OWNER_PRINCIPAL", "EVERCRAFT_STUDIO_RELAY_OWNER_PRINCIPAL",
                        "EVERCRAFT_PARTNERS_OWNER_PRINCIPAL"]
    configured = {k: bool(get(k)) for k in credential_names}
    if identity() != start:
        raise InventoryHold("process_identity_changed")
    return {"stores": stores, "signal_key_file_candidate": key_file, "configured": configured,
            "same_mount_namespace_as_inspector": start[2] == os.readlink("/proc/self/ns/mnt")}, ids, key_id, start

def self_test():
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        (root / "store").mkdir(mode=0o700)
        (root / "store" / "key").touch(mode=0o600)
        (root / "alias").symlink_to(root / "store", target_is_directory=True)
        (root / "leaf").symlink_to(root / "store" / "key")
        fd = os.open(root, os.O_PATH | os.O_DIRECTORY)
        try:
            probe = lambda p, f=False: metadata_at_root(fd, p, os.geteuid(), f)
            a, ai = probe("/store")
            assert a["exists"] and a["private_mode"] and a["owner_matches_effective_uid"] and ai
            assert probe("/store")[1] == ai
            assert probe("/store/key", True)[0]["single_link"]
            assert probe("/alias/key", True)[0]["resolution"] == "ancestor_not_directory_or_symlink"
            assert probe("/leaf", True)[0]["resolution"] == "symlink_rejected"
            assert probe("/missing")[0]["resolution"] == "missing"
            assert probe("/../store")[0]["resolution"] == "noncanonical_rejected"
            assert probe("store")[0]["resolution"] == "relative_rejected"
            assert probe("/store/key")[1] is None
            print("9 custody metadata assertions PASS")
        finally:
            os.close(fd)

def main():
    if sys.argv[1:] == ["--self-test"]:
        self_test()
        return
    if len(sys.argv) != 3 or any(not x.isdecimal() or int(x) <= 1 for x in sys.argv[1:]):
        raise InventoryHold("two_live_pids_required")
    a, ai, ak, ax = snapshot(sys.argv[1])
    b, bi, bk, bx = snapshot(sys.argv[2])
    if sys.argv[1] == sys.argv[2]:
        raise InventoryHold("distinct_residents_required")
    # Recheck both snapshots; no output if either identity changed.
    aa, aai, aak, aax = snapshot(sys.argv[1])
    bb, bbi, bbk, bbx = snapshot(sys.argv[2])
    if (a, ai, ak, ax, b, bi, bk, bx) != (aa, aai, aak, aax, bb, bbi, bbk, bbx):
        raise InventoryHold("inventory_changed_during_probe")
    print(json.dumps({
        "schema": "evercraft.fabric.state-custody-inventory.v1",
        "same_effective_uid": ax[1] == bx[1],
        "same_mount_namespace": ax[2] == bx[2],
        "metadata_view": "resident_proc_root_no_symlink_traversal",
        "standalone": a, "managed": b,
        "same_candidate_store_inode": {k: ai[k] is not None and ai[k] == bi[k] for k in ai},
        "same_signal_key_file_candidate_inode": ak is not None and ak == bk,
        "actual_binding_verified": False, "exclusive_writer_verified": False,
        "secret_values_disclosed": False, "production_mutations": 0, "cutover_authorized": False
    }, indent=2, sort_keys=True))

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # Only fixed internal reason codes are safe; never generic exception text.
        code = str(exc) if isinstance(exc, InventoryHold) else "metadata_probe_failed"
        print(json.dumps({"ok": False, "error_type": type(exc).__name__, "reason": code, "cutover_authorized": False}))
        sys.exit(1)
