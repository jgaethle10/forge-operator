#!/usr/bin/env python3
"""Evercraft-owned incremental architecture cache for the bounded public Graphtia fixture.

Explicit one-shot command. No watch loop, service, code execution or production scan.
Uses the pre-existing Systemia scanner for changed files only; stores graph revisions
in a local SQLite file outside the indexed source tree.
"""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
import tempfile

import systemia_architecture_scan as scanner

VERSION = "systemia-architecture-incremental/0.1"
PIN = "19e22bf941df9ed4dec9527409bb391f2e975d76"
FILES = (
    "systemia/organism/kaidance-company-heartbeat.mjs",
    "systemia/organism/kaidance-company-heartbeat-runner.mjs",
    "systemia/organism/kaidance-next-action.mjs",
    "tests/kaidance-company-heartbeat.test.mjs",
    "tests/kaidance-next-action.test.mjs",
)
MAX_FILE_BYTES = 1024 * 1024
MAX_DB_BYTES = 100 * 1024 * 1024


class Hold(RuntimeError):
    pass


def digest_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def text_json(value: object) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


def within(child: Path, parent: Path) -> bool:
    return child == parent or parent in child.parents


def ensure_no_symlinks(root: Path, rel: str) -> Path:
    if rel not in FILES:
        raise Hold("file_not_in_pinned_five_file_scope")
    current = root
    for part in rel.split("/"):
        current = current / part
        if current.is_symlink():
            raise Hold("source_symlink_refused")
    return current


def read_source(root: Path, rel: str) -> bytes | None:
    path = ensure_no_symlinks(root, rel)
    try:
        mode = path.lstat().st_mode
    except FileNotFoundError:
        return None  # Deletion is a valid incremental event for an allowlisted file.
    if not stat.S_ISREG(mode):
        raise Hold("source_not_regular_file")
    if path.stat().st_size > MAX_FILE_BYTES:
        raise Hold("source_file_too_large")
    data = path.read_bytes()
    if len(data) > MAX_FILE_BYTES:
        raise Hold("source_file_too_large")
    try:
        data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise Hold("source_must_be_utf8") from exc
    return data


def validate_fixture(root: Path) -> Path:
    if not root.is_absolute() or root.is_symlink() or not root.is_dir():
        raise Hold("absolute_nonsymlink_fixture_directory_required")
    root = root.resolve()
    notes = root / "GRAPHTIA-PILOT-NOTES.txt"
    sums = root / "SHA256SUMS.txt"
    if notes.is_symlink() or sums.is_symlink():
        raise Hold("fixture_marker_symlink_refused")
    if not notes.is_file() or not sums.is_file():
        raise Hold("fixture_marker_missing")
    text = notes.read_text(encoding="utf-8")
    if "Five explicitly allowlisted public files only." not in text or (
        "Pinned revision: " + PIN
    ) not in text:
        raise Hold("fixture_origin_pin_not_confirmed")
    listed: dict[str, str] = {}
    for line in sums.read_text(encoding="utf-8").splitlines():
        match = re.fullmatch(r"([a-f0-9]{64})\s+([A-Za-z0-9_./-]+)", line)
        if match is None or match.group(2) in listed:
            raise Hold("invalid_or_duplicate_fixture_manifest")
        listed[match.group(2)] = match.group(1)
    if sorted(listed) != sorted(FILES):
        raise Hold("public_fixture_allowlist_mismatch")
    # The original hashes are provenance, not a requirement that changed files
    # stay identical: this engine must be able to detect modifications/deletions.
    return root


def safe_destination(root: Path, dest: Path) -> Path:
    if not dest.is_absolute() or dest.is_symlink():
        raise Hold("absolute_nonsymlink_destination_required")
    dest = dest.resolve()
    if within(dest, root):
        raise Hold("destination_inside_indexed_source_refused")
    if dest.parent.is_symlink():
        raise Hold("destination_parent_symlink_refused")
    dest.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if dest.is_symlink():
        raise Hold("destination_symlink_refused")
    return dest


def scan_one(root: Path, rel: str) -> dict:
    path = ensure_no_symlinks(root, rel)
    nodes, edges, coverage, warnings = {}, {}, [], []
    if path.suffix.lower() == ".py":
        scanner.scan_python(root, path, nodes, edges, coverage, warnings)
    else:
        scanner.scan_js_family(root, path, nodes, edges, coverage)
    return {
        "nodes": [nodes[key] for key in sorted(nodes)],
        "edges": [edges[key] for key in sorted(edges)],
        "coverage": coverage,
        "warnings": warnings,
    }


