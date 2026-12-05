#!/usr/bin/env python3
"""Read-only preflight for a physical off-Penguin archival destination.

Finds *candidate* ChromeOS removable-drive shares and measures archived
systemd journal filenames via stat only. Never opens file contents or writes.
The Linux guest cannot prove physical independence or encryption.
"""
from __future__ import annotations

import argparse
import json
import os
import pathlib
import stat
import time

MAX_DIR_ENTRIES = 256


def probe(journal_root: pathlib.Path, removable_root: pathlib.Path) -> dict:
    result = {
        'schema': 'evercraft.storage.external-preflight.v1',
        'mode': 'READ_ONLY_NO_COPY_NO_DELETE',
        'archived_journals': {
            'files': 0, 'apparent_bytes': 0,
            'status': 'NOT_FOUND', 'truncated': False,
        },
        'chromeos_removable_share': {
            'candidate_directories': 0,
            'status': 'NOT_FOUND', 'truncated': False,
        },
        'physical_independence': 'OWNER_CONFIRMATION_REQUIRED',
        'encryption': 'NOT_VERIFIED',
        'verified_backup': False,
        'safe_to_delete_any_source': False,
    }

    def safe_scandir(base: pathlib.Path):
        try:
            st = base.lstat()
        except FileNotFoundError:
            return None
        if not stat.S_ISDIR(st.st_mode):
            return None
        # Only caller-provided directories; never follow a symlink at root.
        return os.scandir(base)

    journals = result['archived_journals']
    try:
        handles = safe_scandir(journal_root)
        if handles is not None:
            journals['status'] = 'SCANNED'
            count = 0
            with handles as machine_dirs:
                for machine in machine_dirs:
                    count += 1
                    if count > MAX_DIR_ENTRIES:
                        journals['truncated'] = True
                        break
                    try:
                        machine_stat = machine.stat(follow_symlinks=False)
                        if not stat.S_ISDIR(machine_stat.st_mode):
                            continue
                        with os.scandir(machine.path) as archive_entries:
                            for item_num, item in enumerate(archive_entries):
                                if item_num >= MAX_DIR_ENTRIES:
                                    journals['truncated'] = True
                                    break
                                if not item.name.endswith('.journal') or '@' not in item.name:
                                    continue
                                archive_stat = item.stat(follow_symlinks=False)
                                if not stat.S_ISREG(archive_stat.st_mode):
                                    continue
                                if archive_stat.st_dev != machine_stat.st_dev:
                                    continue
                                journals['files'] += 1
                                journals['apparent_bytes'] += archive_stat.st_size
                    except (OSError, PermissionError):
                        journals['status'] = 'PARTIAL_READ_ERROR'
    except (OSError, PermissionError):
        journals['status'] = 'READ_ERROR'

    mounted = result['chromeos_removable_share']
    try:
        handles = safe_scandir(removable_root)
        if handles is not None:
            mounted['status'] = 'SCANNED'
            with handles as candidates:
                for index, candidate in enumerate(candidates):
                    if index >= MAX_DIR_ENTRIES:
                        mounted['truncated'] = True
                        break
                    try:
                        st = candidate.stat(follow_symlinks=False)
                        if stat.S_ISDIR(st.st_mode):
                            mounted['candidate_directories'] += 1
                    except OSError:
                        mounted['status'] = 'PARTIAL_READ_ERROR'
    except (OSError, PermissionError):
        mounted['status'] = 'READ_ERROR'

    result['decision'] = (
        'CHECK_DRIVE_IN_CHROMEOS_FILES_APP_AND_SHARE_WITH_LINUX'
        if mounted['candidate_directories'] == 0
        else 'OPERATOR_VALIDATE_REMOVABLE_DRIVE_IDENTITY_AND_CAPACITY'
    )
    result['notice'] = (
        'Removable shares are candidate paths, not proven physical devices. '
        'No journals or other data have been copied, encrypted, verified, '
        'or deleted. A separate archive and restore check is mandatory. '
        'This output intentionally exposes no directory or file names.'
    )
    result['time_utc'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    return result


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--journal-root', type=pathlib.Path,
                        default=pathlib.Path('/var/log/journal'))
    parser.add_argument('--removable-root', type=pathlib.Path,
                        default=pathlib.Path('/mnt/chromeos/removable'))
    args = parser.parse_args()
    print(json.dumps(probe(args.journal_root, args.removable_root), indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
