#!/usr/bin/env python3
"""Storage Steward exact-path review manifest. Never deletes, moves, or copies."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import pathlib
import stat
import time

from evercraft_storage_steward import classify, masked

MAX_CANDIDATES = 32


def safe_root(root: pathlib.Path) -> pathlib.Path:
    absolute = pathlib.Path(os.path.abspath(root))
    if absolute in (pathlib.Path('/'), pathlib.Path.home()):
        raise ValueError('Refusing root-wide or HOME-wide manifests')
    for ancestor in (absolute, *absolute.parents):
        if ancestor.is_symlink():
            raise ValueError('Root has a symlink ancestor')
    st = absolute.stat()
    if not stat.S_ISDIR(st.st_mode):
        raise ValueError('Root is not a directory')
    return absolute


def inspect_candidate(root: pathlib.Path, name: str, show_paths: bool = False,
                      hash_max_bytes: int = 0) -> dict:
    relative = pathlib.PurePath(name)
    if (not name or relative.is_absolute() or name.startswith('~')
            or any(p in ('', '.', '..') for p in name.split('/'))
            or chr(0) in name):
        raise ValueError('Only exact root-relative, non-traversing paths are allowed')
    absolute = root.joinpath(*relative.parts)
    root_st = root.stat()
    current = root
    for component in relative.parts[:-1]:
        current = current / component
        st = current.lstat()
        if not stat.S_ISDIR(st.st_mode) or st.st_dev != root_st.st_dev:
            raise ValueError('Non-directory, symlink, or cross-device ancestor')
    st = absolute.lstat()
    if not stat.S_ISREG(st.st_mode) or st.st_dev != root_st.st_dev:
        raise ValueError('Candidate is not a regular same-device file')
    if st.st_nlink != 1:
        raise ValueError('Hardlinked files require separate analysis')
    kind = classify(absolute)
    disposition = {
        'REVIEW_REBUILDABLE_CACHE': 'REVIEW_REBUILDABLE_NOT_APPROVED',
        'REVIEW_NOT_APPROVED': 'HOLD_REQUIRES_PROVENANCE_AND_BACKUP',
        'PRESERVE': 'PRESERVE_DO_NOT_REMOVE',
        'PRESERVE_UNKNOWN': 'PRESERVE_UNKNOWN_DO_NOT_REMOVE',
    }[kind]
    fingerprint = {
        'device': st.st_dev, 'inode': st.st_ino,
        'bytes_apparent': st.st_size, 'mtime_ns': st.st_mtime_ns,
        'ctime_ns': st.st_ctime_ns, 'nlink': st.st_nlink,
    }
    output = {
        'candidate': masked(name, show_paths), 'classification': kind,
        'disposition': disposition, 'fingerprint': fingerprint,
        'content_sha256': None, 'content_hash_state': 'NOT_REQUESTED',
    }
    if hash_max_bytes:
        if st.st_size > hash_max_bytes:
            output['content_hash_state'] = 'SKIPPED_EXCEEDS_LIMIT'
        else:
            flags = (os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0) |\n                     getattr(os, 'O_CLOEXEC', 0) | getattr(os, 'O_NONBLOCK', 0))
            fd = os.open(absolute, flags)
            try:
                first = os.fstat(fd)
                if not stat.S_ISREG(first.st_mode) or first.st_nlink != 1:
                    raise ValueError('Candidate replaced by non-regular or hardlinked file')
                if (first.st_dev, first.st_ino, first.st_size, first.st_mtime_ns,
                    first.st_ctime_ns) != (st.st_dev, st.st_ino, st.st_size,
                                           st.st_mtime_ns, st.st_ctime_ns):
                    raise ValueError('Candidate changed before hashing')
                digest = hashlib.sha256()
                total = 0
                while True:
                    chunk = os.read(fd, min(1024 * 1024, hash_max_bytes + 1 - total))
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > hash_max_bytes:
                        raise ValueError('Hash budget exceeded')
                    digest.update(chunk)
                after = os.fstat(fd)
                path_st = absolute.lstat()
                if (after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns,
                    after.st_ctime_ns) != (st.st_dev, st.st_ino, st.st_size,
                                           st.st_mtime_ns, st.st_ctime_ns):
                    raise ValueError('Candidate changed during hashing')
                if (path_st.st_dev, path_st.st_ino, path_st.st_size,
                    path_st.st_mtime_ns, path_st.st_ctime_ns) != (
                    st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns
                ):
                    raise ValueError('Path changed during hashing')
                if total != st.st_size:
                    raise ValueError('File read length changed')
                output['content_sha256'] = digest.hexdigest()
                output['content_hash_state'] = 'VERIFIED_STABLE_DURING_READ'
            finally:
                os.close(fd)
    return output


def prepare_manifest(root: pathlib.Path, names: list[str],
                     show_paths: bool = False, hash_max_bytes: int = 0) -> dict:
    if not names or len(names) > MAX_CANDIDATES or len(names) != len(set(names)):
        raise ValueError('Require 1..32 unique exact candidates')
    if not (0 <= hash_max_bytes <= 16 * 1024 * 1024):
        raise ValueError('Hashing is limited to 16 MiB per candidate')
    base = safe_root(root)
    rows = [inspect_candidate(base, name, show_paths, hash_max_bytes)
            for name in names]
    return {
        'schema': 'evercraft.storage.review-manifest.v1',
        'mode': 'PROPOSAL_ONLY_NO_DELETE_NO_COPY',
        'generated_utc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'root': masked(str(base), show_paths),
        'paths_exposed': show_paths,
        'candidate_count': len(rows), 'candidates': rows,
        'authorization': 'NONE',
        'next_gate': 'OWNER_EXACT_SELECTION_AND_INDEPENDENT_BACKUP_PROOF',
        'notice': 'No deletion or backup was performed. Fingerprints are snapshots, '
        'not reusable removal authorization. Hashes only prove local read consistency, '
        'not independent custody or restore.',
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=pathlib.Path, required=True)
    parser.add_argument('--candidate', action='append', required=True,
                        help='Exact path relative to --root; repeat up to 32 times')
    parser.add_argument('--show-paths', action='store_true',
                        help='Private local review only; do not post to public GitHub')
    parser.add_argument('--hash-max-mib', type=int, default=0,
                        help='Optional hash per file up to 16 MiB; default metadata-only')
    args = parser.parse_args()
    try:
        result = prepare_manifest(args.root, args.candidate, args.show_paths,
                                  args.hash_max_mib * 1024 * 1024)
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    print(json.dumps(result, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