def assemble(root: Path, records: dict[str, dict]) -> dict:
    nodes, edges, coverage, warnings = {}, {}, [], []
    for rel in sorted(records):
        item = records[rel]["scan"]
        for node in item["nodes"]:
            nodes[node["node_key"]] = node
        for edge in item["edges"]:
            edges[edge["edge_key"]] = edge
        coverage.extend(item["coverage"])
        warnings.extend(item["warnings"])
    material = "\n".join(sorted(
        f"{node.get('file_path')}:{node.get('content_hash')}"
        for node in nodes.values() if node.get("node_type") == "file"
    ))
    return {
        "scanner_version": scanner.VERSION,
        "incremental_version": VERSION,
        "root_scope": str(root),
        "source_revision": scanner.digest(material),
        "scan_mode": "static_only",
        "evidence_boundary": {
            "executes_scanned_code": False,
            "claims_runtime_behavior": False,
            "declares_graph_complete": False,
            "scan_scope": "five-file-public-fixture-only",
            "source_revision_is_signed_git_commit": False,
            "reuses_unchanged_file_graphs": True,
            "js_ts_coverage": "conservative_literal_imports_partial",
        },
        "counts": {
            "nodes": len(nodes), "edges": len(edges),
            "files": len(records), "code_files": len(records),
            "manifest_files": 0, "warnings": len(warnings),
        },
        "nodes": [nodes[key] for key in sorted(nodes)],
        "edges": [edges[key] for key in sorted(edges)],
        "coverage": sorted(coverage, key=lambda row: row["file_path"]),
        "warnings": sorted(warnings, key=lambda row: (
            row["file_path"], row["line"], row["message"]
        )),
    }


def init_db(conn: sqlite3.Connection) -> None:
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    if version not in (0, 1):
        raise Hold("unsupported_cache_schema")
    conn.execute(
        "CREATE TABLE IF NOT EXISTS file_cache ("
        "path TEXT PRIMARY KEY, byte_hash TEXT NOT NULL, scan_json TEXT NOT NULL)"
    )
    conn.execute(
        "CREATE TABLE IF NOT EXISTS revisions ("
        "id INTEGER PRIMARY KEY AUTOINCREMENT,"
        "created_utc TEXT NOT NULL, source_revision TEXT NOT NULL,"
        "topology_json TEXT NOT NULL, change_json TEXT NOT NULL)"
    )
    conn.execute("CREATE TABLE IF NOT EXISTS scope_binding (identity INTEGER PRIMARY KEY CHECK(identity=1), root TEXT NOT NULL)")
    conn.execute("PRAGMA user_version=1")


