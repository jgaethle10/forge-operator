#!/usr/bin/env bash
# Graphtia NextGen pilot: environment probe and verified package staging only.
# No installation, sudo, service changes, repository indexing, or agent permissions.
set -Eeuo pipefail
umask 077

MODE="${1:---probe}"
SHA="25e40b62a582c9ac8b2e2ee838df6315f167025e4db9b7c080d53b3bf7d57a00"
PKG="graphtia-explorer_0.1.101-1_amd64.deb"
URL="https://graphtia.com/api/releases/download/e851a214-067a-4d30-b9b6-c13ed0c36de8"
DIR="$HOME/.local/share/evercraft/storage/engineering/graphtia-pilot"

case "$MODE" in
  --probe|--stage) ;;
  *) printf 'Usage: %s [--probe|--stage]\n' "$0" >&2; exit 2 ;;
esac

printf 'GRAPHTIA_PILOT_MODE=%s\n' "$MODE"
printf 'HOST=%s\n' "$(hostname)"
printf 'ARCH=%s\n' "$(uname -m)"
printf 'KERNEL=%s\n' "$(uname -sr)"
if test -f /etc/os-release; then
  . /etc/os-release
  printf 'OS=%s\n' "$PRETTY_NAME"
fi
if grep -qiE 'microsoft|wsl' /proc/sys/kernel/osrelease 2>/dev/null; then
  echo "ENVIRONMENT=WSL"
else
  echo "ENVIRONMENT=NATIVE_LINUX_OR_OTHER"
fi
if test -n "${DISPLAY:-}" || test -n "${WAYLAND_DISPLAY:-}"; then
  echo "DISPLAY_IN_THIS_SHELL=SET"
else
  echo "DISPLAY_IN_THIS_SHELL=UNSET"
fi
if test -d /mnt/wslg; then
  echo "WSLG_FILES=AVAILABLE"
else
  echo "WSLG_FILES=NOT_FOUND"
fi
printf 'GUI_CHECK_REQUIRED=TRUE\n'
df -h "$HOME" | tail -1
printf 'SOURCE=%s\n' "https://graphtia.com/downloads"
printf 'EXPECTED_SHA256=%s\n' "$SHA"

if test "$MODE" = "--probe"; then
  echo "NO_FILES_DOWNLOADED=TRUE"
  echo "INSTALLED_BY_SCRIPT=FALSE"
  exit 0
fi

test "$(uname -m)" = "x86_64" || {
  echo "BLOCKED: Graphtia Linux package is x86-64 only" >&2
  exit 1
}
command -v curl >/dev/null || {
  echo "BLOCKED: curl not installed" >&2
  exit 1
}
command -v dpkg-deb >/dev/null || {
  echo "BLOCKED: dpkg-deb not installed" >&2
  exit 1
}
command -v sha256sum >/dev/null || {
  echo "BLOCKED: sha256sum not installed" >&2
  exit 1
}
mkdir -p -- "$DIR"
TMP="$(mktemp "$DIR/.graphtia.XXXXXXXX")"
trap 'rm -f -- "$TMP"' EXIT
curl --fail --location --show-error --silent --retry 2 \
  --proto '=https' --tlsv1.2 --output "$TMP" "$URL"
printf '%s  %s\n' "$SHA" "$TMP" | sha256sum -c -
test "$(dpkg-deb -f "$TMP" Architecture)" = "amd64" || {
  echo "BLOCKED: package architecture mismatch" >&2
  exit 1
}
test "$(dpkg-deb -f "$TMP" Package)" = "graphtia-explorer" || {
  echo "BLOCKED: package name mismatch" >&2
  exit 1
}
DEST="$DIR/$PKG"
mv -f -- "$TMP" "$DEST"
printf 'PACKAGE_STAGED=%s\n' "$DEST"
dpkg-deb -f "$DEST" Package Version Architecture
echo "PACKAGE_SHA256_VERIFIED=TRUE"
echo "INSTALL_PERFORMED=FALSE"
echo "MCP_CONFIG_CHANGED=FALSE"
echo "PRODUCTION_MODIFIED=FALSE"
echo "NEXT=Review the package maintainer scripts, GUI readiness and README before any installation."
