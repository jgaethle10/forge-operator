#!/usr/bin/env python3
import hashlib
import pathlib
import tempfile
import unittest

from evercraft_storage_custody_verify import digest_one, verify_transfer


class CustodyVerifyTests(unittest.TestCase):
    def make_roots(self, tmp):
        root = pathlib.Path(tmp)
        src, dest = root / 'originals', root / 'external-copy'
        (src / 'evidence').mkdir(parents=True)
        (dest / 'evidence').mkdir(parents=True)
        return src, dest

    def test_exact_matching_readback_is_not_delete_authority(self):
        with tempfile.TemporaryDirectory() as tmp:
            source, dest = self.make_roots(tmp)
            payload = b'private-evidence'
            (source / 'evidence' / 'sample.bin').write_bytes(payload)
            (dest / 'evidence' / 'sample.bin').write_bytes(payload)
            result = verify_transfer(source, dest, 'evidence/sample.bin')
            self.assertTrue(result['same_content'])
            self.assertEqual(result['source_sha256'], hashlib.sha256(payload).hexdigest())
            self.assertEqual(result['physical_independence'], 'NOT_VERIFIED')
            self.assertEqual(result['encryption'], 'NOT_VERIFIED')
            self.assertFalse(result['safe_to_delete_source'])
            self.assertEqual((source / 'evidence' / 'sample.bin').read_bytes(), payload)

    def test_modified_copy_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            src, dst = self.make_roots(tmp)
            (src / 'evidence' / 'a').write_bytes(b'a')
            (dst / 'evidence' / 'a').write_bytes(b'b')
            self.assertFalse(verify_transfer(src, dst, 'evidence/a')['same_content'])

    def test_expected_digest_mismatch_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            src, dst = self.make_roots(tmp)
            for root in (src, dst):
                (root / 'evidence' / 'a').write_bytes(b'a')
            self.assertFalse(verify_transfer(src, dst, 'evidence/a',
                                             expected_sha256='0'*64)['same_content'])

    def test_symlink_parent_and_leaf_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            src, dst = self.make_roots(tmp)
            (src / 'evidence' / 'a').write_bytes(b'a')
            (src / 'link').symlink_to(src / 'evidence')
            (src / 'evidence' / 'link').symlink_to(src / 'evidence' / 'a')
            with self.assertRaises(OSError):
                digest_one(src, 'link/a', 1024)
            with self.assertRaises(OSError):
                digest_one(src, 'evidence/link', 1024)

    def test_hardlinks_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            src, dst = self.make_roots(tmp)
            (src / 'evidence' / 'a').write_bytes(b'a')
            (src / 'evidence' / 'b').hardlink_to(src / 'evidence' / 'a')
            with self.assertRaises(ValueError):
                digest_one(src, 'evidence/a', 1024)

    def test_path_traversal_and_root_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            src, dst = self.make_roots(tmp)
            for relative in ('../x', '/etc/passwd', 'evidence//a', './a', 'evidence/../x'):
                with self.subTest(path=relative), self.assertRaises(ValueError):
                    digest_one(src, relative, 1024)
            with self.assertRaises(ValueError):
                digest_one(pathlib.Path('/'), 'etc/passwd', 1024)

    def test_hash_cap_rejects_oversize_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            src, dst = self.make_roots(tmp)
            (src / 'evidence' / 'a').write_bytes(b'123456')
            with self.assertRaises(ValueError):
                digest_one(src, 'evidence/a', 5)

    def test_missing_destination_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            src, dst = self.make_roots(tmp)
            (src / 'evidence' / 'a').write_bytes(b'present')
            with self.assertRaises(FileNotFoundError):
                verify_transfer(src, dst, 'evidence/a')


if __name__ == '__main__':
    unittest.main()