def write_json_out(path: Path, payload: dict) -> None:
    handle, temp = tempfile.mkstemp(prefix=".owned-graph-", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as out:
            out.write(json.dumps(payload, sort_keys=True, indent=2) + "\n")
            out.flush()
            os.fsync(out.fileno())
        os.replace(temp, path)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def synchronize(root: Path, db: Path, export: Path | None = None) -> dict:
    root = validate_fixture(root)
    db = safe_destination(root, db)
    if export is not None:
        export = safe_destination(root, export)
        if export == db:
            raise Hold("export_overwrites_database_refused")
    if db.exists() and db.stat().st_size > MAX_DB_BYTES:
        raise Hold("cache_size_limit_reached")
    with sqlite3.connect(db, timeout=5) as conn:
        conn.execute("BEGIN IMMEDIATE")
        init_db(conn)
        scope = conn.execute("SELECT root FROM scope_binding WHERE identity=1").fetchone()
        if scope is not None and scope[0] != str(root):
            raise Hold("cache_bound_to_different_source_root")
        if scope is None:
            conn.execute("INSERT INTO scope_binding(identity,root) VALUES (1,?)", (str(root),))
        old = {
            row[0]: {"hash": row[1], "scan": json.loads(row[2])}
            for row in conn.execute("SELECT path,byte_hash,scan_json FROM file_cache")
        }
        if any(rel not in FILES for rel in old):
            raise Hold("cached_scope_mismatch")
        current = {}
        seen_hashes = {}
        rescanned = []
        removed = []
        reused = []
        added = []
        for rel in FILES:
            data = read_source(root, rel)
            seen_hashes[rel] = None if data is None else digest_bytes(data)
            if data is None:
                if rel in old:
                    removed.append(rel)
                continue
            hash_now = digest_bytes(data)
            if rel in old and old[rel]["hash"] == hash_now:
                current[rel] = old[rel]
                reused.append(rel)
                continue
            parsed = scan_one(root, rel)
            # Detect a mid-scan edit, including deletion. No stale mixed revision.
            if read_source(root, rel) != data:
                raise Hold("source_changed_during_scan")
            current[rel] = {"hash": hash_now, "scan": parsed}
            rescanned.append(rel)
            if rel not in old:
                added.append(rel)
        # Check all five files again, including unchanged cached files, to refuse
        # a mixed snapshot if anything moved between hash/read and commit.
        for rel in FILES:
            latest = read_source(root, rel)
            latest_hash = None if latest is None else digest_bytes(latest)
            if seen_hashes[rel] != latest_hash:
                raise Hold("source_changed_during_scan")
        topology = assemble(root, current)
        changed = bool(rescanned or removed or not conn.execute(
            "SELECT 1 FROM revisions LIMIT 1"
        ).fetchone())
        if changed:
            conn.execute("DELETE FROM file_cache")
            conn.executemany(
                "INSERT INTO file_cache (path,byte_hash,scan_json) VALUES (?,?,?)",
                [(rel, current[rel]["hash"], text_json(current[rel]["scan"]))
                 for rel in sorted(current)]
            )
            timestamp = datetime.now(timezone.utc).isoformat()
            cursor = conn.execute(
                "INSERT INTO revisions "
                "(created_utc,source_revision,topology_json,change_json) "
                "VALUES (?,?,?,?)",
                (timestamp, topology["source_revision"], text_json(topology),
                 text_json({"rescanned": rescanned, "removed": removed}))
            )
            revision = cursor.lastrowid
        else:
            revision = conn.execute(
                "SELECT id FROM revisions ORDER BY id DESC LIMIT 1"
            ).fetchone()[0]
        conn.commit()
    if export is not None:
        write_json_out(export, topology)
    return {
        "schema": VERSION, "state": "UPDATED" if changed else "UNCHANGED",
        "revision_id": revision, "source_revision": topology["source_revision"],
        "index_mode": ("bootstrap_allowlist" if changed and len(old) == 0
                       else "selective_delta" if changed else "cache_reuse"),
        "rescanned": rescanned, "removed": removed, "reused": reused,
        "added": added, "counts": topology["counts"],
        "topology_exported": export is not None,
        "evidence": {
            "source_scope": "pinned_public_five_file_fixture",
            "full_repository_scan_performed": False,
            "unchanged_file_graphs_reused": True,
            "source_code_executed": False,
            "application_tests_executed": False,
            "production_modified": False,
            "saban_live_binding_changed": False,
            "scheduler_created": False,
            "snapshot_revision_is_live_runtime_proof": False,
        },
    }


def historical(root: Path, db: Path, revision: int | None) -> dict:
    root = validate_fixture(root)
    if not db.is_absolute() or db.is_symlink() or within(db.resolve(), root):
        raise Hold("unsafe_cache_path")
    if not db.is_file():
        raise Hold("no_owned_cache_found")
    # Read-only URI. No schema creation, write, source scan, or auto recovery.
    with sqlite3.connect("file:" + str(db) + "?mode=ro", uri=True) as conn:
        if revision is not None:
            row = conn.execute(
                "SELECT topology_json FROM revisions WHERE id=?", (revision,)
            ).fetchone()
            if row is None:
                raise Hold("snapshot_revision_not_found")
            return json.loads(row[0])
        rows = conn.execute(
            "SELECT id,created_utc,source_revision,change_json "
            "FROM revisions ORDER BY id DESC LIMIT 50"
        ).fetchall()
        return {
            "schema": VERSION, "mode": "history_latest_50",
            "history": [
                {"revision_id": row[0], "created_utc": row[1],
                 "source_revision": row[2], "changes": json.loads(row[3])}
                for row in rows
            ],
        }


def main() -> int:
    os.umask(0o077)
    arg = argparse.ArgumentParser()
    arg.add_argument("--root", type=Path, required=True)
    arg.add_argument("--db", type=Path, required=True)
    arg.add_argument("--export", type=Path)
    arg.add_argument("--history", action="store_true")
    arg.add_argument("--export-revision", type=int)
    args = arg.parse_args()
    try:
        if args.history and args.export_revision is not None:
            raise Hold("choose_history_or_revision")
        if args.history or args.export_revision is not None:
            result = historical(args.root, args.db, args.export_revision)
            if args.export is not None:
                root = validate_fixture(args.root)
                write_json_out(safe_destination(root, args.export), result)
                print(text_json({"schema": VERSION, "state": "EXPORTED_HISTORY"}))
            else:
                print(json.dumps(result, indent=2, sort_keys=True))
        else:
            print(json.dumps(synchronize(args.root, args.db, args.export),
                             indent=2, sort_keys=True))
        return 0
    except (Hold, OSError, sqlite3.Error, ValueError, json.JSONDecodeError) as exc:
        print(text_json({"schema": VERSION, "state": "HOLD",
                         "reason": str(exc)[:240]}))
        return 3


if __name__ == "__main__":
    raise SystemExit(main())
