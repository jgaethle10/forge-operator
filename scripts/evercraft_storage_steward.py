#!/usr/bin/env python3
"""Evercraft Storage Steward: bounded, read-only inventory; no copy/delete."""
from __future__ import annotations

import argparse
import collections
import hashlib
import heapq
import json
import os
import pathlib
import stat
import time

CACHE_PAIRS = {('.npm', '_cacache'), ('.cache', 'pip'), ('.cache', 'uv')}
PROTECTED_DIRS = {
    '.git', '.ssh', '.gnupg', 'releases', 'release', 'journal', 'journals',
    'core-supervisor', 'resident-config', 'database', 'databases',
    'state', 'runtime', 'backups', 'backup', 'keys', 'credentials',
    'secrets', 'private', 'ledger', 'evidence', 'proof', 'receipts',
    'customer', 'customers', 'clients', 'vault', 'research',
}
PROTECTED_ENDINGS = (
    '.db', '.db-wal', '.db-shm', '.sqlite', '.sqlite-wal',
    '.sqlite-shm', '.sqlite3', '.sqlite3-wal', '.sqlite3-shm',
    '.journal', '.pem', '.key', '.p12', '.pfx', '.gpg', '.age',
)
REVIEW_DIRS = {
    'engineering', 'temp', 'build', 'dist', 'cache', 'artifacts',
    'archive', 'archives', 'snapshots', 'cemetery',
}
SENSITIVE_NAME_FRAGMENTS = (
    'client_secret', 'private_key', 'api_key', 'access_token',
    'refresh_token', 'password', 'credential', 'secret', 'wallet',
)


def classify(path: pathlib.Path) -> str:
    parts = tuple(x.lower() for x in path.parts)
    name = path.name.lower()
    # A protection classification wins over any apparent build/cache location.
    if any(part in PROTECTED_DIRS for part in parts):
        return 'PRESERVE'
    if (name.startswith(('.env', 'id_rsa', 'id_ed25519'))
            or any(token in name for token in SENSITIVE_NAME_FRAGMENTS)
            or name.endswith(PROTECTED_ENDINGS)):
        return 'PRESERVE'
    if any(parts[i:i + 2] in CACHE_PAIRS for i in range(len(parts) - 1)):
        return 'REVIEW_REBUILDABLE_CACHE'
    if any(part in REVIEW_DIRS for part in parts):
        return 'REVIEW_NOT_APPROVED'
    return 'PRESERVE_UNKNOWN'


def masked(text: str, show_paths: bool) -> str:
    if show_paths:
        return text
    return 'id:' + hashlib.sha256(text.encode('utf-8', 'surrogateescape')).hexdigest()[:16]


def inventory(root: pathlib.Path, max_entries: int, max_seconds: float,
              max_depth: int, top: int, show_paths: bool = False) -> dict:
    # No symlink root or symlink ancestor. Refuse root/home-wide scans.
    absolute = pathlib.Path(os.path.abspath(root))
    if absolute == pathlib.Path('/') or absolute == pathlib.Path.home():
        raise ValueError('Use a narrow explicit directory, not / or HOME')
    ancestors = [absolute] + list(absolute.parents)
    if any(path.is_symlink() for path in ancestors):
        raise ValueError('Root or ancestor is a symlink')
    if not absolute.is_dir():
        raise ValueError('Root does not exist or is not a directory')
    root_device = absolute.stat().st_dev
    deadline = time.monotonic() + max_seconds
    stack = [(absolute, 0)]
    counted = regular = symlinks = cross_device = unreadable = 0
    total_apparent = 0
    categories = collections.defaultdict(lambda: {'files': 0, 'apparent_bytes': 0})
    groups = collections.defaultdict(int)
    largest = []
    partial = False
    while stack:
        if counted >= max_entries or time.monotonic() >= deadline:
            partial = True
            break
        folder, depth = stack.pop()
        try:
            entries = os.scandir(folder)
        except OSError:
            unreadable += 1
            partial = True
            continue
        with entries:
            try:
                for entry in entries:
                    if counted >= max_entries or time.monotonic() >= deadline:
                        partial = True
                        break
                    counted += 1
                    try:
                        entry_stat = entry.stat(follow_symlinks=False)
                    except OSError:
                        unreadable += 1
                        partial = True
                        continue
                    if stat.S_ISLNK(entry_stat.st_mode):
                        symlinks += 1
                        continue
                    if entry_stat.st_dev != root_device:
                        cross_device += 1
                        continue
                    path = pathlib.Path(entry.path)
                    if stat.S_ISDIR(entry_stat.st_mode):
                        if entry.name in ('.git', '.ssh', '.gnupg'):
                            continue
                        if depth < max_depth:
                            stack.append((path, depth + 1))
                        else:
                            partial = True
                    elif stat.S_ISREG(entry_stat.st_mode):
                        regular += 1
                        total_apparent += entry_stat.st_size
                        kind = classify(path)
                        categories[kind]['files'] += 1
                        categories[kind]['apparent_bytes'] += entry_stat.st_size
                        relative = str(path.relative_to(absolute))
                        group = pathlib.PurePath(relative).parts[0]
                        groups[group] += entry_stat.st_size
                        # Protected and unknown file names never appear in the shortlist.
                        if kind.startswith('REVIEW_'):
                            row = (entry_stat.st_size, masked(relative, show_paths), kind,
                                   entry_stat.st_nlink)
                            if len(largest) < top:
                                heapq.heappush(largest, row)
                            elif row > largest[0]:
                                heapq.heapreplace(largest, row)
            except OSError:
                unreadable += 1
                partial = True
    return {
        'mode': 'READ_ONLY_NO_COPY_NO_DELETE',
        'root': masked(str(absolute), show_paths),
        'paths_exposed': show_paths,
        'limits': {'seconds_best_effort': max_seconds, 'entries': max_entries,
                   'depth': max_depth},
        'partial': partial, 'entries_examined': counted,
        'regular_files': regular, 'scanned_apparent_bytes': total_apparent,
        'skipped_symlinks': symlinks,
        'skipped_other_filesystems': cross_device,
        'unreadable_entries': unreadable,
        'classification': dict(categories),
        'largest_review_candidates': [
            {'id_or_path': name, 'apparent_bytes': size, 'category': category,
             'hardlink_count': links}
            for size, name, category, links in sorted(largest, reverse=True)
        ],
        'top_level_groups': [
            {'id_or_name': masked(name, show_paths), 'scanned_apparent_bytes': size}
            for name, size in sorted(groups.items(), key=lambda pair: -pair[1])[:top]
        ],
        'warning': 'Partial metadata inventory only. Seconds limit is best effort: '
        'blocked filesystem operations can exceed it; wrap with timeout. '
        'Apparent size is NOT reclaimable Btrfs bytes. REVIEW is not delete '
        'authority. No backup, archive, or deletion is implemented.',
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=pathlib.Path, required=True)
    parser.add_argument('--seconds', type=float, default=5)
    parser.add_argument('--entries', type=int, default=1000)
    parser.add_argument('--depth', type=int, default=2)
    parser.add_argument('--top', type=int, default=12)
    parser.add_argument('--show-paths', action='store_true',
                        help='Reveal local candidate paths; do not paste into public tickets')
    args = parser.parse_args()
    if not (0 < args.seconds <= 20 and 0 < args.entries <= 10000 and
            0 <= args.depth <= 8 and 0 < args.top <= 50):
        parser.error('unsafe scan limits')
    try:
        result = inventory(args.root, args.entries, args.seconds,
                           args.depth, args.top, args.show_paths)
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
    print(json.dumps(result, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
