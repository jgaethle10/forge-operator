#!/usr/bin/env bash
# Owner-local release promotion; this delivery branch is not the runtime release.
(
set -Eeuo pipefail
umask 077
export OLD="72486550f7f2b66f3e9bc23d1b450537943da595"
export NEW="24880115b818a61896fe7bcadcffc063ead30129"
export TREE="2cd11182a7772658c5ae15b4e86a9ce123443b1c"
export RELEASES="$HOME/.local/share/evercraft/releases/forge-operator"
export TARGET="$RELEASES/$NEW"
REMOTE="https://github.com/jgaethle10/forge-operator.git"
test "$(hostname)" = "NextGen"

echo "=== STAGE IMMUTABLE RELEASE ==="
if [ ! -e "$TARGET" ]; then
  STAGE="$(mktemp -d "$RELEASES/.institutional-stage.XXXXXXXX")"
  git -C "$STAGE" init -q
  git -C "$STAGE" fetch -q --depth=1 --no-tags "$REMOTE" "$NEW"
  git -C "$STAGE" cat-file -e "$NEW^{commit}"
  git -C "$STAGE" checkout --detach -q "$NEW"
  test "$(git -C "$STAGE" rev-parse HEAD)" = "$NEW"
  test "$(git -C "$STAGE" rev-parse 'HEAD^{tree}')" = "$TREE"
  mv -T -n "$STAGE" "$TARGET"
fi
test "$(git -C "$TARGET" rev-parse HEAD)" = "$NEW"
test "$(git -C "$TARGET" rev-parse 'HEAD^{tree}')" = "$TREE"
test -z "$(git -C "$TARGET" status --porcelain)"
echo "IMMUTABLE_RELEASE_STAGED"

python3 -I -u <<'PY'
import os
import json
import time
import stat
import shutil
import hashlib
import tempfile
import subprocess
import urllib.request
from pathlib import Path
from datetime import datetime

home = Path.home()
old = os.environ["OLD"]
new = os.environ["NEW"]
releases = Path(os.environ["RELEASES"])
base = home / ".config/systemd/user"
conf = home / ".config/evercraft"
state = home / ".local/state/evercraft/organism"
unit = "evercraft-local-organism.service"
watch = "evercraft-local-organism-health.service"
timer = "evercraft-local-organism-health.timer"

def hold(reason):
    print("ACTIVATION_HELD=" + reason)
    raise SystemExit(0)

def run(*args, timeout=120, env=None):
    return subprocess.run(
        args, capture_output=True, text=True,
        check=True, timeout=timeout, env=env
    ).stdout.strip()

def ctl(*args):
    return run("systemctl", "--user", *args)

def read(p):
    return json.loads(p.read_bytes())

def digest(p):
    if not p.exists():
        return None
    assert p.is_file() and not p.is_symlink()
    return hashlib.sha256(p.read_bytes()).hexdigest()

def atomic(p, data, mode=0o600):
    fd, tmp = tempfile.mkstemp(dir=p.parent)
    try:
        with os.fdopen(fd, "wb") as f:
            os.fchmod(f.fileno(), mode)
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, p)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)

print("=== EXACT RELEASE CI ===")
if not shutil.which("gh"):
    hold("github_cli_unavailable")

try:
    result = json.loads(run(
        "gh", "api", "--method", "GET",
        "repos/jgaethle10/forge-operator/actions/runs",
        "-f", "head_sha=" + new,
        "-f", "event=pull_request",
        "-f", "per_page=100",
        timeout=30,
        env={**os.environ, "GH_PROMPT_DISABLED": "1"}
    ))
except Exception:
    hold("github_ci_verification_unavailable")

latest = {}
for item in result["workflow_runs"]:
    if item.get("head_sha") != new:
        continue
    name = item["name"]
    if name not in latest or item["id"] > latest[name]["id"]:
        latest[name] = item

required = {
    "Forge checks",
    "Sovereign Source Continuity",
    "Evercraft Wing Courier | encrypted handoff contracts",
    "Evercraft Plumbing - writer and commerce topology",
    "Raven Private Runtime Core",
    "Node 001 field kit",
    "Validate Nexus cross-LLM probes",
    "Kaidance Network 300-second Integration Proof",
    "Evercraft Identity",
    "Kaidance Learning and Circles Source Proof",
    "Systemia University + Evercraft Financial Boundary",
    "Evercraft NodeSeed",
    "Academy participant security acceptance",
    "KAIDANCE frontier field cycle",
    "Evercraft Home sovereignty",
    "Systemia Portfolio Sentinel",
    "Base44 Runtime Debt Inventory",
    "Evercraft Boardroom multi-model runtime",
    "Academy authenticated research browser acceptance",
}
for name in sorted(required):
    row = latest.get(name, {})
    print(name + ": " + str(
        row.get("conclusion") or row.get("status") or "missing"
    ))
if not required.issubset(latest):
    hold("required_ci_missing")
if any(
    r.get("status") != "completed"
    or r.get("conclusion") != "success"
    for r in latest.values()
):
    hold("ci_not_all_green")
print("EXACT_RELEASE_CI_PASS")

def binding(expected):
    assert ctl("is-active", unit) == "active"
    pid = int(ctl("show", unit, "-p", "MainPID", "--value"))
    assert pid > 1
    proc = Path("/proc") / str(pid)
    assert Path(os.readlink(proc / "cwd")) == releases / expected
    env = (proc / "environ").read_bytes().split(b"\0")
    assert b"EVERCRAFT_RELEASE_REF=" + expected.encode() in env
    assert b"SYSTEMIA_KAIDANCE_COMPANY_HEARTBEAT_ENABLED=true" in env
    return pid

