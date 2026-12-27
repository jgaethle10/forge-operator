#!/usr/bin/env bash
# Source from an already authorized owner promotion transaction. Advisory only;
# every writer in this collision domain must cooperate. Never unlink the lock.
release_lock_acquire() {
    [[ $# == 0 && -z ${EVERCRAFT_RELEASE_LOCK_FD:-} ]] || return 2
    local dir="$HOME/.local/state/evercraft/commissioning" file old_umask rc=0
    [[ -d ${dir%/*} && ! -L ${dir%/*} ]] || return 2
    if [[ ! -e $dir ]]; then mkdir -m 700 -- "$dir" || return 2; fi
    [[ -d $dir && ! -L $dir && $(stat -c '%u:%a' -- "$dir") == "$(id -u):700" ]] || return 2
    file="$dir/local-organism-release.lock"
    old_umask=$(umask); umask 077
    if [[ ! -e $file && ! -L $file ]]; then
        (set -o noclobber; : > "$file") 2>/dev/null || true
    fi
    umask "$old_umask"
    [[ -f $file && ! -L $file && $(stat -c '%u:%a:%h' -- "$file") == "$(id -u):600:1" ]] || return 2
    exec {EVERCRAFT_RELEASE_LOCK_FD}<>"$file" || return 2
    if [[ $(stat -Lc '%d:%i' -- "/proc/$BASHPID/fd/$EVERCRAFT_RELEASE_LOCK_FD") != "$(stat -c '%d:%i' -- "$file")" ]]; then
        release_lock_close; return 2
    fi
    flock -n -E 75 "$EVERCRAFT_RELEASE_LOCK_FD" || rc=$?
    if ((rc != 0)); then release_lock_close; return "$rc"; fi
}

release_lock_close() {
    if [[ -n ${EVERCRAFT_RELEASE_LOCK_FD:-} ]]; then
        exec {EVERCRAFT_RELEASE_LOCK_FD}>&-
        unset EVERCRAFT_RELEASE_LOCK_FD
    fi
}

# Compare a caller's approved starting pin with independently observed pins.
# This pure gate does not observe a process, grant authority, or activate anything.
release_lock_check_pins() {
    [[ $# == 4 && -n ${EVERCRAFT_RELEASE_LOCK_FD:-} ]] || return 2
    [[ $1 =~ ^[a-f0-9]{40}$ && $1 == "$2" && $1 == "$3" && $4 == clean ]] || return 76
}
