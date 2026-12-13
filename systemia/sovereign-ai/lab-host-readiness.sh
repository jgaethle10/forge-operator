#!/usr/bin/env bash
set -euo pipefail

# Read-only host readiness; no installation, model requests, persistent writes,
# privilege escalation, or service changes. Namespace probe is transient.
printf '=== SOVEREIGN AI LAB HOST READINESS R0 ===\n'
printf 'Kernel: '; uname -s
printf 'Architecture: '; uname -m
printf 'CPU count: '; getconf _NPROCESSORS_ONLN
awk '/^MemTotal:|^MemAvailable:/ {print}' /proc/meminfo
df -Pk /tmp | awk 'NR==2 {print "Temporary filesystem available KiB: " $4}'
for tool in node ollama unshare timeout ip; do
  if command -v "$tool" >/dev/null 2>&1; then
    printf 'Tool %s: present\n' "$tool"
  else
    printf 'Tool %s: missing\n' "$tool"
  fi
done
if command -v node >/dev/null 2>&1; then
  printf 'Node version: '; node --version
fi
if command -v unshare >/dev/null 2>&1 && command -v timeout >/dev/null 2>&1; then
  if timeout 5s unshare --user --map-root-user --net -- sh -c '
    set -eu
    test "$(ls -1 /sys/class/net)" = lo
    test "$(wc -l < /proc/net/route)" -eq 1
  ' >/dev/null 2>&1; then
    printf 'Transient unprivileged network namespace: available; loopback-only interface and no IPv4 routes observed\n'
  else
    printf 'Transient unprivileged network namespace: unavailable or observation failed\n'
  fi
else
  printf 'Transient unprivileged network namespace: not tested\n'
fi
printf 'Model requests: 0\n'
printf 'Installation authorized: false\n'
printf 'Physical offline inference verified: false\n'
printf 'Note: this report does not establish a disposable execution host, resource reservation or sandbox security.\n'
