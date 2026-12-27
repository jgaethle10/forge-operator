#!/usr/bin/env bash
# Shared root/owner advisory lock. Provision the stable inode as root once;
# neither the updater nor the owner transaction may unlink or replace it.
# Source only in an already authorized deployment transaction.
release_shared_lock_acquire() {
    [[ $# == 0 && -z ${EVERCRAFT_RELEASE_LOCK_FD:-} ]] || return 2
    _release_shared_lock_open /var/lib/evercraft-release-authority/local-organism.lock
}

# Internal helper takes a path to permit isolated cross-UID regression tests.
_release_shared_lock_open() {
    [[ $# == 1 && -z ${EVERCRAFT_RELEASE_LOCK_FD:-} ]] || return 2
    local file="$1" dir="${1%/*}" rc=0
    [[ -d $dir && ! -L $dir && $(stat -c '%u:%a' -- "$dir") == 0:755 ]] || return 2
    [[ -f $file && ! -L $file && $(stat -c '%u:%a:%h' -- "$file") == 0:644:1 ]] || return 2
    [[ $(realpath -e -- "$file") == "$file" ]] || return 2
    # Linux flock accepts an exclusive lock on a read-only descriptor on the local filesystem.
    exec {EVERCRAFT_RELEASE_LOCK_FD}<"$file" || return 2
    if [[ $(stat -Lc '%d:%i' -- "/proc/$BASHPID/fd/$EVERCRAFT_RELEASE_LOCK_FD") != "$(stat -c '%d:%i' -- "$file")" ]]; then
        release_shared_lock_close; return 2
    fi
    flock -n -E 75 "$EVERCRAFT_RELEASE_LOCK_FD" || rc=$?
    if ((rc != 0)); then release_shared_lock_close; return "$rc"; fi
}

release_shared_lock_close() {
    if [[ -n ${EVERCRAFT_RELEASE_LOCK_FD:-} ]]; then
        exec {EVERCRAFT_RELEASE_LOCK_FD}>&-
        unset EVERCRAFT_RELEASE_LOCK_FD
    fi
}
