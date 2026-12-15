#!/usr/bin/env python3
"""Read-only metadata observation for the two exact legacy Fabric releases.
No file contents, paths, PIDs, credentials, or inode identifiers are emitted.
Reported release identity is not independent source attestation.
"""
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

spec = importlib.util.spec_from_file_location("custody", Path(__file__).with_name("probe-fabric-state-custody.py"))
custody = importlib.util.module_from_spec(spec)
spec.loader.exec_module(custody)

PINS = {
    8787: "de0493bc351bc3aa8bee9f934fe277bce66cfc43",
    18787: "154796f9cc2841667a8f16fe572c18a984d960a3",
}
class Hold(RuntimeError):
    pass

def listener_pid(output, port):
    rows = [line for line in output.splitlines() if line.strip()]
    if len(rows) != 1:
        raise Hold("listener_not_unique")
    columns = rows[0].split()
    if len(columns) < 5 or columns[3] != "127.0.0.1:" + str(port):
        raise Hold("listener_not_exact_loopback")
    pids = set(re.findall(r"pid=(\d+)", rows[0]))
    if len(pids) != 1:
        raise Hold("listener_pid_unavailable_or_shared")
    return int(pids.pop())

def pid_at(port):
    result = subprocess.run(["ss", "-H", "-ltnp", "sport", "=", ":" + str(port)],
                            capture_output=True, text=True, check=True, timeout=5)
    return listener_pid(result.stdout, port)

def health(port):
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs):
            return None
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    with opener.open("http://127.0.0.1:" + str(port) + "/health", timeout=8) as response:
        data = response.read(2 * 1024 * 1024 + 1)
        if len(data) > 2 * 1024 * 1024:
            raise Hold("health_too_large")
    h = json.loads(data)
    if (h.get("ok") is not True or h.get("service") != "evercraft-fabric-local"
        or h.get("source_release_ref_bound") is not True
        or h.get("source_release_ref") != PINS[port]
        or not re.fullmatch(r"fabric_local_[a-f0-9]{20}", str(h.get("instance_id", "")))):
        raise Hold("legacy_source_or_instance_mismatch")
    return (h["source_release_ref"], h["instance_id"])

def visual_candidate(port, argv, env, instance):
    # Exact legacy source: managed Compute does not forward visualStateDir.
    # Direct CLI takes the first --visual-state-dir argument, otherwise env.
    if port == 8787:
        if len(argv) < 2 or Path(argv[1]).name != "fabric-local-runtime.mjs":
            raise Hold("standalone_entrypoint_unconfirmed")
        if "--visual-state-dir" in argv:
            i = argv.index("--visual-state-dir")
            if i + 1 < len(argv) and argv[i + 1]:
                selected = argv[i + 1]
                return "cli_candidate", selected
        if env.get("EVERCRAFT_VISUAL_STATE_DIR"):
            return "environment_candidate", env["EVERCRAFT_VISUAL_STATE_DIR"]
    elif port == 18787:
        if len(argv) < 2 or Path(argv[1]).name != "local-organism.mjs":
            raise Hold("managed_entrypoint_unconfirmed")
    else:
        raise Hold("unexpected_port")
    temp = env.get("TMPDIR") or env.get("TMP") or env.get("TEMP") or "/tmp"
    # Node os.tmpdir removes a trailing slash except for root.
    return "instance_temporary_candidate", os.path.join(temp, "evercraft-visual-desk-" + instance)

def visual_metadata(pid, port, instance, identity):
    proc = Path("/proc") / str(pid)
    argv = [os.fsdecode(v) for v in (proc / "cmdline").read_bytes().split(b"\0") if v]
    env = {os.fsdecode(k): os.fsdecode(v) for k, v in
           (x.split(b"=", 1) for x in (proc / "environ").read_bytes().split(b"\0") if b"=" in x)}
    try:
        selection, candidate = visual_candidate(port, argv, env, instance)
    except Hold as exc:
        return {"selection": "unconfirmed", "resolution": str(exc)}, None
    fd = os.open(proc / "root", os.O_PATH | os.O_DIRECTORY)
    try:
        st = os.fstat(fd)
        if (st.st_dev, st.st_ino) != identity[3:]:
            raise Hold("process_root_changed")
        result, inode = custody.metadata_at_root(fd, candidate, identity[1])
        return {"selection": selection, **result}, inode
    finally:
        os.close(fd)

