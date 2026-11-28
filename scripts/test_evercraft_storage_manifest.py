#!/usr/bin/env python3
"""No-delete tests for Storage Steward review manifest."""
import pathlib
import tempfile
import unittest

from evercraft_storage_manifest import inspect_candidate, prepare_manifest, safe_root


class StorageManifestTests(unittest.TestCase):
    def test_private_manifest_and_verified_small_hash(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp) / 'engineering'
            (root / 'build').mkdir(parents=True)
            (root / 'build' / 'fixture.bin').write_bytes(b'abc')
            result = prepare_manifest(root, ['build/fixture.bin'], hash_max_bytes=1024)
            self.assertEqual(result['authorization'], 'NONE')
            self.assertEqual(result['mode'], 'PROPOSAL_ONLY_NO_DELETE_NO_COPY')
            self.assertNotIn('fixture.bin', str(result))
            row = result['candidates'][0]
            self.assertEqual(row['disposition'], 'HOLD_REQUIRES_PROVENANCE_AND_BACKUP')
            self.assertEqual(row['content_sha256'],
                             'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
            self.assertEqual((root / 'build' / 'fixture.bin').read_bytes(), b'abc')

    def test_protected_and_unknown_remain_held(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp) / 'work'
            root.mkdir()
            (root / 'client_secret.json').write_text('not for deletion')
            (root / 'random.bin').write_bytes(b'data')
            result = prepare_manifest(root, ['client_secret.json', 'random.bin'])
            dispositions = [row['disposition'] for row in result['candidates']]
            self.assertEqual(dispositions,
                             ['PRESERVE_DO_NOT_REMOVE', 'PRESERVE_UNKNOWN_DO_NOT_REMOVE'])
            self.assertNotIn('client_secret', str(result))

    def test_symlink_file_and_ancestor_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp) / 'work'
            root.mkdir()
            (root / 'real').mkdir()
            (root / 'real' / 'item').write_text('x')
            (root / 'alias').symlink_to(root / 'real')
            (root / 'pointer').symlink_to(root / 'real' / 'item')
            with self.assertRaises(ValueError):
                prepare_manifest(root, ['alias/item'])
            with self.assertRaises(ValueError):
                prepare_manifest(root, ['pointer'])

    def test_no_traversal_or_root_wide(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp) / 'work'
            root.mkdir()
            for name in ('../outside', '/etc/passwd', './file', 'folder//file', ''):
                with self.subTest(name=name), self.assertRaises(ValueError):
                    inspect_candidate(root, name)
            with self.assertRaises(ValueError):
                safe_root(pathlib.Path('/'))
            with self.assertRaises(ValueError):
                safe_root(pathlib.Path.home())

    def test_hardlink_and_duplicate_guard(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp) / 'work'
            root.mkdir()
            (root / 'file').write_bytes(b'abc')
            (root / 'also').hardlink_to(root / 'file')
            with self.assertRaises(ValueError):
                prepare_manifest(root, ['file'])
            with self.assertRaises(ValueError):
                prepare_manifest(root, ['file', 'file'])

    def test_hash_cap_no_partial_digest(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp) / 'work'
            root.mkdir()
            (root / 'big').write_bytes(b'0123456789')
            row = prepare_manifest(root, ['big'], hash_max_bytes=4)['candidates'][0]
            self.assertEqual(row['content_hash_state'], 'SKIPPED_EXCEEDS_LIMIT')
            self.assertIsNone(row['content_sha256'])

    def test_cache_is_review_only_not_delete_authority(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp) / 'home'
            cache = root / '.npm' / '_cacache'
            cache.mkdir(parents=True)
            (cache / 'c').write_bytes(b'cache')
            result = prepare_manifest(root, ['.npm/_cacache/c'])
            self.assertEqual(result['candidates'][0]['disposition'],
                             'REVIEW_REBUILDABLE_NOT_APPROVED')
            self.assertEqual(result['authorization'], 'NONE')


if __name__ == '__main__':
    unittest.main()
