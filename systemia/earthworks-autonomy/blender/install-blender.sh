#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

VERSION="5.3.0"
ARCHIVE="blender-5.3.0-linux-x64.tar.xz"
ARCHIVE_DIR="blender-5.3.0-linux-x64"
BYTES="406944100"
BASE="https://download.blender.org/release/Blender5.3"
ROOT="${XDG_DATA_HOME:-$HOME/.local/share}/evercraft/runtimes"
DEST="$ROOT/blender-$VERSION"

mkdir -p "$ROOT"

if [ -x "$DEST/blender" ]; then
  "$DEST/blender" --background --factory-startup --python-expr \
    'import bpy; print("BLENDER_RUNTIME_OK="+bpy.app.version_string)'
  exit 0
fi

if [ -e "$DEST" ]; then
  echo "HOLD: incomplete runtime already exists at $DEST" >&2
  exit 1
fi

STAGE="$(mktemp -d "$ROOT/.blender-$VERSION.XXXXXXXX")"
trap 'rm -rf -- "$STAGE"' EXIT

echo "=== OFFICIAL BLENDER $VERSION USER-SPACE INSTALL ==="
curl --proto '=https' --proto-redir '=https' --fail --location \
  --retry 3 --max-time 900 --max-filesize "$BYTES" "$BASE/$ARCHIVE" -o "$STAGE/$ARCHIVE"
curl --proto '=https' --proto-redir '=https' --fail --location \
  --retry 3 --max-time 60 "$BASE/blender-$VERSION.sha256" -o "$STAGE/checksums.sha256"

ACTUAL_BYTES="$(stat -c '%s' "$STAGE/$ARCHIVE")"
test "$ACTUAL_BYTES" = "$BYTES"

EXPECTED_SHA="$(python3 - "$STAGE/checksums.sha256" "$ARCHIVE" <<'PY'
import re, sys
path, filename = sys.argv[1:]
matches = []
for line in open(path, encoding="utf-8"):
    if filename not in line:
        continue
    match = re.search(r"(?<![0-9a-fA-F])[0-9a-fA-F]{64}(?![0-9a-fA-F])", line)
    if match:
        matches.append(match.group(0).lower())
if len(matches) != 1:
    raise SystemExit("official checksum entry missing or ambiguous")
print(matches[0])
PY
)"

if ! [[ "$EXPECTED_SHA" =~ ^[a-f0-9]{64}$ ]]; then
  echo "HOLD: official SHA-256 entry missing or ambiguous" >&2
  exit 1
fi

printf '%s  %s\n' "$EXPECTED_SHA" "$STAGE/$ARCHIVE" | sha256sum --check -

python3 - "$STAGE/$ARCHIVE" "$ARCHIVE_DIR" <<'PY'
import pathlib, posixpath, sys, tarfile
archive, expected = sys.argv[1:]
with tarfile.open(archive, "r:xz") as tf:
    members = tf.getmembers()
    if not members:
        raise SystemExit("empty Blender archive")
    for member in members:
        name = pathlib.PurePosixPath(member.name)
        if name.is_absolute() or ".." in name.parts or not name.parts or name.parts[0] != expected:
            raise SystemExit("unsafe archive member: " + member.name)
        if member.issym() or member.islnk():
            target = posixpath.normpath(posixpath.join(posixpath.dirname(member.name), member.linkname))
            if target.startswith("/") or target == ".." or target.startswith("../") or not (target == expected or target.startswith(expected + "/")):
                raise SystemExit("unsafe archive link: " + member.name)
print("ARCHIVE_PATH_PREFLIGHT=PASS")
PY

tar -xf "$STAGE/$ARCHIVE" -C "$STAGE" --no-same-owner --no-same-permissions
test -x "$STAGE/$ARCHIVE_DIR/blender"
"$STAGE/$ARCHIVE_DIR/blender" --background --factory-startup --python-expr \
  'import bpy; print("BLENDER_RUNTIME_OK="+bpy.app.version_string)'
mv "$STAGE/$ARCHIVE_DIR" "$DEST"

echo "BLENDER_PATH=$DEST/blender"
echo "BLENDER_INSTALL=PASS"
echo "SYSTEM_PACKAGES_CHANGED=0"
echo "SUDO_USED=0"
