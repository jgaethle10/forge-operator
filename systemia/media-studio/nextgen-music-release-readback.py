#!/usr/bin/env python3
"""Owner-host, read-only release admission readback for a 36-service music candidate.

No process starts, service control, checkout mutations, scheduler, tokens or network.
This checks candidate source integrity and local evidence, NOT deployment authority.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
from datetime import datetime, timezone

SERVICE = "evercraft-local-organism.service"
CONFIG = "systemia/core/resident-services.json"
MUSIC = "kaidance-music-nextgen-review"
COMPANY = "kaidance-company-heartbeat"
WORLDS = "kaidance-worlds-saban-review"
SCHEMA = "evercraft.kaidance.company-heartbeat.v1"
SOURCE_FILES = (
    "systemia/media-studio/nextgen-music-heartbeat.mjs",
    "systemia/media-studio/nextgen-music-heartbeat.workflow.json",
    "systemia/media-studio/nextgen-music-v16-source-pins.json",
    "systemia/media-studio/nextgen-music-stage.sh",
    "systemia/media-studio/NEXTGEN-MUSIC-HEARTBEAT.md",
    "systemia/media-studio/stage-unified-music-integration.sh",
    "tests/nextgen-music-heartbeat.test.mjs",
    ".github/workflows/nextgen-music-heartbeat.yml",
)
ALLOWED_CHANGES = set(SOURCE_FILES) | {CONFIG}
HEALTH_SCHEMA = "evercraft.systemia.resident-supervisor-health.v1"


def git(repo, *args):
    result = subprocess.run(
        ["git", "-C", str(repo), *args],
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        text=True, timeout=12, check=False,
    )
    if result.returncode:
        raise ValueError("git_readback_unavailable")
    # Preserve the leading porcelain status character (space means unstaged).
    return result.stdout.rstrip("\n")


def parse_json(raw, label):
    try:
        obj = json.loads(raw)
        if not isinstance(obj, dict):
            raise ValueError
        return obj
    except (ValueError, TypeError):
        raise ValueError(label + "_invalid") from None


def parse_time(value):
    if not isinstance(value, str):
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return dt.astimezone(timezone.utc) if dt.tzinfo else None
    except ValueError:
        return None


def path_safe_file(file):
    """Reject symlink along the entire input path and world/group readable receipts."""
    file = Path(file).absolute()
    parts = list(file.parts)
    current = Path(parts[0])
    for part in parts[1:]:
        current = current / part
        if current.is_symlink():
            return False
    try:
        meta = file.stat()
        return stat.S_ISREG(meta.st_mode) and meta.st_size <= 1048576 and meta.st_size > 2 and (meta.st_mode & 0o077) == 0
    except OSError:
        return False


def source_candidate(candidate, pin):
    result = {
        "status": "hold",
        "base_commit_matches": False,
        "source_35_to_36_preserved": False,
        "music_optional_only": False,
        "source_delta_allowlisted": False,
        "reason": None,
    }
    try:
        candidate = Path(candidate).absolute()
        if not candidate.is_dir() or candidate.is_symlink():
            raise ValueError("candidate_directory_unavailable")
        root = Path(git(candidate, "rev-parse", "--show-toplevel"))
        if root.resolve() != candidate.resolve():
            raise ValueError("candidate_not_repository_root")
        if git(candidate, "rev-parse", "HEAD") != pin:
            raise ValueError("candidate_commit_mismatch")
        result["base_commit_matches"] = True
        baseline = parse_json(git(candidate, "show", "HEAD:" + CONFIG), "baseline_config")
        integrated = parse_json((candidate / CONFIG).read_text(), "integrated_config")
        old = baseline.get("services")
        new = integrated.get("services")
        if not isinstance(old, list) or not isinstance(new, list) or len(old) != 35 or len(new) != 36:
            raise ValueError("expected_35_plus_one_service_count")
        if new[:35] != old:
            raise ValueError("existing_35_service_definitions_changed")
        keys = [x.get("service_key") for x in new if isinstance(x, dict)]
        if len(keys) != 36 or len(set(keys)) != 36 or COMPANY not in keys or WORLDS not in keys:
            raise ValueError("systemia_company_service_registry_incomplete")
        music = new[-1]
        if (music.get("service_key") != MUSIC or music.get("mode") != "cycle"
                or music.get("cadence_seconds") != 300
                or music.get("optional_when_unconfigured") is not True
                or music.get("env_args", {}).get("--heartbeat") != "SYSTEMIA_MUSIC_COMPANY_HEARTBEAT_FILE"):
            raise ValueError("music_child_not_safe_optional_300s")
        result["source_35_to_36_preserved"] = True
        result["music_optional_only"] = True
        manifest = candidate / music.get("manifest", "")
        executable = candidate / music.get("executable", "")
        if not manifest.is_file() or manifest.is_symlink() or not executable.is_file() or executable.is_symlink():
            raise ValueError("music_manifest_or_worker_missing")
        if parse_json(manifest.read_text(), "music_manifest").get("cadence_seconds") != 300:
            raise ValueError("music_manifest_clock_mismatch")
        for rel in SOURCE_FILES:
            path = candidate / rel
            if not path.is_file() or path.is_symlink():
                raise ValueError("music_source_file_missing_or_symlink")
        changed = git(candidate, "status", "--porcelain", "--untracked-files=all")
        unexpected = []
        for line in changed.splitlines():
            # Only canonical paths are allowed: no renames, names with spaces, or unknown edits.
            if len(line) < 4 or line[3:] not in ALLOWED_CHANGES:
                unexpected.append(line[3:] if len(line) >= 4 else "bad_record")
        if unexpected:
            raise ValueError("candidate_contains_unreviewed_files")
        result["source_delta_allowlisted"] = True
        result["status"] = "source_verified"
        result["reason"] = None
    except (OSError, ValueError, subprocess.TimeoutExpired, KeyError, TypeError) as exc:
        result["reason"] = str(exc)[:110]
    return result


def music_assets(candidate, home):
    result = {"qa_private": False, "qa_hash_matches": False,
              "audio_staging_present": False, "audio_sha256_verified": 0}
    receipt = home / ".local/state/evercraft/music-engineering/v16-registered-sources/V16_REGISTER_QA_RECEIPT.json"
    if path_safe_file(receipt):
        result["qa_private"] = True
        try:
            pins = parse_json(
                (candidate / "systemia/media-studio/nextgen-music-v16-source-pins.json").read_text(),
                "music_source_pins",
            )
            expected = pins.get("qa_receipt_sha256")
            digest = hashlib.sha256(receipt.read_bytes()).hexdigest()
            result["qa_hash_matches"] = bool(expected and digest == expected)
            base = receipt.parent
            outputs = pins.get("output_sha256", {})
            if isinstance(outputs, dict) and len(outputs) == 11:
                for name, expected_sha in outputs.items():
                    # Pin filenames strictly to this private source directory.
                    if not isinstance(name, str) or not re.fullmatch(r"V16_[A-Za-z0-9_.-]+\\.wav", name):
                        continue
                    if not isinstance(expected_sha, str) or not re.fullmatch(r"[0-9a-f]{64}", expected_sha):
                        continue
                    file = base / name
                    if file.is_symlink() or not file.is_file():
                        continue
                    meta = file.stat()
                    if (meta.st_mode & 0o077) or meta.st_size > 250 * 1024 * 1024:
                        continue
                    h = hashlib.sha256()
                    with file.open("rb") as source:
                        for block in iter(lambda: source.read(1024 * 1024), b""):
                            h.update(block)
                    if h.hexdigest() == expected_sha:
                        result["audio_sha256_verified"] += 1
                result["audio_staging_present"] = result["audio_sha256_verified"] == 11
        except (ValueError, OSError):
            pass
    return result


def live_readback(home, systemctl=None, proc_root=Path("/proc")):
    result = {
        "local_organism_active": False, "live_commit": None, "live_service_count": None,
        "live_company_registered": False, "live_music_registered": False,
        "supervisor_health_fresh": False, "supervisor_running": False,
    }
    if systemctl is None:
        try:
            systemctl = subprocess.run(
                ["systemctl", "--user", "show", SERVICE, "-p", "MainPID", "--value"],
                capture_output=True, text=True, timeout=6, check=False,
            ).stdout.strip()
        except (OSError, subprocess.TimeoutExpired):
            systemctl = ""
    try:
        pid = int(systemctl)
        if pid <= 1:
            return result
        proc = proc_root / str(pid)
        argv = (proc / "cmdline").read_bytes()
        if b"systemia/compute/local-organism.mjs" not in argv:
            return result
        live = (proc / "cwd").resolve(strict=True)
        result["local_organism_active"] = True
        result["live_commit"] = git(live, "rev-parse", "HEAD")
        live_cfg = parse_json((live / CONFIG).read_text(), "live_config")
        services = live_cfg.get("services", [])
        result["live_service_count"] = len(services)
        keys = {x.get("service_key") for x in services}
        result["live_company_registered"] = COMPANY in keys
        result["live_music_registered"] = MUSIC in keys
    except (ValueError, OSError, subprocess.TimeoutExpired, KeyError, TypeError):
        pass
    health = home / ".local/state/evercraft/organism/compute/services/systemia-core/supervisor/health.json"
    if path_safe_file(health):
        try:
            data = parse_json(health.read_text(), "supervisor_health")
            dt = parse_time(data.get("observed_at"))
            age = (datetime.now(timezone.utc) - dt).total_seconds() if dt else float("inf")
            result["supervisor_health_fresh"] = data.get("schema") == HEALTH_SCHEMA and -60 <= age <= 900
            result["supervisor_running"] = result["supervisor_health_fresh"] and data.get("running") is True
        except (ValueError, OSError):
            pass
    return result


def receipt_readback(receipt):
    result = {"provided": bool(receipt), "private": False, "fresh_shape": False,
              "transport_attested": False, "authority_attested": False}
    if not receipt or not path_safe_file(receipt):
        return result
    result["private"] = True
    try:
        data = parse_json(Path(receipt).read_text(), "company_receipt")
        dt = parse_time(data.get("observed_at"))
        age = (datetime.now(timezone.utc) - dt).total_seconds() if dt else float("inf")
        result["fresh_shape"] = (
            data.get("schema") == SCHEMA and
            data.get("heartbeat_seconds") == 300 and
            data.get("source_authority") == "github_canonical" and
            isinstance(data.get("tick"), int) and
            data["tick"] == int(dt.timestamp()) // 300 if dt else False
        ) and -60 <= age <= 900 and data.get("production_mutations") == 0
    except (OSError, ValueError, TypeError):
        pass
    # A plausible JSON file or owner-supplied absolute path is not a signed
    # origin/provenance or private forwarding receipt.
    return result


def main():
    ap = argparse.ArgumentParser(description="Read-only NextGen music release gate (NO deployment)")
    ap.add_argument("--candidate", required=True)
    ap.add_argument("--base-pin", required=True)
    ap.add_argument("--company-receipt", default=None)
    args = ap.parse_args()
    if not re.fullmatch(r"[0-9a-f]{40}", args.base_pin):
        ap.error("--base-pin requires 40 lowercase hexadecimal characters")
    home = Path.home()
    candidate = source_candidate(args.candidate, args.base_pin)
    report = {
        "schema": "evercraft.systemia.music-nextgen-release-readback.v1",
        "release_state": "HOLD",
        "candidate": candidate,
        "music_assets": music_assets(Path(args.candidate), home),
        "live_organism": live_readback(home),
        "company_receipt": receipt_readback(args.company_receipt),
        "required_next_gate": "approved_one_body_release_plus_authenticated_company_receipt_binding",
        "production_deployment_authorized": False,
        "live_services_changed": False,
        "schedulers_created": 0,
        "audio_rendered": 0,
    }
    print(json.dumps(report, indent=2, sort_keys=True))
    return 0 if candidate["status"] == "source_verified" else 2


if __name__ == "__main__":
    sys.exit(main())
