#!/usr/bin/env python3
import pathlib
import tempfile
import unittest
from evercraft_storage_steward import classify, inventory


class StorageStewardTests(unittest.TestCase):
    def test_protect_data_even_in_cache(self):
        checks = {
            '/tmp/fmp/state/opportunity.sqlite3': 'PRESERVE',
            '/tmp/fmp/.git/objects/data': 'PRESERVE',
            '/tmp/fmp/backups/customer.json': 'PRESERVE',
            '/home/me/.npm/_cacache/content': 'REVIEW_REBUILDABLE_CACHE',
            '/home/me/.cache/pip/http': 'REVIEW_REBUILDABLE_CACHE',
            '/tmp/fmp/storage/engineering/run-1/data.bin': 'REVIEW_NOT_APPROVED',
            '/tmp/fmp/customer_data.mp4': 'PRESERVE_UNKNOWN',
            '/tmp/fmp/archive/client_secret.key': 'PRESERVE',
            '/tmp/fmp/engineering/api_key.json': 'PRESERVE',
            '/tmp/fmp/engineering/db.sqlite3-wal': 'PRESERVE',
            '/tmp/fmp/engineering/evidence/tape.mp4': 'PRESERVE',
            '/tmp/fmp/.cache/uv/private_key.txt': 'PRESERVE',
        }
        for path, expected in checks.items():
            self.assertEqual(classify(pathlib.Path(path)), expected, path)

    def test_read_only_and_private_redaction(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            (root / 'engineering').mkdir()
            work = root / 'engineering' / 'work.bin'
            work.write_bytes(b'work')
            (root / 'engineering' / 'client_secret.json').write_text('TOP_SECRET')
            (root / '.git').mkdir()
            (root / '.git' / 'objects').write_bytes(b'preserve')
            (root / 'link').symlink_to(root / 'engineering')
            result = inventory(root, 100, 5, 4, 10)
            self.assertEqual(result['mode'], 'READ_ONLY_NO_COPY_NO_DELETE')
            self.assertFalse(result['partial'])
            self.assertEqual(result['skipped_symlinks'], 1)
            self.assertEqual(result['regular_files'], 2)
            self.assertTrue(result['largest_review_candidates'])
            serialized = str(result)
            self.assertNotIn('work.bin', serialized)
            self.assertNotIn('client_secret', serialized)
            self.assertNotIn('TOP_SECRET', serialized)
            self.assertEqual(work.read_bytes(), b'work')
            self.assertTrue((root / '.git' / 'objects').exists())

    def test_opt_in_names_only_for_review_candidates(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            (root / 'engineering').mkdir()
            (root / 'engineering' / 'build.bin').write_bytes(b'work')
            (root / 'engineering' / 'access_token.json').write_bytes(b'secret')
            result = inventory(root, 100, 5, 4, 10, show_paths=True)
            shown = str(result['largest_review_candidates'])
            self.assertIn('build.bin', shown)
            self.assertNotIn('access_token', shown)

    def test_bounded_scan(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            for i in range(10):
                (root / f'file{i}').write_text('data')
            result = inventory(root, 3, 5, 4, 10)
            self.assertTrue(result['partial'])
            self.assertLessEqual(result['entries_examined'], 3)

    def test_symlink_root_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            (root / 'linked').symlink_to(root)
            with self.assertRaises(ValueError):
                inventory(root / 'linked', 100, 5, 4, 10)

    def test_home_and_root_rejected(self):
        with self.assertRaises(ValueError):
            inventory(pathlib.Path('/'), 100, 5, 4, 10)
        with self.assertRaises(ValueError):
            inventory(pathlib.Path.home(), 100, 5, 4, 10)


if __name__ == '__main__':
    unittest.main()
