import os, pathlib, subprocess, tempfile, unittest
LIB=pathlib.Path(__file__).with_name('local-organism-shared-release-lock.sh')
@unittest.skipUnless(os.geteuid()==0,'cross-UID test requires root in isolated Linux environment')
class SharedLock(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory(dir='/tmp'); self.addCleanup(self.tmp.cleanup)
        self.dir=pathlib.Path(self.tmp.name); self.dir.chmod(0o755)
        self.lock=self.dir/'lock'; self.lock.touch(mode=0o644); self.lock.chmod(0o644)
    def cmd(self, owner, code):
        return (['runuser','-u','nobody','--'] if owner else [])+['bash','-c','set -eu; source "$1"; '+code,'_',str(LIB),str(self.lock)]
    def run_code(self, owner, code):
        return subprocess.run(self.cmd(owner,code),capture_output=True,timeout=5)
    def holder(self, owner):
        p=subprocess.Popen(self.cmd(owner,'_release_shared_lock_open "$2"; echo READY; read -r line'),stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        self.addCleanup(self.reap,p); self.assertEqual(p.stdout.readline().strip(),b'READY'); return p
    @staticmethod
    def reap(p):
        if p.poll() is None:
            p.stdin.close(); p.wait(timeout=5)
        p.stdin.close(); p.stdout.close(); p.stderr.close()
    def test_owner_blocks_root_flock(self):
        p=self.holder(True)
        self.assertEqual(subprocess.run(['flock','-n','-E','75','--no-fork',str(self.lock),'true']).returncode,75)
        p.stdin.write(b'done\n'); p.stdin.flush(); self.assertEqual(p.wait(timeout=5),0)
        self.assertEqual(subprocess.run(['flock','-n','-E','75','--no-fork',str(self.lock),'true']).returncode,0)
    def test_root_blocks_owner(self):
        p=self.holder(False)
        self.assertEqual(self.run_code(True,'_release_shared_lock_open "$2"').returncode,75)
        p.stdin.write(b'done\n'); p.stdin.flush(); self.assertEqual(p.wait(timeout=5),0)
        self.assertEqual(self.run_code(True,'_release_shared_lock_open "$2"; release_shared_lock_close').returncode,0)
    def test_owner_cannot_replace_lock(self):
        self.assertNotEqual(self.run_code(True,'rm -- "$2"').returncode,0)
        self.assertNotEqual(self.run_code(True,'echo x > "$2"').returncode,0)
        self.assertEqual(self.lock.stat().st_size,0)
    def test_missing_and_unsafe_inode_hold(self):
        self.lock.unlink(); self.assertEqual(self.run_code(True,'_release_shared_lock_open "$2"').returncode,2)
        self.lock.symlink_to('/dev/null'); self.assertEqual(self.run_code(True,'_release_shared_lock_open "$2"').returncode,2)
        self.lock.unlink(); self.lock.touch(); self.lock.chmod(0o666)
        self.assertEqual(self.run_code(True,'_release_shared_lock_open "$2"').returncode,2)
if __name__=='__main__': unittest.main(verbosity=2)
