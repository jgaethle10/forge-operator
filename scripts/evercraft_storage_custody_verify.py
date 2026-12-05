#!/usr/bin/env python3
"""Verify a manually transferred exact file against its source. Read-only.

This DOES NOT establish that the destination is physically independent.
Neither backup transport, encryption nor deletion is performed.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import pathlib
import stat

MAX_VERIFY_BYTES = 512 * 1024 * 1024
FLAGS_DIR = os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0) | getattr(os, 'O_NOFOLLOW', 0) | getattr(os, 'O_CLOEXEC', 0)
FLAGS_FILE = os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0) | getattr(os, 'O_CLOEXEC', 0) | getattr(os, 'O_NONBLOCK', 0)


def checked_parts(relative: str) -> tuple[str, ...]:
    if not relative or relative.startswith(('/', '~')) or chr(0) in relative:
        raise ValueError('Require a nonempty exact root-relative file path')
    parts = tuple(relative.split('/'))
    if any(p in ('', '.', '..') for p in parts):
        raise ValueError('Relative traversal, dot or empty components refused')
    return parts


def checked_root(root: pathlib.Path) -> pathlib.Path:
    absolute = pathlib.Path(os.path.abspath(root))
    if absolute == pathlib.Path('/') or absolute == pathlib.Path.home():
        raise ValueError('Refusing whole-root or HOME locations')
    if any(p.is_symlink() for p in (absolute, *absolute.parents)):
        raise ValueError('Root or ancestor symlink refused')
    if not stat.S_ISDIR(absolute.stat().st_mode):
        raise ValueError('Root is not an existing directory')
    return absolute


def digest_one(root: pathlib.Path, relative: str, limit_bytes: int) -> dict:
    parts = checked_parts(relative)
    root = checked_root(root)
    rootfd = os.open(root, FLAGS_DIR)
    handles = [rootfd]
    try:
        root_stat = os.fstat(rootfd)
        parent = rootfd
        for part in parts[:-1]:
            next_fd = os.open(part, FLAGS_DIR, dir_fd=parent)
            handles.append(next_fd)
            part_stat = os.fstat(next_fd)
            if part_stat.st_dev != root_stat.st_dev:
                raise ValueError('Cross-device directory refused')
            parent = next_fd
        fd = os.open(parts[-1], FLAGS_FILE, dir_fd=parent)
        handles.append(fd)
        before = os.fstat(fd)
        if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1:
            raise ValueError('Only single-link regular files accepted')
        if before.st_dev != root_stat.st_dev:
            raise ValueError('Cross-device file refused')
        if before.st_size > limit_bytes:
            raise ValueError('File exceeds bounded verification budget')
        digest = hashlib.sha256()
        read = 0
        while True:
            block = os.read(fd, min(1024 * 1024, limit_bytes + 1 - read))
            if not block:
                break
            read += len(block)
            if read > limit_bytes:
                raise ValueError('File grew past verification budget')
            digest.update(block)
        after = os.fstat(fd)
        # Check both the opened descriptor and the current directory entry.
        leaf = os.stat(parts[-1], dir_fd=parent, follow_symlinks=False)
        def identity(st):
            return (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns,
                    st.st_ctime_ns, st.st_nlink, stat.S_IFMT(st.st_mode))
        if identity(before) != identity(after) or identity(before) != identity(leaf):
            raise ValueError('File changed or was replaced during verification')
        if read != before.st_size:
            raise ValueError('Incomplete file read')
        return {'sha256': digest.hexdigest(), 'bytes': read,
                'device': before.st_dev, 'inode': before.st_ino}
    finally:
        for handle in reversed(handles):
            os.close(handle)


def verify_transfer(source: pathlib.Path, destination: pathlib.Path,
                    relative: str, max_bytes: int = MAX_VERIFY_BYTES,
                    expected_sha256: str | None = None) -> dict:
    if not 0 < max_bytes <= MAX_VERIFY_BYTES:
        raise ValueError('Invalid verification budget')
    if os.path.abspath(source) == os.path.abspath(destination):
        raise ValueError('Source and destination roots are the same')
    # Both are opened independently, with no-follow directory FD traversal.
    original = digest_one(source, relative, max_bytes)
    copied = digest_one(destination, relative, max_bytes)
    matched = (original['sha256'] == copied['sha256']
               and original['bytes'] == copied['bytes'])
    if expected_sha256 is not None:
        if (len(expected_sha256) != 64 or
                any(c not in '0123456789abcdef' for c in expected_sha256)):
            raise ValueError('Expected digest must be lowercase SHA256 hex')
        matched = matched and original['sha256'] == expected_sha256
    same_device = original['device'] == copied['device']
    return {
        'schema': 'evercraft.storage.custody-readback.v1',
        'mode': 'READ_ONLY_NO_TRANSFER_NO_DELETE',
        'file_identifier': hashlib.sha256(relative.encode()).hexdigest()[:16],
        'same_content': matched,
        'source_sha256': original['sha256'],
        'destination_sha256': copied['sha256'],
        'bytes': original['bytes'],
        'same_filesystem_device': same_device,
        'physical_independence': 'NOT_VERIFIED',
        'encryption': 'NOT_VERIFIED',
        'restore_test': 'CONTENT_READBACK_ONLY',
        'safe_to_delete_source': False,
        'next_gate': 'INDEPENDENT_MEDIA_ENCRYPTION_AND_OWNER_APPROVAL',
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-root', type=pathlib.Path, required=True)
    parser.add_argument('--destination-root', type=pathlib.Path, required=True)
    parser.add_argument('--relative-file', required=True)
    parser.add_argument('--expected-sha256')
    parser.add_argument('--max-mib', type=int, default=32)
    args = parser.parse_args()
    try:
        result = verify_transfer(args.source_root, args.destination_root,
                                 args.relative_file, args.max_mib * 1024 * 1024,
                                 args.expected_sha256)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    print(json.dumps(result, indent=2))
    return 0 if result['same_content'] else 2


if __name__ == '__main__':
    raise SystemExit(main())
