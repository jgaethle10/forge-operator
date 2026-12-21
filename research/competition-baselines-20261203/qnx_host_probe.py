#!/usr/bin/env python3
"""Bounded POSIX process probe; native host execution is not QNX proof."""
import hashlib, json, os, pathlib, shutil, statistics, subprocess, tempfile, time

C = r'''#include <stdio.h>
#include <string.h>
#include <unistd.h>
int main(int argc, char **argv) {
    if (argc != 2) return 64;
    if (!strcmp(argv[1], "clean")) { puts("READY"); return 0; }
    if (!strcmp(argv[1], "fault")) return 7;
    if (!strcmp(argv[1], "hang")) { sleep(5); return 0; }
    return 64;
}
'''

def probe(executable, mode, timeout=0.25):
    start = time.monotonic_ns()
    try:
        p = subprocess.run([str(executable), mode], capture_output=True, text=True, timeout=timeout, check=False)
        kind = 'ready' if p.returncode == 0 and p.stdout.strip() == 'READY' else 'fault'
        code = p.returncode
    except subprocess.TimeoutExpired:
        kind, code = 'timeout', None
    return {'mode': mode, 'classification': kind, 'exit_code': code,
            'elapsed_ms': round((time.monotonic_ns()-start)/1e6, 3)}

def run():
    compiler = shutil.which('cc')
    if not compiler:
        raise SystemExit('host C compiler unavailable')
    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)
        src, exe = root/'fixture.c', root/'fixture'
        src.write_text(C)
        subprocess.run([compiler, '-Wall', '-Wextra', '-Werror', str(src), '-o', str(exe)], check=True, capture_output=True, timeout=20)
        expected = {'clean':'ready', 'fault':'fault', 'hang':'timeout'}
        rows = [probe(exe, mode) for _ in range(5) for mode in ('clean','fault','hang','clean')]
        for row in rows:
            row['pass'] = row['classification'] == expected[row['mode']]
        qcc = shutil.which('qcc')
        qnx = {'qcc_found': bool(qcc), 'cross_compile': 'not_run', 'target_execution': 'not_run'}
        if qcc:
            p = subprocess.run([qcc, '-Vgcc_ntox86_64', str(src), '-o', str(root/'fixture-qnx')], capture_output=True, timeout=30)
            qnx['cross_compile'] = 'pass' if p.returncode == 0 else 'failed'
        return {'scope':'local_posix_host_only', 'os':os.uname().sysname,
                'source_sha256':hashlib.sha256(C.encode()).hexdigest(), 'qnx':qnx,
                'passed':sum(r['pass'] for r in rows), 'total':len(rows),
                'median_ms':{m:round(statistics.median(r['elapsed_ms'] for r in rows if r['mode']==m),3) for m in expected}, 'rows':rows}

if __name__ == '__main__':
    result = run()
    print(json.dumps(result, indent=2))
    raise SystemExit(result['passed'] != result['total'])
