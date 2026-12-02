#!/usr/bin/env python3
"""Read-only NextGen resource admission prototype. No scheduler or enforcement."""
import argparse
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

GIB = 1024 ** 3
PROFILES = {
    'light': {'memory_gib': 0.5, 'disk_gib': 1, 'cpu_workers': 1},
    'standard': {'memory_gib': 1.5, 'disk_gib': 5, 'cpu_workers': 2},
    'heavy': {'memory_gib': 3, 'disk_gib': 20, 'cpu_workers': 4},
}


def evaluate(snapshot, profile):
    p = PROFILES[profile]
    checks = {
        'windows_memory_reserve': snapshot['windows_available_gib'] - p['memory_gib'] >= 3,
        'wsl_memory_reserve': snapshot['wsl_available_gib'] - p['memory_gib'] >= 2,
        'windows_disk_reserve': snapshot['windows_free_gib'] - p['disk_gib'] >= 80,
        'wsl_disk_reserve': snapshot['wsl_free_gib'] - p['disk_gib'] >= 20,
        'cpu_capacity': snapshot['logical_cpus'] >= p['cpu_workers'] + 2,
        'cpu_load': snapshot['load_1m'] <= snapshot['logical_cpus'] * 0.5,
        'cpu_pressure': snapshot['cpu_some_avg10'] <= 10,
        'memory_pressure': snapshot['memory_some_avg10'] <= 1,
        'io_pressure': snapshot['io_some_avg10'] <= 5,
    }
    return {'profile': profile, 'decision': 'ELIGIBLE' if all(checks.values()) else 'HOLD',
            'failed_checks': [k for k, v in checks.items() if not v],
            'suggested_max_workers': p['cpu_workers'],
            'estimated_additional_memory_gib': p['memory_gib'],
            'estimated_additional_disk_gib': p['disk_gib']}


def pressure(kind):
    raw = Path('/proc/pressure', kind).read_text()
    match = re.search(r'^some\s+avg10=([0-9.]+)', raw, re.M)
    if not match:
        raise ValueError('pressure unavailable')
    return float(match.group(1))


def collect():
    match = re.search(r'^MemAvailable:\s+(\d+)\s+kB', Path('/proc/meminfo').read_text(), re.M)
    if not match:
        raise ValueError('memory unavailable')
    # Query Windows free RAM directly, not a sum of Windows and guest RAM.
    win = subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
        '$ErrorActionPreference="Stop"; $o=Get-CimInstance Win32_OperatingSystem; [Console]::WriteLine([long]$o.FreePhysicalMemory)'],
        capture_output=True, text=True, timeout=15, check=True)
    kb = int(win.stdout.strip())
    if kb <= 0:
        raise ValueError('host RAM unavailable')
    if not os.path.ismount('/mnt/c'):
        raise ValueError('Windows volume unavailable')
    return {'windows_available_gib': kb / (1024 ** 2),
            'wsl_available_gib': int(match.group(1)) / (1024 ** 2),
            'windows_free_gib': shutil.disk_usage('/mnt/c').free / GIB,
            'wsl_free_gib': shutil.disk_usage(Path.home()).free / GIB,
            'logical_cpus': len(os.sched_getaffinity(0)), 'load_1m': os.getloadavg()[0],
            **{f'{k}_some_avg10': pressure(k) for k in ('cpu', 'memory', 'io')}}


def self_test():
    base = dict(windows_available_gib=4.53, wsl_available_gib=4.9, windows_free_gib=319,
                wsl_free_gib=924, logical_cpus=12, load_1m=.18, cpu_some_avg10=0,
                memory_some_avg10=0, io_some_avg10=0)
    assert evaluate(base, 'light')['decision'] == 'ELIGIBLE'
    assert evaluate(base, 'standard')['decision'] == 'ELIGIBLE'
    assert evaluate(base, 'heavy')['decision'] == 'HOLD'
    assert 'windows_disk_reserve' in evaluate(dict(base, windows_free_gib=79), 'light')['failed_checks']
    assert 'memory_pressure' in evaluate(dict(base, memory_some_avg10=2), 'light')['failed_checks']
    assert 'cpu_pressure' in evaluate(dict(base, cpu_some_avg10=11), 'light')['failed_checks']
    assert 'io_pressure' in evaluate(dict(base, io_some_avg10=6), 'light')['failed_checks']
    print('RESOURCE_POLICY_FIXTURES=7/7 PASS')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['self-test', 'report'])
    args = parser.parse_args()
    if args.command == 'self-test':
        self_test()
        return 0
    try:
        snapshot = collect()
    except (OSError, ValueError, subprocess.SubprocessError):
        print('RESOURCE_GATE=HOLD_TELEMETRY_UNAVAILABLE')
        return 2
    print(json.dumps({'snapshot': {k: round(v, 3) for k, v in snapshot.items()},
                      'independent_profiles': [evaluate(snapshot, p) for p in PROFILES],
                      'policy': 'PROVISIONAL_SINGLE_JOB_ESTIMATES_NOT_ADDITIVE',
                      'scheduler_integration': False,
                      'limits_enforced': False,
                      'production_settings_modified': False}, indent=2))
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
