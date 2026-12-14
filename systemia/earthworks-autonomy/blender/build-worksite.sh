#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

PIN="38cdb7e688d25617d07ef247a05507fe2a4ce731"
ROOT="$HOME/.local/share/evercraft/earthworks"
MATERIALS="$ROOT/terrain-materials"
RUNTIME="$HOME/.local/share/evercraft/runtimes/blender-5.3.0/blender"
LIVE="$(systemctl --user show evercraft-local-organism.service -p WorkingDirectory --value)"
RUN="$(mktemp -d)"
trap 'rm -rf -- "$RUN"' EXIT

git -C "$RUN" init -q
git -C "$RUN" fetch --depth=1 --no-tags \
  https://github.com/jgaethle10/forge-operator.git "$PIN"
git -C "$RUN" checkout --detach -q FETCH_HEAD
test "$(git -C "$RUN" rev-parse HEAD)" = "$PIN"

P="$RUN/systemia/earthworks-autonomy"
VIEW=""
for D in "$ROOT"/machinery-preview.*; do
  if [ -f "$D/excavator.glb" ] &&
     [ -f "$D/material-loop-assets/dump-truck.glb" ] &&
     [ -f "$D/material-loop-assets/manifest.json" ] &&
     [ -d "$D/node_modules/three" ]; then
    VIEW="$D"
    break
  fi
done
test -n "$VIEW" || { echo "HOLD: verified local machinery preview/assets not found" >&2; exit 1; }

if [ ! -x "$RUNTIME" ]; then
  echo "Blender 5.3.0 will be installed in user space (~407 MB); no sudo or system packages."
  bash "$P/blender/install-blender.sh"
fi
test -x "$RUNTIME"

echo "=== VERIFIED TERRAIN MATERIAL INTAKE ==="
if [ -f "$MATERIALS/receipt.json" ]; then
  echo "REUSING_EXISTING_TERRAIN_RECEIPT=$MATERIALS/receipt.json"
elif [ -e "$MATERIALS" ]; then
  echo "HOLD: terrain-material directory exists without a valid receipt; refusing to overwrite it" >&2
  exit 1
else
  MATERIAL_STAGE="$(mktemp -d "$ROOT/.terrain-materials-intake.XXXXXXXX")"
  rmdir "$MATERIAL_STAGE"
  if python3 "$P/capture-quarry-materials.py" "$MATERIAL_STAGE"; then
    mv -- "$MATERIAL_STAGE" "$MATERIALS"
    echo "TERRAIN_MATERIAL_INTAKE=PASS"
  else
    rm -rf -- "$MATERIAL_STAGE"
    echo "WARNING: PBR intake unavailable; continuing with deterministic procedural materials."
    MATERIALS="$RUN/no-terrain-materials"
    mkdir -p "$MATERIALS"
  fi
fi

TSX_CWD="$LIVE"
if [ ! -d "$TSX_CWD/node_modules/tsx" ]; then
  TSX_CWD="$RUN/tsx-runtime"
  mkdir -p "$TSX_CWD"
  npm install --prefix "$TSX_CWD" --no-save --no-audit --no-fund tsx@4.21.0
fi

OUT="$ROOT/worksite-blender-$(date +%Y%m%d-%H%M%S)"
echo "=== GENERATE CANONICAL WORLD ENGINE MANIFEST ==="
(
  cd "$TSX_CWD"
  node --import tsx "$P/generate-worksite-world.mjs" \
    --assets "$VIEW" --terrain-assets "$MATERIALS" --out "$OUT"
)

echo "=== BLENDER PRIVATE REVIEW RENDER ==="
ARGS=(--manifest "$OUT/worksite-world.json" --assets "$VIEW" --terrain-assets "$MATERIALS" --out "$OUT")
if [ "${1:-}" = "--clip" ]; then ARGS+=(--clip); fi
"$RUNTIME" --background --factory-startup \
  --python "$P/blender/build-worksite.py" -- "${ARGS[@]}"

echo "=== PRIVATE OUTPUTS ==="
find "$OUT" -maxdepth 1 -type f -printf '%f %s bytes\n' | sort
echo "OUTPUT=$OUT"
if command -v explorer.exe >/dev/null 2>&1 && command -v wslpath >/dev/null 2>&1; then
  explorer.exe "$(wslpath -w "$OUT")" || true
fi
echo "PUBLICATION_AUTHORIZED=false"
echo "CUSTOMER_DELIVERY_AUTHORIZED=false"
