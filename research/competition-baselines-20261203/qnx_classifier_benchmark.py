import collections, hashlib, json, os, pathlib, random, shutil, signal, statistics, subprocess, tempfile, time
C = r'''#include <stdio.h>
#include <string.h>
#include <unistd.h>
#include <signal.h>
int main(int argc, char **argv) {
 if (argc != 2) return 64;
 if (!strcmp(argv[1], "ready")) { puts("READY"); return 0; }
 if (!strcmp(argv[1], "exit")) return 7;
 if (!strcmp(argv[1], "silent")) return 0;
 if (!strcmp(argv[1], "bad")) { puts("NOT_READY"); return 0; }
 if (!strcmp(argv[1], "signal")) { raise(SIGTERM); return 1; }
 if (!strcmp(argv[1], "hang")) { sleep(5); return 0; }
 return 64;
}
'''
EXPECTED = {'ready':'ready','exit':'exit','silent':'protocol','bad':'protocol','signal':'signal','hang':'timeout'}
def probe(exe, mode):
 start = time.monotonic_ns()
 try:
  p = subprocess.run([str(exe),mode],capture_output=True,timeout=.25)
  code=p.returncode
  cls='signal' if code<0 else 'exit' if code else 'ready' if p.stdout.strip()==b'READY' else 'protocol'
 except subprocess.TimeoutExpired:
  code=None;cls='timeout'
 elapsed=(time.monotonic_ns()-start)/1e6
 baseline='timeout' if code is None else 'exit' if code else 'ready'
 return dict(mode=mode,expected=EXPECTED[mode],observed=cls,baseline=baseline,exit_code=code,elapsed_ms=round(elapsed,3))
def run():
 with tempfile.TemporaryDirectory() as tmp:
  root=pathlib.Path(tmp);src=root/'fixture.c';exe=root/'fixture';src.write_text(C)
  cc=shutil.which('cc');subprocess.run([cc,'-Wall','-Wextra','-Werror',str(src),'-o',str(exe)],check=True,timeout=20)
  modes=list(EXPECTED)*10;random.Random(2738).shuffle(modes)
  rows=[probe(exe,m) for m in modes]
  return dict(scope='linux_host_controlled_fixture_only',os=os.uname().sysname,source_sha256=hashlib.sha256(C.encode()).hexdigest(),qcc_found=bool(shutil.which('qcc')),total=len(rows),baseline_correct=sum(r['baseline']==r['expected'] for r in rows),candidate_correct=sum(r['observed']==r['expected'] for r in rows),median_ms={m:round(statistics.median(r['elapsed_ms'] for r in rows if r['mode']==m),3) for m in EXPECTED},rows=rows)
if __name__=='__main__':
 r=run();print(json.dumps(r,indent=2));raise SystemExit(r['candidate_correct']!=r['total'])
