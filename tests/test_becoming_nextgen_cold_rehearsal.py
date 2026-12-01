import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import tempfile
import unittest
from datetime import datetime, timezone

SOURCE = Path(__file__).resolve().parents[1] / 'systemia/compute/becoming-nextgen-cold-rehearsal.sh'

def commit(root):
    subprocess.run(['git', 'init', '-q', str(root)],check=True)
    subprocess.run(['git', '-C', str(root), 'add', '.'],check=True)
    subprocess.run(['git','-C',str(root),'-c','user.name=Fixture',
        '-c','user.email=fixture@example.com','commit','-qm','fixture'],check=True)
    return subprocess.check_output(['git','-C',str(root),'rev-parse','HEAD'],text=True).strip()

class QuiescedRehearsalTest(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.home=self.root/'home'
        self.live=self.home/'.local/share/evercraft/forge-operator'
        self.stage=self.root/'candidate'
        self.state=self.home/'.local/state/evercraft/organism'
        self.config=self.home/'.config/evercraft/local-organism.env'
        self.units=self.home/'.config/systemd/user'
        self.backups=self.home/'.local/share/evercraft/storage/engineering/becoming-recovery-private'
        self.bin=self.root/'bin'
        for d in [self.live,self.stage,self.state,self.config.parent,self.units,self.backups,self.bin]:
            d.mkdir(mode=0o700,parents=True)
        (self.live/'readme').write_text('the actual original checkout is not touched\n')
        self.old=commit(self.live)
        (self.stage/'systemia/compute').mkdir(parents=True)
        shutil.copy2(SOURCE,self.stage/'systemia/compute/becoming-nextgen-cold-rehearsal.sh')
        # Replace the already separately unit-tested Python archival routine
        # with a harmless command-line stand-in; no real backup/identity here.
        snapshot=self.stage/'systemia/compute/becoming-nextgen-recovery-snapshot.py'
        snapshot.write_text('import os,sys\n' +
            'print("SYNTHETIC_PRIVATE_SNAPSHOT=EXECUTED")\n' +
            'sys.exit(9 if os.environ.get("FAKE_SNAPSHOT_FAIL") else 0)\n')
        readiness=self.stage/'systemia/compute/becoming-nextgen-original-readiness.py'
        readiness.write_text(
            'import os,sys\n'
            'print("SYNTHETIC_READINESS=CHECKED")\n'
            'sys.exit(8 if os.environ.get("FAKE_READINESS_FAIL") else 0)\n'
        )
        self.pin=commit(self.stage)
        (self.state/'test.json').write_text('{"safe":"fixture"}\n')
        (self.state/'health-watch.json').write_text(json.dumps({
            'state':'healthy',
            'observed_at':datetime.now(timezone.utc).isoformat(),
            'nodeseed_health':{'ok':True},
            'source_release_ref':self.old,
            'organism_release_ref':self.old
        }))
        os.chmod(self.state,0o700)
        self.config.write_text('PRIVATE=never-expose\n')
        os.chmod(self.config,0o600)
        for n in ['evercraft-local-organism.service','evercraft-local-organism-health.service',
                  'evercraft-local-organism-health.timer']:
            (self.units/n).write_text('[Unit]\nDescription=Fixture\n')
        self.log=self.root/'calls.log'
        self.status=self.root/'status.json'
        self.status.write_text(json.dumps({
            'evercraft-local-organism.service': True,
            'evercraft-local-organism-health.service': False,
            'evercraft-local-organism-health.timer': True
        }))
        systemctl=self.bin/'systemctl'
        systemctl.write_text("""#!/usr/bin/env python3
import json,os,sys
from pathlib import Path
args=sys.argv[1:]
record=Path(os.environ['FAKE_CALLS'])
with record.open('a') as f: f.write(' '.join(args)+'\\n')
p=Path(os.environ['FAKE_STATUS'])
status=json.loads(p.read_text())
if not args or args[0]!='--user': sys.exit(12)
op=args[1]
if op=='show':
 name=args[2]
 print('123' if status.get(name) else '0')
elif op=='is-active':
 name=args[-1]
 sys.exit(0 if status.get(name) else 3)
elif op in ('stop','start'):
 status[args[2]] = (op=='start')
 p.write_text(json.dumps(status))
else: sys.exit(11)
""")
        systemctl.chmod(0o700)
        user=self.bin/'id'
        user.write_text('#!/bin/sh\n[ "$1" = "-u" ] && echo 1000\n')
        user.chmod(0o700)
        baseline=self.backups/'recovery-baseline'
        baseline.mkdir(mode=0o700)
        archive=baseline/'snapshot.tar'
        archive.write_bytes(b'synthetic prior backup; no user data')
        manifest=baseline/'manifest.json'
        manifest.write_text(json.dumps({
            'source_sha':self.old,
            'offline_restore_bytes_verified':True,
            'archive_sha256':hashlib.sha256(archive.read_bytes()).hexdigest()
        }))
        os.chmod(manifest,0o600)
        os.chmod(archive,0o600)

    def run_script(self,mode='--preflight-only',wrong_pin=False,fail_snapshot=False,fail_readiness=False):
        env=os.environ.copy()
        env.update(HOME=str(self.home),PATH=str(self.bin)+':'+os.environ['PATH'],
                   FAKE_CALLS=str(self.log),FAKE_STATUS=str(self.status))
        if fail_snapshot: env['FAKE_SNAPSHOT_FAIL']='1'
        if fail_readiness: env['FAKE_READINESS_FAIL']='1'
        return subprocess.run(['bash',str(self.stage/'systemia/compute/becoming-nextgen-cold-rehearsal.sh'),
                               mode,self.pin,('0'*40 if wrong_pin else self.old)],
                              capture_output=True,text=True,env=env,timeout=20)

    def calls(self):
        return self.log.read_text().splitlines() if self.log.exists() else []

    def test_preflight_never_stops_healthy_organism(self):
        r=self.run_script()
        self.assertEqual(r.returncode,0,r.stdout+' '+r.stderr)
        self.assertIn('PREFLIGHT_ONLY=PASS',r.stdout)
        self.assertFalse(any(' stop ' in ' '+x+' ' or ' start ' in ' '+x+' ' for x in self.calls()))
        self.assertEqual(json.loads(self.status.read_text())['evercraft-local-organism.service'],True)

    def test_successful_maintenance_restores_original_service_and_timer(self):
        r=self.run_script('--quiesce-and-rehearse')
        self.assertEqual(r.returncode,0,r.stdout+' '+r.stderr)
        self.assertIn('COLD_RESTORE_BYTES=PASS',r.stdout)
        self.assertIn('ORIGINAL_ORGANISM_RESTARTED=TRUE',r.stdout)
        x=[line for line in self.calls() if ' stop ' in ' '+line+' ' or ' start ' in ' '+line+' ']
        self.assertEqual(x,[
            '--user stop evercraft-local-organism-health.timer',
            '--user stop evercraft-local-organism-health.service',
            '--user stop evercraft-local-organism.service',
            '--user start evercraft-local-organism.service',
            '--user start evercraft-local-organism-health.timer',
        ])
        s=json.loads(self.status.read_text())
        self.assertTrue(s['evercraft-local-organism.service'])
        self.assertTrue(s['evercraft-local-organism-health.timer'])
        self.assertEqual((self.live/'readme').read_text(),
                        'the actual original checkout is not touched\n')

    def test_snapshot_failure_still_rearms_original_service(self):
        r=self.run_script('--quiesce-and-rehearse',fail_snapshot=True)
        self.assertNotEqual(r.returncode,0)
        x=self.calls()
        self.assertIn('--user start evercraft-local-organism.service',x)
        self.assertIn('--user start evercraft-local-organism-health.timer',x)
        self.assertNotIn('COLD_RESTORE_BYTES=PASS',r.stdout)

    def test_post_restart_node_unhealthy_restarts_original_but_holds_recovery(self):
        r=self.run_script('--quiesce-and-rehearse',fail_readiness=True)
        self.assertNotEqual(r.returncode,0)
        self.assertIn('CRITICAL=ORIGINAL_RUNTIME_READINESS_NOT_VERIFIED',r.stderr)
        self.assertIn('SYNTHETIC_READINESS=CHECKED',r.stdout)
        self.assertNotIn('ORIGINAL_ORGANISM_RESTARTED=TRUE',r.stdout)
        self.assertIn('--user start evercraft-local-organism.service', self.calls())
        self.assertIn('--user start evercraft-local-organism-health.timer', self.calls())
        self.assertEqual((self.live/'readme').read_text(),
                         'the actual original checkout is not touched\n')

    def test_unhealthy_original_nodeseed_holds_before_quiescence(self):
        health=self.state/'health-watch.json'
        d=json.loads(health.read_text())
        d['nodeseed_health']={'ok':False}
        health.write_text(json.dumps(d))
        r=self.run_script('--quiesce-and-rehearse')
        self.assertNotEqual(r.returncode,0)
        self.assertIn('HOLD=ORIGINAL_NODESEED_HEALTH_NOT_VERIFIED',r.stderr)
        self.assertFalse(any(' stop ' in ' '+x+' ' for x in self.calls()))

    def test_wrong_live_sha_holds_before_quiescence(self):
        r=self.run_script('--quiesce-and-rehearse',wrong_pin=True)
        self.assertNotEqual(r.returncode,0)
        self.assertIn('HOLD=LIVE_PIN_CHANGED',r.stderr)
        self.assertFalse(any(' stop ' in ' '+x+' ' for x in self.calls()))

    def test_tampered_baseline_holds_before_quiescence(self):
        (self.backups/'recovery-baseline'/'snapshot.tar').write_bytes(b'mutated')
        r=self.run_script('--quiesce-and-rehearse')
        self.assertNotEqual(r.returncode,0)
        self.assertIn('HOLD=NO_VERIFIED_PRIVATE_ONLINE_BASELINE',r.stderr)
        self.assertFalse(any(' stop ' in ' '+x+' ' for x in self.calls()))

if __name__=='__main__':
    unittest.main()
