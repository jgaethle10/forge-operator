#!/usr/bin/env python3
"""Read-only original NodeSeed readiness gate following owner maintenance.

No service changes, environment reads, writes, retries via health-watcher,
or admission. Never accepts systemd-active alone as runtime health.
"""
import argparse
import http.client
import json
from pathlib import Path
import re
import sys
import time
from datetime import datetime, timezone
from urllib.parse import urlsplit


def load_private_receipt(file):
    if file.is_symlink() or not file.is_file():
        raise ValueError("receipt_missing_or_symlink")
    if file.stat().st_size > 1024 * 1024:
        raise ValueError("oversized_receipt")
    with file.open("r", encoding="utf-8") as stream:
        item = json.load(stream)
    if not isinstance(item, dict):
        raise ValueError("receipt_not_object")
    return item


def inspect(state, expected_sha, restarted_after):
    seed = load_private_receipt(state / "compute/nodeseed-receipt.json")
    organism = load_private_receipt(state / "local-organism-receipt.json")
    if organism.get("release_ref") != expected_sha:
        raise ValueError("original_release_receipt_mismatch")
    node_id = seed.get("node_id")
    if not isinstance(node_id, str) or not re.fullmatch(r"[A-Za-z0-9_.-]{2,128}", node_id):
        raise ValueError("node_identity_missing_or_unsafe")
    started = datetime.fromisoformat(str(seed.get("started_at", "")).replace("Z", "+00:00"))
    if started.tzinfo is None:
        raise ValueError("seed_started_at_timezone_missing")
    started_epoch = started.timestamp()
    if started_epoch < restarted_after - 3:
        raise ValueError("stale_seed_receipt")
    if started_epoch > time.time() + 10:
        raise ValueError("seed_receipt_in_future")
    uri = urlsplit(str(seed.get("endpoint", "")))
    if (uri.scheme != "http" or uri.hostname not in ("127.0.0.1", "::1", "localhost")
            or not uri.port or uri.path not in ("", "/") or uri.query or uri.fragment
            or uri.username or uri.password):
        raise ValueError("not_strict_loopback_endpoint")
    connection = http.client.HTTPConnection(uri.hostname, uri.port, timeout=1.4)
    try:
        connection.request("GET", "/v1/health")
        response = connection.getresponse()
        bytes_ = response.read(65537)
        if response.status != 200 or len(bytes_) > 65536:
            raise ValueError("direct_nodeseed_health_http_invalid")
        body = json.loads(bytes_)
    finally:
        connection.close()
    if (not isinstance(body, dict) or body.get("ok") is not True
            or body.get("runtime") != "Evercraft Compute"
            or body.get("node_id") != node_id):
        raise ValueError("node_health_identity_or_runtime_mismatch")
    return True


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--state", type=Path, required=True)
    parser.add_argument("--expected-live-sha", required=True)
    parser.add_argument("--restart-started-epoch", type=float, required=True)
    parser.add_argument("--timeout-seconds", type=float, default=75.0)
    args = parser.parse_args()
    if not re.fullmatch(r"[a-f0-9]{40}", args.expected_live_sha):
        raise SystemExit("HOLD=INVALID_OLD_SOURCE_PIN")
    if not 0.2 <= args.timeout_seconds <= 120:
        raise SystemExit("HOLD=INVALID_READINESS_TIMEOUT")
    deadline = time.monotonic() + args.timeout_seconds
    last = "unavailable"
    for attempt in range(1, 400):
        try:
            if inspect(args.state, args.expected_live_sha, args.restart_started_epoch):
                print("ORIGINAL_DIRECT_NODESEED_READY=TRUE")
                print("ORIGINAL_RELEASE_IDENTITY=VERIFIED")
                print("NODESEED_PROBE_ATTEMPTS=" + str(attempt))
                print("EXISTING_CORE_PORTFOLIO_POLICY=NOT_EVALUATED")
                print("SERVICES_MODIFIED=0")
                return
        except (OSError, ValueError, KeyError, TypeError, OverflowError, TimeoutError,
                json.JSONDecodeError) as error:
            # Print only fixed exception names, never private exception messages.
            last = type(error).__name__
        if time.monotonic() >= deadline:
            break
        time.sleep(min(1.0, max(0.0, deadline - time.monotonic())))
    print("CRITICAL=ORIGINAL_NODESEED_NOT_READY_WITHIN_BOUNDED_WINDOW", file=sys.stderr)
    print("READINESS_ERROR_CLASS=" + last, file=sys.stderr)
    raise SystemExit(2)


if __name__ == "__main__":
    main()
