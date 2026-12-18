#!/usr/bin/env python3
"""Prepare an isolated, fictional Academy recording exercise. No network."""
import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path

CHECKER = '''import csv
import sys
from pathlib import Path

p = Path(sys.argv[1])
with p.open(newline='', encoding='utf-8') as f:
    reader = csv.DictReader(f)
    if reader.fieldnames != ['item', 'status']:
        raise SystemExit('HOLD: expected item,status headers')
    rows = list(reader)
if not rows or any(set(row) != {'item', 'status'} or not isinstance(row['item'], str) or not row['item'].strip() or row['status'] not in {'ready', 'review'} for row in rows):
    raise SystemExit('HOLD: invalid or empty rows')
ready = sum(row['status'] == 'ready' for row in rows)
print(f'PASS: {len(rows)} items; {ready} ready; {len(rows)-ready} review')
'''
FILES = {
    'check.py': CHECKER,
    '01-invalid.csv': 'item,status\nDemo A,ready\nDemo B,review\nDemo C,typo\n',
    '02-corrected.csv': 'item,status\nDemo A,ready\nDemo B,review\nDemo C,ready\n',
    '03-empty.csv': 'item,status\n',
    '04-extra.csv': 'item,status\nDemo A,ready,extra\n',
    'worksheet.txt': 'My device and time:\nExisting vs additional costs:\nProblem and input:\nDesired output:\nExcluded actions:\nValid test:\nInvalid test:\nObserved result and correction:\nNext independent practice:\n',
}
CASES = {
    '01-invalid.csv': (1, 'HOLD: invalid or empty rows'),
    '02-corrected.csv': (0, 'PASS: 3 items; 2 ready; 1 review'),
    '03-empty.csv': (1, 'HOLD: invalid or empty rows'),
    '04-extra.csv': (1, 'HOLD: invalid or empty rows'),
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path, help='New directory that does not exist')
    args = parser.parse_args()
    root = args.directory
    try:
        root.mkdir(mode=0o700, exist_ok=False)
    except OSError as exc:
        parser.exit(1, f'HOLD: could not create a new directory: {exc}\n')
    for name, content in FILES.items():
        with (root / name).open('x', encoding='utf-8', newline='\n') as f:
            f.write(content)
    results = []
    for name, expected in CASES.items():
        run = subprocess.run([sys.executable, 'check.py', name], cwd=root,
                             capture_output=True, text=True, timeout=10)
        observed = (run.returncode, (run.stdout + run.stderr).strip())
        results.append({'case': name, 'exit': observed[0], 'output': observed[1],
                        'matches_expected': observed == expected})
    receipt = {'schema': 'academy.fictional-practice.v1', 'scope': 'local fictional exercise only',
               'files': {name: hashlib.sha256((root / name).read_bytes()).hexdigest() for name in FILES},
               'cases': results}
    with (root / 'practice-receipt.json').open('x', encoding='utf-8') as f:
        json.dump(receipt, f, indent=2)
        f.write('\n')
    for result in results:
        print(result['case'], result['output'], 'MATCH' if result['matches_expected'] else 'MISMATCH')
    return 0 if all(r['matches_expected'] for r in results) else 1


if __name__ == '__main__':
    sys.exit(main())
