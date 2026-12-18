#!/usr/bin/env bash
# Systemia / YTP: read-only NextGen recovery survey.
# Never publishes, changes DNS, starts services, sends emails, or prints secrets.
set -Eeuo pipefail
umask 077
export LC_ALL=C

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="${1:-$HOME/.local/state/evercraft/ytp-recovery/$STAMP}"
mkdir -p "$OUT"
chmod 700 "$OUT"
REPORT="$OUT/inventory.txt"
exec > >(tee "$REPORT") 2>&1

echo "YTP RECOVERY INVENTORY UTC=$STAMP"
echo "STATUS=READ_ONLY"
echo "HOST=$(hostname)"
echo "USER=$(id -un)"
echo
echo "=== CAPACITY ==="
df -h "$HOME" || true
echo
echo "=== KNOWN REPOSITORIES / DIRECTORIES ==="
for root in "$HOME/.local/share/evercraft" "$HOME/.local/state/evercraft" "$HOME/projects" "$HOME/src"; do
  [ -d "$root" ] || continue
  printf 'ROOT=%s\n' "$root"
  find "$root" -maxdepth 7 \( -type d -o -type f \) \
    \( -iname '*yakima*tax*' -o -iname '*tax*pros*' -o -iname '*ytp*' \) \
    -not -path '*/node_modules/*' -not -path '*/.git/objects/*' \
    -print 2>/dev/null | head -100 || true
done
echo
echo "=== CHECK CANDIDATE PUBLIC ROOTS ==="
for root in "$HOME/.local/share/evercraft/storage/engineering" "$HOME/.local/state/evercraft" "$HOME"; do
  [ -d "$root" ] || continue
  find "$root" -maxdepth 5 -type d -name .git \
    -not -path '*/node_modules/*' -print 2>/dev/null |
  head -40 |
  while IFS= read -r dotgit; do
    repo="${dotgit%/.git}"
    printf 'REPO=%s\n' "$repo"
    git -C "$repo" rev-parse --short HEAD 2>/dev/null || true
    git -C "$repo" branch --list '*ytp*' '*tax*' 2>/dev/null | head -20 || true
  done
done
echo
echo "=== LOCAL WEB SERVICE HINTS (NO CREDENTIALS) ==="
for dir in "$HOME/.config/systemd/user" /etc/caddy; do
  if [ -d "$dir" ]; then
    find "$dir" -maxdepth 2 -type f \( -iname '*tax*' -o -iname '*ytp*' \) -print 2>/dev/null || true
  fi
done
echo
echo "=== DOMAIN DNS READBACK (NO MUTATIONS) ==="
if command -v getent >/dev/null 2>&1; then
  getent ahostsv4 yakimataxpros.com | awk '{print $1}' | sort -u || true
fi
echo
echo "=== REVIEW GATES ==="
echo "DOMAIN_CONTROL=UNVERIFIED"
echo "CANONICAL_SOURCE=UNVERIFIED"
echo "VERIFIED_PROFESSIONALS=UNVERIFIED"
echo "BBSI_APPROVAL=NOT_GRANTED"
echo "PRODUCTION_MODIFIED=FALSE"
echo "EXTERNAL_MESSAGES_SENT=FALSE"
echo "NEXT=Review paths manually; identify actual deployed source, rollback, hosting ownership, privacy design and licensing checks before staging."
echo "REPORT=$REPORT"
