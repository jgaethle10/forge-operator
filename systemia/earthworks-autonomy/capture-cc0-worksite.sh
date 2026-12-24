#!/usr/bin/env bash
# First commercial footage proof. Run only on an authorized owned node.
# Fetches the public CC0 original; never publishes, controls equipment, or contacts buyers.
set -Eeuo pipefail
umask 077
HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd -- "$HERE/../.." && pwd)"
DEST="${1:?usage: capture-cc0-worksite.sh NEW_OUTPUT_DIRECTORY}"
URL='https://upload.wikimedia.org/wikipedia/commons/6/61/Miejscu-pracy-koparka-budowlanych-3741.webm'
RIGHTS='https://commons.wikimedia.org/wiki/File:Miejscu-pracy-koparka-budowlanych-3741.webm (bellergy, CC0 1.0)'
EXPECTED_BYTES=100046103
EXPECTED_SHA1=28df4b9bbcc50cdfe981e5636b93300f746f3b0d
for tool in curl python3 sha1sum sha256sum stat; do command -v "$tool" >/dev/null || { echo "HOLD missing $tool" >&2; exit 2; }; done
python3 -c 'import cv2' || { echo 'HOLD existing OpenCV runtime unavailable; no packages installed' >&2; exit 2; }
test -f "$HERE/worksite_review.py"
test -f "$ROOT/public/apps/earthworks-autonomy/footage-review.html"
test ! -e "$DEST" && test ! -L "$DEST" || { echo 'HOLD output already exists' >&2; exit 2; }
mkdir -m 700 -- "$DEST"
SOURCE="$DEST/worksite-original.webm"
PART="$DEST/download.partial"
trap 'rm -f -- "$PART"' EXIT
curl --proto '=https' --proto-redir '=https' --fail --location --connect-timeout 15 --max-time 300 --max-filesize "$EXPECTED_BYTES" --user-agent 'EvercraftEarthWorks/1.0 public-media-review' "$URL" -o "$PART"
test "$(stat -c %s "$PART")" = "$EXPECTED_BYTES" || { echo 'HOLD source length mismatch' >&2; exit 3; }
test "$(sha1sum "$PART" | cut -d ' ' -f1)" = "$EXPECTED_SHA1" || { echo 'HOLD original SHA-1 mismatch' >&2; exit 3; }
mv -- "$PART" "$SOURCE"
sha256sum "$SOURCE" > "$DEST/source.sha256"
printf '%s\n' "$RIGHTS" > "$DEST/source-rights.txt"
python3 "$HERE/worksite_review.py" "$SOURCE" "$DEST/frames" --rights-ref "$RIGHTS" --interval 1 --max-seconds 21
cp -- "$ROOT/public/apps/earthworks-autonomy/footage-review.html" "$DEST/review-video.html"
printf '\nSOURCE_CHECKSUM=PASS\nFRAME_EXTRACTION=PASS\nOPERATOR_REVIEW_REQUIRED=true\nCUSTOMER_DELIVERY_AUTHORIZED=false\nOUTPUT=%s\n' "$DEST"
