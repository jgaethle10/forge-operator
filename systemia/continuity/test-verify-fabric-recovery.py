"""Synthetic tests; no owner archive, keys, or services are used."""
import gzip
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import sqlite3
import tarfile
import unittest

spec = importlib.util.spec_from_file_location("verifier", Path(__file__).with_name("verify-fabric-recovery.py"))
v = importlib.util.module_from_spec(spec)
spec.loader.exec_module(v)

RELEASE = "a" * 40
ROOTS = [
    "var/lib/evercraft/state",
    "etc/evercraft/config",
    "home/fixture/.local/state/evercraft/state",
    "home/fixture/.local/share/evercraft/forge-operator/source",
    "home/fixture/.local/share/evercraft/recovery/fabric-source/example/record",
]

def fixture(*, bad_hash=False, bad_database=False, omit=None, duplicate=False):
    db = sqlite3.connect(":memory:")
    db.execute("CREATE TABLE evidence (value TEXT)")
    db.execute("INSERT INTO evidence VALUES ('synthetic')")
    db.commit()
    data = db.serialize()
    db.close()
    if bad_database:
        data = data[:100]
    entries = [
        dict(name=n, backup_path="db-snapshots/" + n, bytes=len(data),
             sha256="0"*64 if bad_hash else hashlib.sha256(data).hexdigest(),
             integrity="ok")
        for n in sorted(v.NAMES)
    ]
    members = [(name, b"synthetic") for name in ROOTS]
    members += [(f"extra-{i}", b"test") for i in range(8)]
    members += [(e["backup_path"], data) for e in entries]
    members += [("manifest.json", json.dumps(dict(
        schema="evercraft.penguin.fabric-recovery.v1",
        source_release=RELEASE, sqlite_mode="online_backup", sqlite=entries
    )).encode())]
    if duplicate:
        members.append(members[-1])
    members = [(n, b) for n, b in members if n != omit]
    dest = io.BytesIO()
    with gzip.GzipFile(fileobj=dest, mode="wb") as gz:
        with tarfile.open(fileobj=gz, mode="w|") as tar:
            for name, data in members:
                m = tarfile.TarInfo(name)
                m.size = len(data)
                tar.addfile(m, io.BytesIO(data))
    return dest.getvalue(), len(members)

class VerifyFabricRecovery(unittest.TestCase):
    def test_valid(self):
        blob, count = fixture()
        out = v.verify_stream(io.BytesIO(blob), count, RELEASE)
        self.assertEqual(out["sqlite_snapshots_integrity_verified"], 2)
        self.assertEqual(out["archive_members"], count)

    def test_wrong_hash(self):
        blob, _ = fixture(bad_hash=True)
        with self.assertRaisesRegex(ValueError, "SQLITE_HASH_MISMATCH"):
            v.verify_stream(io.BytesIO(blob))

    def test_invalid_database_even_with_matching_hash(self):
        blob, _ = fixture(bad_database=True)
        with self.assertRaises((sqlite3.DatabaseError, ValueError)):
            v.verify_stream(io.BytesIO(blob))

    def test_missing_snapshot(self):
        blob, _ = fixture(omit="db-snapshots/faie-land-history.sqlite")
        with self.assertRaisesRegex(ValueError, "REQUIRED_MEMBERS_MISSING"):
            v.verify_stream(io.BytesIO(blob))

    def test_missing_root(self):
        blob, _ = fixture(omit=ROOTS[0])
        with self.assertRaisesRegex(ValueError, "STATE_ROOTS_MISSING"):
            v.verify_stream(io.BytesIO(blob))

    def test_duplicate_manifest(self):
        blob, _ = fixture(duplicate=True)
        with self.assertRaisesRegex(ValueError, "DUPLICATE_REQUIRED_MEMBER"):
            v.verify_stream(io.BytesIO(blob))

    def test_wrong_release(self):
        blob, _ = fixture()
        with self.assertRaisesRegex(ValueError, "SOURCE_RELEASE_MISMATCH"):
            v.verify_stream(io.BytesIO(blob), expected_release="b"*40)

    def test_wrong_count(self):
        blob, count = fixture()
        with self.assertRaisesRegex(ValueError, "MEMBER_COUNT_MISMATCH"):
            v.verify_stream(io.BytesIO(blob), expected_members=count+1)

    def test_truncated_gzip(self):
        blob, _ = fixture()
        with self.assertRaises((EOFError, OSError, tarfile.TarError)):
            v.verify_stream(io.BytesIO(blob[:-8]))

if __name__ == "__main__":
    unittest.main()
