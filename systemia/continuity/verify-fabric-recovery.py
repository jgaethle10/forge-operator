#!/usr/bin/env python3
"""Owner-operated verification of the Fabric v4 GPG recovery candidate.
No extraction, deployment, service operations, scheduler, or archive rename.
Python 3.11+ with SQLite deserialize support and GnuPG are required.
"""
import argparse
import getpass
import gzip
import hashlib
import json
import os
import re
import sqlite3
import stat
import subprocess
import sys
import tarfile
import tempfile

NAMES = {"faie-land-history.sqlite", "va-gravesite-canary.sqlite3"}
MANIFEST = "manifest.json"
TARGETS = {MANIFEST} | {"db-snapshots/" + n for n in NAMES}
MAX_MEMBER = 64 * 1024 * 1024
MAX_MEMBERS = 2_000_000

def require(ok, code):
    if not ok:
        raise ValueError(code)

def sha(f):
    f.seek(0)
    h = hashlib.sha256()
    for block in iter(lambda: f.read(1024 * 1024), b""):
        h.update(block)
    f.seek(0)
    return h.hexdigest()

def verify_stream(stream, expected_members=None, expected_release=None):
    found = {}
    roots = set()
    count = 0
    patterns = {
        "service_state": r"var/lib/evercraft(?:/|$)",
        "configuration": r"etc/evercraft(?:/|$)",
        "owner_state": r"home/[^/]+/\.local/state/evercraft(?:/|$)",
        "source": r"home/[^/]+/\.local/share/evercraft/forge-operator(?:/|$)",
        "preservation": r"home/[^/]+/\.local/share/evercraft/recovery/fabric-source/[^/]+(?:/|$)",
    }
    with gzip.GzipFile(fileobj=stream, mode="rb") as gz:
        with tarfile.open(fileobj=gz, mode="r|") as tar:
            for member in tar:
                count += 1
                require(count <= MAX_MEMBERS, "MEMBER_LIMIT")
                name = member.name.removeprefix("./")
                for key, pattern in patterns.items():
                    if re.match(pattern, name):
                        roots.add(key)
                if name not in TARGETS:
                    continue
                require(name not in found, "DUPLICATE_REQUIRED_MEMBER")
                require(member.isfile() and 0 < member.size <= MAX_MEMBER,
                        "REQUIRED_MEMBER_TYPE_OR_SIZE")
                obj = tar.extractfile(member)
                require(obj is not None, "REQUIRED_MEMBER_UNREADABLE")
                with obj:
                    found[name] = obj.read()
                require(len(found[name]) == member.size, "MEMBER_LENGTH_MISMATCH")
        # Consume gzip through EOF, including CRC/trailer verification.
        while gz.read(1024 * 1024):
            pass
    require(set(found) == TARGETS, "REQUIRED_MEMBERS_MISSING")
    require(roots == set(patterns), "STATE_ROOTS_MISSING")
    require(count > 10, "ARCHIVE_TOO_SMALL")
    if expected_members is not None:
        require(count == expected_members, "MEMBER_COUNT_MISMATCH")
    manifest = json.loads(found[MANIFEST])
    require(manifest.get("schema") == "evercraft.penguin.fabric-recovery.v1",
            "MANIFEST_SCHEMA")
    require(manifest.get("sqlite_mode") == "online_backup", "SQLITE_MODE")
    release = manifest.get("source_release")
    require(isinstance(release, str) and re.fullmatch(r"[0-9a-f]{40}", release),
            "SOURCE_RELEASE_INVALID")
    if expected_release is not None:
        require(release == expected_release, "SOURCE_RELEASE_MISMATCH")
    entries = manifest.get("sqlite")
    require(isinstance(entries, list) and len(entries) == len(NAMES),
            "SQLITE_MANIFEST_COUNT")
    require(all(isinstance(x, dict) for x in entries), "SQLITE_MANIFEST_ENTRY")
    require({x.get("name") for x in entries} == NAMES, "SQLITE_MANIFEST_NAMES")
    for entry in entries:
        key = "db-snapshots/" + entry["name"]
        data = found[key]
        require(entry.get("backup_path") == key, "SQLITE_MANIFEST_PATH")
        require(entry.get("bytes") == len(data), "SQLITE_SIZE_MISMATCH")
        require(entry.get("sha256") == hashlib.sha256(data).hexdigest(),
                "SQLITE_HASH_MISMATCH")
        require(entry.get("integrity") == "ok", "SQLITE_MANIFEST_INTEGRITY")
        require(data.startswith(b"SQLite format 3\x00"), "SQLITE_HEADER")
        db = sqlite3.connect(":memory:")
        try:
            require(hasattr(db, "deserialize"), "SQLITE_DESERIALIZE_UNAVAILABLE")
            db.deserialize(data)
            db.execute("PRAGMA query_only=ON")
            db.execute("PRAGMA trusted_schema=OFF")
            db.execute("PRAGMA temp_store=MEMORY")
            require(db.execute("PRAGMA integrity_check").fetchall() == [("ok",)],
                    "SQLITE_INTEGRITY")
        finally:
            db.close()
    return {"archive_members": count, "required_roots_present": True,
            "sqlite_snapshots_integrity_verified": len(NAMES),
            "manifest_source_release": release}

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("archive")
    p.add_argument("--expected-bytes", type=int)
    p.add_argument("--expected-members", type=int)
    p.add_argument("--expected-release")
    p.add_argument("--expected-sha256")
    args = p.parse_args()
    if args.expected_sha256:
        require(re.fullmatch(r"[0-9a-f]{64}", args.expected_sha256),
                "EXPECTED_SHA_INVALID")
    require(sys.stdin.isatty(), "INTERACTIVE_TERMINAL_REQUIRED")
    fd = os.open(args.archive, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as archive:
        initial = os.fstat(archive.fileno())
        require(stat.S_ISREG(initial.st_mode), "ARCHIVE_NOT_REGULAR")
        if args.expected_bytes is not None:
            require(initial.st_size == args.expected_bytes, "ARCHIVE_SIZE_MISMATCH")
        before = sha(archive)
        if args.expected_sha256:
            require(before == args.expected_sha256, "CIPHERTEXT_SHA_MISMATCH")
        secret = getpass.getpass("Existing backup passphrase: ").encode()
        require(0 < len(secret) <= 1024 and b"\n" not in secret, "PASSPHRASE_LENGTH")
        with tempfile.TemporaryDirectory(prefix="evercraft-gpg-verify-") as ghome:
            r, w = os.pipe()
            try:
                os.write(w, secret + b"\n")
            finally:
                os.close(w)
                del secret
            try:
                proc = subprocess.Popen(
                    ["gpg", "--no-options", "--homedir", ghome, "--batch",
                     "--no-symkey-cache", "--pinentry-mode", "loopback",
                     "--passphrase-fd", str(r), "--decrypt", "--output", "-"],
                    stdin=archive, stdout=subprocess.PIPE,
                    stderr=subprocess.DEVNULL, pass_fds=(r,))
            finally:
                os.close(r)
            try:
                with proc.stdout:
                    result = verify_stream(proc.stdout, args.expected_members,
                                           args.expected_release)
                    require(not proc.stdout.read(1), "UNEXPECTED_TRAILING_PLAINTEXT")
                require(proc.wait() == 0, "GPG_AUTHENTICATED_DECRYPT_FAILED")
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait()
        after = sha(archive)
        final = os.fstat(archive.fileno())
        require(before == after and
                (initial.st_size, initial.st_mtime_ns, initial.st_ctime_ns) ==
                (final.st_size, final.st_mtime_ns, final.st_ctime_ns),
                "ARCHIVE_CHANGED")
        result.update(
            status="READABLE_RECOVERY_CANDIDATE",
            encrypted_bytes=initial.st_size,
            receiver_sha256=before,
            independent_source_ciphertext_hash_matched=bool(args.expected_sha256),
            authenticated_decryption=True,
            archive_unchanged=True,
            filesystem_wide_consistency_verified=False,
            application_restore_performed=False,
            company_recovery_accepted=False,
            production_mutations=0,
        )
        print(json.dumps(result, sort_keys=True))

if __name__ == "__main__":
    try:
        main()
    except (Exception, KeyboardInterrupt) as exc:
        # Avoid printing archive names, database content or exception details.
        code = str(exc) if isinstance(exc, ValueError) and re.fullmatch(
            r"[A-Z_]+", str(exc)) else type(exc).__name__
        print("HOLD: " + code, file=sys.stderr)
        sys.exit(2)
