#!/usr/bin/env python3
"""Owner-only offline restore rehearsal of a LIVE, necessarily non-atomic snapshot.

This program does not restart services, read environment values into stdout,
change the live organism, or claim application-consistent recovery.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import secrets
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
from datetime import datetime, timezone

MAX_FILES = 10000
MAX_BYTES = 1024 * 1024 * 1024
UNITS = (
    'evercraft-local-organism.service',
    'evercraft-local-organism-health.service',
    'evercraft-local-organism-health.timer',
)


def fail(reason):
    raise RuntimeError(reason)


def mode(path):
    return stat.S_IMODE(path.lstat().st_mode)


def ensure_dir(path, permission=0o700):
    if path.is_symlink() or not path.is_dir():
        fail('unsafe_or_missing_directory')
    if mode(path) & ~permission:
        fail('insecure_directory_mode')


def ensure_file(path, strict=False):
    if path.is_symlink() or not path.is_file():
        fail('unsafe_or_missing_regular_file')
    st = path.lstat()
    if st.st_nlink != 1:
        fail('hardlinked_file_refused')
    if strict and (stat.S_IMODE(st.st_mode) & 0o077):
        fail('private_file_exposed')
    return st


def stat_identity(st):
    return (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns)


def input_inventory(state, config, units):
    result = []
    ensure_dir(state)
    ensure_file(config, strict=True)
    for name in UNITS:
        ensure_file(units / name)
    for root, dirs, files in os.walk(state, topdown=True, followlinks=False):
        parent = Path(root)
        for name in sorted(dirs):
            d = parent / name
            if d.is_symlink() or not d.is_dir():
                fail('unsafe_state_directory')
        for name in sorted(files):
            p = parent / name
            st = ensure_file(p)
            rel = p.relative_to(state)
            if len(rel.parts) > 16:
                fail('unexpected_directory_depth')
            result.append((p, 'state/' + rel.as_posix(), st))
    result.extend([(config, 'config/local-organism.env', ensure_file(config, strict=True))])
    result.extend([(units / name, 'units/' + name, ensure_file(units / name)) for name in UNITS])
    if len(result) > MAX_FILES or sum(x[2].st_size for x in result) > MAX_BYTES:
        fail('snapshot_size_budget_exceeded')
    return result


def directory_inventory(state):
    directories = []
    for parent, subdirs, _files in os.walk(state, topdown=True, followlinks=False):
        current = Path(parent)
        if current.is_symlink() or not current.is_dir():
            fail('unsafe_directory_in_state')
        st = current.lstat()
        label = 'state' if current == state else 'state/' + current.relative_to(state).as_posix()
        directories.append((current, label, stat_identity(st), stat.S_IMODE(st.st_mode)))
        for name in subdirs:
            child = current / name
            if child.is_symlink() or not child.is_dir():
                fail('unsafe_directory_in_state')
    if len(directories) > MAX_FILES:
        fail('snapshot_directory_budget_exceeded')
    return sorted(directories, key=lambda item: (item[1].count('/'), item[1]))


def sha256_file(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda: f.read(1048576), b''):
            h.update(block)
    return h.hexdigest()


def snapshot(*, state, config, units, live, output, expected):
    if os.geteuid() == 0:
        fail('run_as_nonroot_owner')
    if not (len(expected) == 40 and all(c in '0123456789abcdef' for c in expected)):
        fail('invalid_source_pin')
    ensure_dir(state)
    ensure_dir(units, 0o755)
    ensure_file(config, strict=True)
    if not live.is_dir() or live.is_symlink():
        fail('live_source_root_invalid')
    sha = subprocess.run(['git', '-C', str(live), 'rev-parse', 'HEAD'], capture_output=True,
                         text=True, timeout=10, check=True).stdout.strip()
    if sha != expected:
        fail('running_source_pin_changed')
    # Refuse destinations inside the live source/state BEFORE creating anything.
    if output.resolve().is_relative_to(state.resolve()) or output.resolve().is_relative_to(live.resolve()):
        fail('snapshot_output_inside_live_tree')
    # Refuse symlinks in any pre-existing output-path component.
    for parent in [output, *output.parents]:
        if parent.is_symlink():
            fail('output_parent_symlink_refused')
    output.mkdir(mode=0o700, parents=True, exist_ok=True)
    ensure_dir(output)
    entries = input_inventory(state, config, units)
    directories = directory_inventory(state)
    tag = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + secrets.token_hex(4)
    working = Path(tempfile.mkdtemp(prefix='.partial-' + tag + '-', dir=output))
    try:
        os.chmod(working, 0o700)
        archive = working / 'snapshot.tar'
        with archive.open('xb') as out:
            os.chmod(archive, 0o600)
        with tarfile.open(archive, 'w', format=tarfile.PAX_FORMAT) as tar:
            for p, label, _identity, old_mode in directories:
                info = tarfile.TarInfo(label + '/')
                info.type = tarfile.DIRTYPE
                info.mode = old_mode
                tar.addfile(info)
            for p, label, previous in entries:
                before = ensure_file(p)
                if stat_identity(before) != stat_identity(previous):
                    fail('source_changed_before_copy')
                info = tarfile.TarInfo(label)
                info.size = before.st_size
                info.mode = stat.S_IMODE(before.st_mode)
                info.mtime = int(before.st_mtime)
                info.uid = info.gid = 0
                with p.open('rb') as source:
                    tar.addfile(info, source)
                after = ensure_file(p)
                if stat_identity(after) != stat_identity(before):
                    fail('source_changed_during_copy')
        # Recheck the files. This cannot prove transaction consistency across files.
        final = input_inventory(state, config, units)
        final_dirs = directory_inventory(state)
        if [(p, label, identity, dmode) for p, label, identity, dmode in directories] != final_dirs:
            fail('directory_inventory_changed_during_snapshot')
        if [(s, name, stat_identity(st)) for s, name, st in entries] != [
            (s, name, stat_identity(st)) for s, name, st in final
        ]:
            fail('state_inventory_changed_during_snapshot')
        manifest = {'schema': 'evercraft.becoming.private-online-recovery.v1',
                    'source_sha': sha,
                    'snapshot_type': 'LIVE_NONATOMIC',
                    'application_consistent': False,
                    'files': {}, 'directories': {}}
        restore = working / 'restore-rehearsal'
        restore.mkdir(mode=0o700)
        with tarfile.open(archive, 'r') as tar:
            seen = set()
            seen_directories = set()
            for item in tar:
                label = item.name.rstrip('/') if item.isdir() else item.name
                parts = PurePosixPath(label).parts
                if (label in seen or label in seen_directories or not parts or
                        parts[0] not in ('state', 'config', 'units') or
                        '..' in parts or label.startswith('/') or
                        not (item.isfile() or item.isdir())):
                    fail('unsafe_archive_entry')
                if item.isdir():
                    if parts[0] != 'state':
                        fail('unexpected_archive_directory')
                    seen_directories.add(label)
                    target = restore.joinpath(*parts)
                    target.mkdir(mode=0o700, parents=True, exist_ok=True)
                    manifest['directories'][label] = oct(item.mode & 0o777)
                    continue
                if len(parts) < 2:
                    fail('unsafe_archive_entry')
                seen.add(label)
                target = restore.joinpath(*parts)
                target.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
                source = tar.extractfile(item)
                if source is None:
                    fail('restore_entry_unreadable')
                h = hashlib.sha256()
                with target.open('xb') as dest:
                    while True:
                        data = source.read(1048576)
                        if not data:
                            break
                        h.update(data)
                        dest.write(data)
                os.chmod(target, item.mode & 0o777)
                if target.stat().st_size != item.size or sha256_file(target) != h.hexdigest():
                    fail('isolated_restore_hash_mismatch')
                manifest['files'][label] = {'size': item.size, 'sha256': h.hexdigest(),
                                            'mode': oct(item.mode & 0o777)}
        if len(seen) != len(entries) or len(seen_directories) != len(directories):
            fail('archive_inventory_count_mismatch')
        for label, permission in manifest['directories'].items():
            target = restore.joinpath(*PurePosixPath(label).parts)
            os.chmod(target, int(permission, 8))
        for label, permission in manifest['directories'].items():
            target = restore.joinpath(*PurePosixPath(label).parts)
            if not target.is_dir() or stat.S_IMODE(target.stat().st_mode) != int(permission, 8):
                fail('isolated_restore_directory_mode_mismatch')
        # Reopen permissions for orderly cleanup; no live directories are touched.
        for label in sorted(manifest['directories'], key=lambda x:x.count('/')):
            target = restore.joinpath(*PurePosixPath(label).parts)
            os.chmod(target, 0o700)
        shutil.rmtree(restore)
        manifest['archive_sha256'] = sha256_file(archive)
        manifest['offline_restore_bytes_verified'] = True
        manifest['live_state_quiesced'] = False
        manifest['off_device_copy_verified'] = False
        manifest['file_count'] = len(seen)
        manifest['directory_count'] = len(seen_directories)
        manifest['total_bytes'] = sum(x['size'] for x in manifest['files'].values())
        path = working / 'manifest.json'
        path.write_text(json.dumps(manifest, indent=2) + '\n')
        os.chmod(path, 0o600)
        for item in (archive, path):
            with item.open('rb') as data:
                os.fsync(data.fileno())
        final_dir = output / ('recovery-' + tag)
        if final_dir.exists() or final_dir.is_symlink():
            fail('snapshot_name_collision')
        working.rename(final_dir)
        for folder in (final_dir, output):
            fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY)
            try: os.fsync(fd)
            finally: os.close(fd)
        print('ISOLATED_RESTORE_BYTES=PASS')
        print('SOURCE_COMMIT=' + sha)
        print('STATE_AND_CONFIG_FILES=' + str(len(entries)))
        print('STATE_DIRECTORIES=' + str(len(directories)))
        print('ARCHIVE_SHA256=' + manifest['archive_sha256'])
        print('PRIVATE_BACKUP_DIRECTORY=' + str(final_dir))
        print('APPLICATION_CONSISTENCY=NOT_VERIFIED_LIVE_SOURCE')
        print('OFF_DEVICE_RECOVERY=NOT_VERIFIED')
        print('LIVE_ORGANISM_MODIFIED=FALSE')
        print('SERVICES_RESTARTED=0')
    except BaseException:
        shutil.rmtree(working, ignore_errors=True)
        raise


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--state', type=Path, required=True)
    parser.add_argument('--config', type=Path, required=True)
    parser.add_argument('--units', type=Path, required=True)
    parser.add_argument('--live', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--expected-live-sha', required=True)
    args = parser.parse_args()
    try:
        snapshot(state=args.state, config=args.config, units=args.units,
                 live=args.live, output=args.out, expected=args.expected_live_sha)
    except Exception as error:
        print('RECOVERY_REHEARSAL=HOLD_' + str(error).replace(' ', '_')[:90], file=sys.stderr)
        raise SystemExit(2)


if __name__ == '__main__':
    main()