def observe():
    before = {port: (pid_at(port), health(port)) for port in PINS}
    if before[8787][0] == before[18787][0]:
        raise Hold("distinct_processes_required")
    snapshots = {}
    for port, (pid, (_, instance)) in before.items():
        data, ids, key, identity = custody.snapshot(pid)
        visual, vid = visual_metadata(pid, port, instance, identity)
        snapshots[port] = (data, ids, key, identity, visual, vid)
    for port, (pid, (_, instance)) in before.items():
        data, ids, key, identity = custody.snapshot(pid)
        visual, vid = visual_metadata(pid, port, instance, identity)
        if (data, ids, key, identity, visual, vid) != snapshots[port]:
            raise Hold("metadata_changed_during_probe")
        if (pid_at(port), health(port)) != before[port]:
            raise Hold("listener_or_health_changed")
    a, ai, ak, ax, av, avi = snapshots[8787]
    b, bi, bk, bx, bv, bvi = snapshots[18787]
    return {
        "schema": "evercraft.fabric.legacy-custody-observation.v1",
        "status": "OBSERVED_METADATA_ONLY",
        "standalone": {**a, "visual": av, "reported_release_ref": PINS[8787]},
        "managed": {**b, "visual": bv, "reported_release_ref": PINS[18787]},
        "same_effective_uid": ax[1] == bx[1],
        "same_mount_namespace": ax[2] == bx[2],
        "same_candidate_store_inode": {k: ai[k] is not None and ai[k] == bi[k] for k in ai},
        "same_visual_candidate_inode": avi is not None and avi == bvi,
        "same_signal_key_file_candidate_inode": ak is not None and ak == bk,
        "actual_binding_verified": False,
        "independent_release_attestation_verified": False,
        "exclusive_writer_verified": False,
        "secret_values_disclosed": False,
        "production_mutations": 0,
        "cutover_authorized": False,
    }

def self_test():
    line = 'LISTEN 0 511 127.0.0.1:8787 0.0.0.0:* users:(("node",pid=123,fd=7))'
    assert listener_pid(line, 8787) == 123
    for value in ("", line+"\n"+line, line.replace("127.0.0.1", "0.0.0.0"), line.split(" users:")[0],
                  line.replace("fd=7", "fd=7),(\"node\",pid=456,fd=8")):
        try:
            listener_pid(value, 8787)
        except Hold:
            pass
        else:
            raise AssertionError("unsafe_listener_accepted")
    instance = "fabric_local_" + "a"*20
    direct = ["node", "/fixture/fabric-local-runtime.mjs"]
    managed = ["node", "/fixture/local-organism.mjs"]
    assert visual_candidate(8787, direct+["--visual-state-dir","/explicit"], {"EVERCRAFT_VISUAL_STATE_DIR":"/env"}, instance) == ("cli_candidate","/explicit")
    assert visual_candidate(8787, direct, {"EVERCRAFT_VISUAL_STATE_DIR":"/env"}, instance) == ("environment_candidate","/env")
    assert visual_candidate(18787, managed, {"EVERCRAFT_VISUAL_STATE_DIR":"/ignored","TMPDIR":"/tmp/fixture"}, instance) == ("instance_temporary_candidate","/tmp/fixture/evercraft-visual-desk-"+instance)
    assert visual_candidate(8787, direct, {}, instance) == ("instance_temporary_candidate","/tmp/evercraft-visual-desk-"+instance)
    try:
        visual_candidate(18787, direct, {}, instance)
    except Hold:
        pass
    else:
        raise AssertionError("unexpected_entrypoint_accepted")
    print("11 legacy custody observation assertions PASS")

if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--self-test"]:
            self_test()
        elif not sys.argv[1:]:
            print(json.dumps(observe(), indent=2, sort_keys=True))
        else:
            raise Hold("usage")
    except Exception as exc:
        reason = str(exc) if isinstance(exc, Hold) else "metadata_observation_unavailable"
        print(json.dumps({"status":"HOLD","reason":reason,"production_mutations":0,"cutover_authorized":False}))
        sys.exit(2)
