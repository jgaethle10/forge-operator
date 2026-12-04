"""Owned incremental architecture cache: public fixture, immutable history, no source execution."""
from __future__ import annotations
import hashlib
import json
import os
import shutil
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import systemia_architecture_incremental as inc
import systemia_architecture_scan as scanner


class OwnedIncrementalGraphTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name)
        self.root = self.base / "evercraft-public-heartbeat.testfixture"
        self.root.mkdir()
        (self.root / "GRAPHTIA-PILOT-NOTES.txt").write_text(
            "Evercraft Graphtia isolated pilot (public source snapshot)\n"
            "Pinned revision: " + inc.PIN + "\n"
            "Five explicitly allowlisted public files only.\n",
            encoding="utf-8")
        self.db = self.base / "cache" / "graph.sqlite3"
        self.output = self.base / "graph.json"
        content = {
            inc.FILES[0]: "export const heartbeat = 300;\n",
            inc.FILES[1]: "import {heartbeat} from './kaidance-company-heartbeat.mjs';\n"
                          "export const tick = heartbeat;\n",
            inc.FILES[2]: "export function nextAction(){return 'hold'}\n",
            inc.FILES[3]: "import {heartbeat} from '../systemia/organism/kaidance-company-heartbeat.mjs';\n"
                          "import {tick} from '../systemia/organism/kaidance-company-heartbeat-runner.mjs';\n",
            inc.FILES[4]: "import {nextAction} from '../systemia/organism/kaidance-next-action.mjs';\n",
        }
        for rel, source in content.items():
            path = self.root / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(source, encoding="utf-8")
        (self.root / "SHA256SUMS.txt").write_text(
            "".join(
                hashlib.sha256((self.root / rel).read_bytes()).hexdigest() +
                "  " + rel + "\n" for rel in inc.FILES
            ), encoding="utf-8")

    def scan(self):
        return inc.synchronize(self.root, self.db, self.output)

    def snapshot(self):
        return json.loads(self.output.read_text(encoding="utf-8"))

    def num_revisions(self):
        with sqlite3.connect(self.db) as db:
            return db.execute("SELECT count(*) FROM revisions").fetchone()[0]

    def test_initial_index_parity_and_unchanged_reuses_all_five(self):
        first = self.scan()
        self.assertEqual(first["state"], "UPDATED")
        self.assertEqual(len(first["rescanned"]), 5)
        self.assertEqual(first["reused"], [])
        topology = self.snapshot()
        full = scanner.scan(self.root)
        self.assertEqual(topology["source_revision"], full["source_revision"])
        self.assertEqual(topology["nodes"], full["nodes"])
        self.assertEqual(topology["edges"], full["edges"])
        self.assertEqual(topology["coverage"], full["coverage"])
        self.assertEqual(topology["counts"], full["counts"])
        again = self.scan()
        self.assertEqual(again["state"], "UNCHANGED")
        self.assertEqual(again["revision_id"], first["revision_id"])
        self.assertEqual(len(again["reused"]), 5)
        self.assertEqual(again["rescanned"], [])
        self.assertEqual(self.num_revisions(), 1)

    def test_one_file_edit_then_restore_creates_two_reversible_snapshots(self):
        first = self.scan()
        test_file = self.root / inc.FILES[3]
        original = test_file.read_text()
        test_file.write_text(original + "export const incrementalMarker = heartbeat;\n")
        edited = self.scan()
        self.assertEqual(edited["state"], "UPDATED")
        self.assertEqual(edited["rescanned"], [inc.FILES[3]])
        self.assertEqual(len(edited["reused"]), 4)
        self.assertNotEqual(edited["source_revision"], first["source_revision"])
        self.assertEqual(self.num_revisions(), 2)
        restored_file = test_file.write_text(original)
        self.assertGreater(restored_file, 0)
        restored = self.scan()
        self.assertEqual(restored["state"], "UPDATED")
        self.assertEqual(restored["rescanned"], [inc.FILES[3]])
        self.assertEqual(restored["source_revision"], first["source_revision"])
        self.assertEqual(self.num_revisions(), 3)
        history = inc.historical(self.root, self.db, None)
        self.assertEqual(len(history["history"]), 3)
        old = inc.historical(self.root, self.db, 2)
        self.assertEqual(old["source_revision"], edited["source_revision"])
        self.assertNotEqual(old["source_revision"], restored["source_revision"])

    def test_deleted_and_readded_allowlisted_file_changes_graph(self):
        self.scan()
        disappearing = self.root / inc.FILES[1]
        source = disappearing.read_text()
        disappearing.unlink()
        deleted = self.scan()
        self.assertEqual(deleted["removed"], [inc.FILES[1]])
        self.assertEqual(len(deleted["reused"]), 4)
        self.assertEqual(deleted["counts"]["files"], 4)
        self.assertFalse(any(
            n.get("file_path") == inc.FILES[1] and n["node_type"] == "file"
            for n in self.snapshot()["nodes"]))
        disappearing.write_text(source)
        back = self.scan()
        self.assertEqual(back["added"], [inc.FILES[1]])
        self.assertEqual(back["rescanned"], [inc.FILES[1]])
        self.assertEqual(back["counts"]["files"], 5)
        self.assertEqual(self.num_revisions(), 3)

    def test_symlink_rejected_and_database_unchanged(self):
        self.scan()
        path = self.root / inc.FILES[0]
        path.unlink()
        path.symlink_to(self.root / inc.FILES[2])
        with self.assertRaisesRegex(inc.Hold, "source_symlink_refused"):
            self.scan()
        self.assertEqual(self.num_revisions(), 1)

    def test_mid_scan_source_change_fails_without_advance(self):
        self.scan()
        path = self.root / inc.FILES[0]
        path.write_text("export const heartbeat = 400;\n")
        old_scan_one = inc.scan_one

        def mutate(root, rel):
            response = old_scan_one(root, rel)
            if rel == inc.FILES[0]:
                path.write_text("export const heartbeat = 600;\n")
            return response

        with mock.patch.object(inc, "scan_one", side_effect=mutate):
            with self.assertRaisesRegex(inc.Hold, "source_changed_during_scan"):
                self.scan()
        self.assertEqual(self.num_revisions(), 1)

    def test_fail_closed_missing_origin_and_db_inside_fixture(self):
        with self.assertRaisesRegex(inc.Hold, "destination_inside_indexed_source"):
            inc.synchronize(self.root, self.root / "inside.db")
        notes = self.root / "GRAPHTIA-PILOT-NOTES.txt"
        notes.write_text("Untrusted source\n")
        with self.assertRaisesRegex(inc.Hold, "fixture_origin_pin_not_confirmed"):
            self.scan()
        self.assertFalse(self.db.exists())

    def test_cache_root_binding_blocks_cross_workspace_reuse(self):
        self.scan()
        another = self.base / "other-fixture"
        shutil.copytree(self.root, another)
        with self.assertRaisesRegex(inc.Hold, "cache_bound_to_different_source_root"):
            inc.synchronize(another, self.db)
        self.assertEqual(self.num_revisions(), 1)

    def test_changed_previously_cached_file_is_rechecked_before_commit(self):
        self.scan()
        original_reader = inc.read_source
        target = self.root / inc.FILES[0]
        seen = [0]

        def race(root, rel):
            value = original_reader(root, rel)
            if rel == inc.FILES[0]:
                seen[0] += 1
                if seen[0] == 1:
                    target.write_text("export const heartbeat = 999;\n")
            return value

        with mock.patch.object(inc, "read_source", side_effect=race):
            with self.assertRaisesRegex(inc.Hold, "source_changed_during_scan"):
                self.scan()
        self.assertEqual(self.num_revisions(), 1)

    def test_cli_exports_historical_snapshot_read_only(self):
        script = ROOT / "tools" / "systemia_architecture_incremental.py"
        first = subprocess.run(
            [sys.executable, str(script), "--root", str(self.root),
             "--db", str(self.db), "--export", str(self.output)],
            text=True, capture_output=True, timeout=30)
        self.assertEqual(first.returncode, 0, first.stderr)
        report = json.loads(first.stdout)
        self.assertEqual(report["state"], "UPDATED")
        old_json = self.base / "earlier.json"
        history = subprocess.run(
            [sys.executable, str(script), "--root", str(self.root),
             "--db", str(self.db), "--export-revision", "1",
             "--export", str(old_json)],
            text=True, capture_output=True, timeout=30)
        self.assertEqual(history.returncode, 0, history.stderr)
        self.assertEqual(json.loads(old_json.read_text())["source_revision"],
                         report["source_revision"])
        self.assertEqual(self.num_revisions(), 1)
        self.assertFalse(report["evidence"]["source_code_executed"])


if __name__ == "__main__":
    unittest.main()
