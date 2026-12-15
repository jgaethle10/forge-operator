#!/usr/bin/env bash
# Lifetime writer fence. No provisioning, no service changes, no credential reads.
# Production callers must BOTH opt in before sharing mutable stores.
set -Eeuo pipefail
umask 077

validate_lock() {
  local lock="$1" owner="$2" dir
  dir="$(dirname -- "$lock")"
  [[ "$lock" == /* && -d "$dir" && ! -L "$dir" && -f "$lock" && ! -L "$lock" ]] || return 78
  [[ "$(realpath -e -- "$lock")" == "$lock" ]] || return 78
  [[ "$(stat -c '%u:%a' -- "$dir")" == "$owner:755" ]] || return 78
  [[ "$(stat -c '%u:%a:%h' -- "$lock")" == "$owner:644:1" ]] || return 78
}

run_locked() {
  local lock="$1" owner="$2"
  shift 2
  validate_lock "$lock" "$owner" || { echo 'STATEFUL_AUTHORITY_INVALID' >&2; return 78; }
  # Root-controlled parent and pre-existing stable inode. --no-fork transfers
  # the open file description into the exec'd resident for its lifetime.
  exec /usr/bin/flock --exclusive --nonblock --conflict-exit-code 75 --no-fork "$lock" "$@"
}

if [[ "${1:-}" == --self-test ]]; then
  # Only synthetic custody. Never creates or uses the production lock.
  tmp="$(mktemp -d)"
  holder=''
  cleanup() {
    if [[ -n "$holder" ]]; then kill "$holder" 2>/dev/null || true; wait "$holder" 2>/dev/null || true; fi
    rm -rf -- "$tmp"
  }
  trap cleanup EXIT
  chmod 0755 "$tmp"
  lock="$tmp/authority.lock"
  touch "$lock"
  chmod 0644 "$lock"
  owner="$(id -u)"
  validate_lock "$lock" "$owner"
  echo 'PRIVATE_FIXTURE_METADATA=PASS'
  # An exec'd Bash holds the lock while waiting on a FIFO; no sleeps to infer readiness.
  mkfifo "$tmp/ready" "$tmp/release"
  # Parent opens both FIFOs read/write so a failed child cannot block open.
  exec {ready_fd}<>"$tmp/ready"
  exec {release_fd}<>"$tmp/release"
  (
    run_locked "$lock" "$owner" /bin/bash -c '
      printf "ready\n" > "$1/ready"
      read -r _ < "$1/release"
    ' bash "$tmp"
  ) &
  holder=$!
  read -r -t 10 signal <&"$ready_fd"
  [[ "$signal" == ready ]]
  rc=0
  (run_locked "$lock" "$owner" /bin/false) || rc=$?
  [[ "$rc" == 75 ]]
  echo 'CONCURRENT_WRITER_EXCLUDED=PASS'
  printf 'release\n' >&"$release_fd"
  wait "$holder"
  holder=''
  (run_locked "$lock" "$owner" /bin/true)
  echo 'SUCCESSOR_AFTER_RELEASE=PASS'
  (
    run_locked "$lock" "$owner" /usr/bin/node -e '
      const fs=require("node:fs"), dir=process.argv[1];
      fs.writeFileSync(dir+"/ready","ready\n");
      const fd=fs.openSync(dir+"/release","r");
      fs.readSync(fd,Buffer.alloc(1),0,1,null);
      fs.closeSync(fd);
    ' "$tmp"
  ) &
  holder=$!
  read -r -t 10 signal <&"$ready_fd"
  [[ "$signal" == ready ]]
  rc=0
  (run_locked "$lock" "$owner" /bin/true) || rc=$?
  [[ "$rc" == 75 ]]
  echo 'NODE_RESIDENT_LIFETIME_EXCLUSION=PASS'
  kill -KILL "$holder"
  wait "$holder" 2>/dev/null || true
  holder=''
  (run_locked "$lock" "$owner" /bin/true)
  echo 'KERNEL_RELEASE_AFTER_PROCESS_DEATH=PASS'
  ln -s "$lock" "$tmp/alias"
  if validate_lock "$tmp/alias" "$owner"; then exit 1; fi
  echo 'SYMLINK_REJECTED=PASS'
  ln "$lock" "$tmp/hardlink"
  if validate_lock "$lock" "$owner"; then exit 1; fi
  rm "$tmp/hardlink"
  echo 'MULTIPLE_LINKS_REJECTED=PASS'
  chmod 0666 "$lock"
  if validate_lock "$lock" "$owner"; then exit 1; fi
  chmod 0644 "$lock"
  echo 'WRITABLE_AUTHORITY_REJECTED=PASS'
  echo 'PRODUCTION_MUTATIONS=0'
  exit 0
fi

[[ "${1:-}" == -- && "$#" -ge 2 ]] || { echo 'Usage: fabric-stateful-authority.sh -- command [args...]' >&2; exit 64; }
shift
run_locked /var/lib/evercraft-release-authority/fabric-stateful-writer.lock 0 "$@"
