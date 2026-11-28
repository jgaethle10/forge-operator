#!/usr/bin/env python3
import pathlib
import tempfile
import unittest

from evercraft_storage_external_preflight import probe


class ExternalDestinationPreflightTests(unittest.TestCase):
    def test_archived_journals_count_only(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            journal = root / 'journal'
            machine = journal / 'machine'
            machine.mkdir(parents=True)
            (machine / 'system@0001.journal').write_bytes(b'ABCD')
            (machine / 'user@0002.journal').write_bytes(b'123456')
            (machine / 'system.journal').write_bytes(b'ACTIVE')
            (machine / 'secret-key.pem').write_bytes(b'PRIVATE')
            external = root / 'removable'
            (external / 'USB Drive').mkdir(parents=True)
            result = probe(journal, external)
            self.assertEqual(result['archived_journals']['files'], 2)
            self.assertEqual(result['archived_journals']['apparent_bytes'], 10)
            self.assertEqual(result['chromeos_removable_share']['candidate_directories'], 1)
            self.assertNotIn('machine', str(result))
            self.assertNotIn('secret-key', str(result))
            self.assertNotIn('USB Drive', str(result))
            self.assertFalse(result['safe_to_delete_any_source'])
            self.assertFalse(result['verified_backup'])
            self.assertEqual(result['encryption'], 'NOT_VERIFIED')

    def test_does_not_follow_symlinks(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            journal = root / 'journal'
            machine = journal / 'machine'
            machine.mkdir(parents=True)
            source = root / 'secret'
            source.write_bytes(b'PRIVATE')
            (machine / 'stolen@1.journal').symlink_to(source)
            external = root / 'removable'
            external.mkdir()
            (external / 'redirect').symlink_to(machine)
            result = probe(journal, external)
            self.assertEqual(result['archived_journals']['files'], 0)
            self.assertEqual(result['chromeos_removable_share']['candidate_directories'], 0)

    def test_missing_paths_do_not_report_backup(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            result = probe(root / 'missing-journal', root / 'missing-drive')
            self.assertEqual(result['archived_journals']['status'], 'NOT_FOUND')
            self.assertEqual(result['chromeos_removable_share']['status'], 'NOT_FOUND')
            self.assertFalse(result['safe_to_delete_any_source'])

    def test_root_symlink_ignored(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            archive = root / 'real'
            archive.mkdir()
            (root / 'link').symlink_to(archive)
            result = probe(root / 'link', root / 'link')
            self.assertEqual(result['archived_journals']['status'], 'NOT_FOUND')
            self.assertEqual(result['chromeos_removable_share']['status'], 'NOT_FOUND')


if __name__ == '__main__':
    unittest.main()
