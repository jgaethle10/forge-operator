import importlib.util
import json
import os
from pathlib import Path
import stat
import subprocess
import tempfile
import unittest
from unittest import mock

SKILL = Path(__file__).resolve().parents[1] / 'systemia/compute/becoming-nextgen-recovery-snapshot.py'
spec = importlib.util.spec_from_file_location('recovery', SKILL)
recovery = importlib.util.module_from_spec(spec)
spec.loader.exec_module(recovery)


class SnapshotTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.state = self.root / 'state'
        self.units = self.root / 'units'
        self.live = self.root / 'repo'
        self.output = self.root / 'private-backup'
        self.config = self.root / 'config' / 'local-organism.env'
        for p in (self.state, self.units, self.live, self.config.parent):
            p.mkdir(mode=0o700)
        (self.state / 'nested').mkdir()
        (self.state / 'empty').mkdir()
        (self.state / 'nested' / 'value.json').write_text('{"secret":"never-print-me"}')
        os.chmod(self.state, 0o700)
        self.config.write_text('TOP_SECRET=never-print-this\n')
        os.chmod(self.config, 0o600)
        for name in recovery.UNITS:
            (self.units / name).write_text('[Service]\nExecStart=/bin/true\n')
        subprocess.run(['git', 'init', '-q', str(self.live)], check=True)
        (self.live / 'readme').write_text('production')
        subprocess.run(['git', '-C', str(self.live), 'add', 'readme'], check=True)
        subprocess.run(['git', '-C', str(self.live), '-c','user.name=Test',
                        '-c','user.email=test@example.com','commit','-qm','init'],check=True)
        self.sha = subprocess.check_output(
            ['git','-C',str(self.live),'rev-parse','HEAD'],text=True).strip()

    def perform(self):
        # In a CI sandbox, mock the nonroot caller rather than touching a real service.
        with mock.patch.object(recovery.os, 'geteuid', return_value=1000):
            recovery.snapshot(state=self.state,config=self.config,units=self.units,
                              live=self.live,output=self.output,expected=self.sha)

    def test_private_archive_and_offline_restoration_without_live_mutation(self):
        before=(self.state/'nested'/'value.json').read_bytes()
        self.perform()
        backups=list(self.output.glob('recovery-*'))
        self.assertEqual(len(backups),1)
        backup=backups[0]
        self.assertEqual(stat.S_IMODE(backup.stat().st_mode),0o700)
        self.assertEqual(stat.S_IMODE((backup/'snapshot.tar').stat().st_mode),0o600)
        self.assertEqual(stat.S_IMODE((backup/'manifest.json').stat().st_mode),0o600)
        m=json.loads((backup/'manifest.json').read_text())
        self.assertTrue(m['offline_restore_bytes_verified'])
        self.assertFalse(m['application_consistent'])
        self.assertFalse(m['off_device_copy_verified'])
        self.assertEqual(m['file_count'],5)
        self.assertEqual(m['directory_count'],3)
        self.assertIn('state/empty',m['directories'])
        self.assertEqual((self.state/'nested'/'value.json').read_bytes(),before)
        self.assertEqual(self.config.read_text(),'TOP_SECRET=never-print-this\n')
        self.assertEqual(list(backup.glob('restore-rehearsal')),[])

    def test_symlinks_rejected(self):
        (self.state/'nested'/'bad').symlink_to(self.config)
        with self.assertRaises(RuntimeError): self.perform()
        self.assertFalse(list(self.output.glob('recovery-*')))
        self.assertFalse(list(self.output.glob('.partial*')))

    def test_mismatched_live_commit_is_refused(self):
        self.sha='0'*40
        with self.assertRaisesRegex(RuntimeError,'running_source_pin_changed'):
            self.perform()
        self.assertFalse(self.output.exists())

    def test_exposed_config_is_refused(self):
        os.chmod(self.config,0o644)
        with self.assertRaisesRegex(RuntimeError,'private_file_exposed'):
            self.perform()

    def test_output_inside_live_state_refused(self):
        self.output=self.state / 'private-backup'
        with self.assertRaisesRegex(RuntimeError,'snapshot_output_inside_live_tree'):
            self.perform()
        self.assertFalse(self.output.exists(), 'unsafe output must not create state directories')

    def test_changed_source_file_is_refused(self):
        file=self.state/'nested'/'value.json'
        original=recovery.input_inventory
        def modify(*args):
            found=original(*args)
            file.write_text('changed after inventory')
            return found
        with mock.patch.object(recovery,'input_inventory', side_effect=modify):
            with self.assertRaisesRegex(RuntimeError,'source_changed_before_copy'):
                self.perform()
        self.assertFalse(list(self.output.glob('recovery-*')))


if __name__=='__main__':
    unittest.main()