def health(expected):
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({})
    )
    for port in (4321, 4322):
        with opener.open(
            f"http://127.0.0.1:{port}/health", timeout=3
        ) as response:
            assert response.status == 200
            data = json.loads(response.read(65536))
        assert data["ok"] is True
        if port == 4322:
            assert data["provider"] == "ollama"
            assert data["model"] == "qwen2.5:1.5b"
            assert data["loopback_only"] is True
            if expected == new:
                assert data["university_training_profile"] == \
                    "university-training-json-v1"

receipt_file = state / "local-organism-receipt.json"
previous = read(receipt_file)
if previous["release_ref"] != old:
    hold("resident_release_changed")
pid = binding(old)
health(old)
assert ctl("is-active", timer) == "active"

protected = [
    base / (unit + ".d") / "95-commercial-research.conf",
    conf / "research-courier.json",
    conf / "research-result-return.json",
]
protected_hashes = {p: digest(p) for p in protected}

def verify_protected():
    for p, expected in protected_hashes.items():
        assert digest(p) == expected

bindings = []
for service in (unit, watch):
    p = base / (service + ".d") / \
        "99-kaidance-owned-release.conf"
    assert p.is_file() and not p.is_symlink()
    original = p.read_bytes()
    assert old.encode() in original
    assert new.encode() not in original
    bindings.append((
        p, original,
        original.replace(old.encode(), new.encode()),
        stat.S_IMODE(p.stat().st_mode)
    ))

backup = Path(tempfile.mkdtemp(
    prefix="institutional-promotion.", dir=base
))
for i, (_, original, updated, _) in enumerate(bindings):
    atomic(backup / f"{i}.original.conf", original)
    atomic(backup / f"{i}.proposed.conf", updated)

def verify(expected, threshold):
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        try:
            current_pid = binding(expected)
            data = read(receipt_file)
            assert data["release_ref"] == expected
            assert data["node_id"] == previous["node_id"]
            started = datetime.fromisoformat(
                data["started_at"].replace("Z", "+00:00")
            ).timestamp()
            assert started >= threshold
            assert receipt_file.stat().st_mtime >= threshold
            for key in ("kaidance", "systemia_core"):
                assert data[key]["state"] == previous[key]["state"]
            health(expected)
            assert binding(expected) == current_pid
            return current_pid
        except Exception:
            time.sleep(3)
    raise RuntimeError("release_health_timeout")

def watchdog(expected):
    result = json.loads(run(
        "node",
        str(releases / expected /
            "systemia/compute/local-organism-health-watch.mjs"),
        "--root", str(state), "--observe-only",
        timeout=20,
        env={**os.environ, "EVERCRAFT_RELEASE_REF": expected}
    ))
    assert result["state"] == "healthy"
    assert result["action"] == "none"
    assert result["release_current"] is True
    assert result["organism_release_ref"] == expected
    assert result["source_release_ref"] == expected

watchdog(old)
print("CURRENT_PRODUCTION_HEALTHY")
print("ROLLBACK_BINDINGS_PRESERVED")
print("COMMERCIAL_AND_COURIER_CONFIG_PRESERVED")
with open("/dev/tty", "w") as tty:
    tty.write(
        "Confirm active workloads are safe to interrupt.\n"
        "Type ACTIVATE to promote the validated release: "
    )
    tty.flush()
with open("/dev/tty", "r") as tty:
    if tty.readline().strip() != "ACTIVATE":
        hold("owner_cancelled")

changed = False
try:
    ctl("stop", timer)
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        if ctl("show", watch, "-p", "ActiveState", "--value") == "inactive":
            break
        time.sleep(2)
    else:
        raise RuntimeError("watchdog_drain_failed")
    assert binding(old) == pid
    verify_protected()
    for p, original, _, _ in bindings:
        assert p.read_bytes() == original
    changed = True
    for p, _, updated, mode in bindings:
        atomic(p, updated, mode)
    ctl("daemon-reload")
    threshold = time.time()
    ctl("restart", unit)
    new_pid = verify(new, threshold)
    watchdog(new)
    verify_protected()
    ctl("start", timer)
    assert ctl("is-active", timer) == "active"
    assert binding(new) == new_pid
except BaseException as error:
    print("PROMOTION_FAILED=" + type(error).__name__)
    try:
        ctl("stop", timer)
        if changed:
            ctl("stop", unit)
            for p, original, _, mode in bindings:
                atomic(p, original, mode)
            ctl("daemon-reload")
            threshold = time.time()
            ctl("start", unit)
            verify(old, threshold)
            watchdog(old)
        ctl("start", timer)
        verify_protected()
        print("PREVIOUS_RELEASE_RESTORED_AND_VERIFIED")
    except BaseException:
        print("ROLLBACK_REQUIRES_OWNER_INTERVENTION")
    raise SystemExit(1)

print("INSTITUTIONAL_RELEASE_ACTIVE")
print("ACTIVE_RELEASE=" + new)
print("STRUCTURED_TRAINING_PROFILE=READY")
print("WATCHDOG_HEALTHY")
print("EXISTING_HEARTBEAT_PRESERVED")
print("COMMERCIAL_AND_COURIER_CONFIG_PRESERVED")
print("NEW_SCHEDULERS=0")
print("NEW_TRAINING_AUTHORITY_GRANTED=0")
PY
)
