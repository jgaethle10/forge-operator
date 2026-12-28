"""Linux flock regression, isolated fixture HOME; no systemd or production access."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

LIB = str(Path(__file__).with_name('local-organism-release-lock.sh').resolve())
PIN = 'a' * 40
OTHER = 'b' * 40

class ReleaseLock(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)
        self.directory = self.home / '.local/state/evercraft/commissioning'
        self.directory.mkdir(parents=True, mode=0o700)
        self.env = dict(os.environ, HOME=str(self.home))
        self.env.pop('EVERCRAFT_RELEASE_LOCK_FD', None)
        self.lock = self.directory / 'local-organism-release.lock'

    def command(self, code):
        return ['bash', '-c', 'set -eu; source "$1"; ' + code, '_', LIB]

    def run_code(self, code):
        return subprocess.run(self.command(code), env=self.env, capture_output=True, timeout=5)

    def holder(self):
        p = subprocess.Popen(self.command('release_lock_acquire; echo READY; read -r line'), env=self.env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.addCleanup(self.reap, p)
        self.assertEqual(p.stdout.readline().strip(), b'READY')
        return p

    @staticmethod
    def reap(p):
        if p.poll() is None:
            p.kill()
        p.communicate(timeout=5)

    def test_contention_and_release(self):
        p = self.holder()
        self.assertEqual(self.run_code('release_lock_acquire').returncode, 75)
        inode = self.lock.stat().st_ino
        p.communicate(b'done\n', timeout=5)
        self.assertEqual(self.run_code('release_lock_acquire; release_lock_close').returncode, 0)
        self.assertEqual(self.lock.stat().st_ino, inode)

    def test_crash_release(self):
        p = self.holder()
        p.kill(); p.communicate(timeout=5)
        self.assertEqual(self.run_code('release_lock_acquire').returncode, 0)

    def test_pin_gate(self):
        for current, receipt, status, want in [(PIN,PIN,'clean',0),(OTHER,PIN,'clean',76),(PIN,OTHER,'clean',76),(PIN,PIN,'dirty',76)]:
            with self.subTest(current=current, receipt=receipt, status=status):
                self.assertEqual(self.run_code(f'release_lock_acquire; release_lock_check_pins {PIN} {current} {receipt} {status}').returncode, want)
        self.assertEqual(self.run_code(f'release_lock_check_pins {PIN} {PIN} {PIN} clean').returncode, 2)

    def test_unsafe_lock(self):
        victim = self.home / 'victim'
        victim.write_text('preserve')
        self.lock.symlink_to(victim)
        self.assertEqual(self.run_code('release_lock_acquire').returncode, 2)
        self.assertEqual(victim.read_text(), 'preserve')
        self.lock.unlink(); self.lock.touch(mode=0o644)
        self.assertEqual(self.run_code('release_lock_acquire').returncode, 2)

if __name__ == '__main__':
    unittest.main(verbosity=2)
