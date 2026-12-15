#!/usr/bin/env python3
"""Read-only owner-local inventory. Never prints paths, keys or record names.
Environment/default candidates are not proof of actual in-process bindings.
"""
import json
import os
import pwd
import stat
import sys
from pathlib import Path

def snapshot(pid):
    proc = Path("/proc") / str(int(pid))
    def identity():
        # comm can contain spaces/parentheses; fields after final ')' start at 3.
        tail = (proc / "stat").read_text().rsplit(")", 1)[1].split()
        uid = next(x for x in (proc / "status").read_text().splitlines()
                   if x.startswith("Uid:")).split()
        return (tail[19], int(uid[2]))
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
    def metadata(path, is_file=False):
        result = {"absolute": os.path.isabs(path), "exists": False}
        if not result["absolute"]:
            return result, None
        # No opening of customer records, keys or database contents.
        try:
            st = os.stat(path, follow_symlinks=False)
        except FileNotFoundError:
            return result, None
        except OSError:
            return {**result, "metadata_unavailable": True}, None
        result.update(exists=True, expected_type=(stat.S_ISREG(st.st_mode) if is_file else stat.S_ISDIR(st.st_mode)),
                      symlink=stat.S_ISLNK(st.st_mode), canonical_path=(os.path.realpath(path)==path),
                      owner_matches_effective_uid=st.st_uid==start[1], private_mode=(st.st_mode & 0o077)==0)
        if is_file:
            result["single_link"] = st.st_nlink == 1
        return result, (st.st_dev, st.st_ino)
    # Only compare within the same mount namespace as the inspecting process.
    if os.readlink(proc / "ns/mnt") != os.readlink("/proc/self/ns/mnt"):
        raise RuntimeError("mount_namespace_mismatch")
    stores = {}
    ids = {}
    for name, (key, fallback) in candidates.items():
        selected = get(key)
        result, inode = metadata(selected or fallback)
        stores[name] = {"selection": "environment" if selected else "source_default_candidate", **result}
        ids[name] = inode
    key_file, key_id = metadata(get("EVERCRAFT_SIGNAL_INTAKE_KEY_FILE") or "/var/lib/evercraft/signal-intake/key.b64", True)
    credential_names = ["EVERCRAFT_FINDMYPART_INTAKE_KEY_B64", "EVERCRAFT_SIGNAL_INTAKE_KEY_B64",
                        "EVERCRAFT_PARTNERS_INTAKE_KEY_B64", "EVERCRAFT_NOTIFICATION_INGEST_TOKEN",
                        "EVERCRAFT_NOTIFICATION_BASE_URL", "EVERCRAFT_FINDMYPART_OWNER_PRINCIPAL",
                        "EVERCRAFT_SIGNAL_OWNER_PRINCIPAL", "EVERCRAFT_STUDIO_RELAY_OWNER_PRINCIPAL",
                        "EVERCRAFT_PARTNERS_OWNER_PRINCIPAL"]
    configured = {k: bool(get(k)) for k in credential_names}
    if identity() != start:
        raise RuntimeError("process_identity_changed")
    return {"stores": stores, "signal_key_file_candidate": key_file, "configured": configured}, ids, key_id, start

def main():
    if len(sys.argv) != 3 or any(not x.isdecimal() or int(x) <= 1 for x in sys.argv[1:]):
        raise RuntimeError("two_live_pids_required")
    a, ai, ak, ax = snapshot(sys.argv[1])
    b, bi, bk, bx = snapshot(sys.argv[2])
    if sys.argv[1] == sys.argv[2]:
        raise RuntimeError("distinct_residents_required")
    # Recheck both snapshots; no output if either identity changed.
    aa, aai, aak, aax = snapshot(sys.argv[1])
    bb, bbi, bbk, bbx = snapshot(sys.argv[2])
    if (a, ai, ak, ax, b, bi, bk, bx) != (aa, aai, aak, aax, bb, bbi, bbk, bbx):
        raise RuntimeError("inventory_changed_during_probe")
    print(json.dumps({
        "schema": "evercraft.fabric.state-custody-inventory.v1",
        "same_effective_uid": ax[1] == bx[1],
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
        # Exception text may contain private paths. Output only class.
        print(json.dumps({"ok": False, "error_type": type(exc).__name__, "cutover_authorized": False}))
        sys.exit(1)
