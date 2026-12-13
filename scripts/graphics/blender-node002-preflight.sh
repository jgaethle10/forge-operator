#!/usr/bin/env bash
# Read-only graphics/Blender readiness probe for the existing Node002 workstation.
# No installs, network calls, files written, services changed, or production mutations.
set -Eeuo pipefail

printf 'EVERCRAFT_GRAPHICS_PREFLIGHT=1\n'
printf 'HOSTNAME=%s\n' "$(hostname 2>/dev/null || printf unknown)"
printf 'KERNEL=%s\n' "$(uname -srm 2>/dev/null || printf unknown)"
if [[ -r /etc/os-release ]]; then
  . /etc/os-release
  printf 'OS=%s\n' "${PRETTY_NAME:-unknown}"
fi
if grep -qi microsoft /proc/version 2>/dev/null; then
  printf 'WSL=true\n'
else
  printf 'WSL=false_or_unknown\n'
fi

if command -v free >/dev/null 2>&1; then
  free -h | awk 'NR==2 {print "MEMORY_TOTAL="$2, "MEMORY_AVAILABLE="$7}'
fi
if command -v df >/dev/null 2>&1; then
  df -P "$HOME" | awk 'NR==2 {print "HOME_DISK_SIZE="$2, "HOME_DISK_AVAILABLE="$4, "HOME_DISK_USE="$5}'
fi

printf '\n[TOOLS]\n'
for name in blender python3 node npm ffmpeg chromium chromium-browser google-chrome google-chrome-stable microsoft-edge glxinfo vulkaninfo lspci nvidia-smi; do
  if command -v "$name" >/dev/null 2>&1; then
    printf '%s=%s\n' "$name" "$(command -v "$name")"
  else
    printf '%s=NOT_FOUND\n' "$name"
  fi
done

printf '\n[VERSIONS]\n'
if command -v blender >/dev/null 2>&1; then
  if command -v timeout >/dev/null 2>&1; then
    timeout 10s blender --version 2>&1 | head -n 2 || true
  else
    blender --version 2>&1 | head -n 2 || true
  fi
else
  printf 'BLENDER_VERSION=UNAVAILABLE\n'
fi
if command -v python3 >/dev/null 2>&1; then
  python3 -B - <<'PY'
import importlib.util, platform, sys
print("PYTHON_VERSION=" + platform.python_version())
print("PYTHON_AT_LEAST_3_10=" + str(sys.version_info >= (3, 10)).lower())
print("PILLOW_AVAILABLE=" + str(importlib.util.find_spec("PIL") is not None).lower())
PY
fi
if command -v node >/dev/null 2>&1; then
  node -e 'const [major,minor]=process.versions.node.split(".").map(Number); console.log("NODE_VERSION="+process.versions.node); console.log("NODE_AT_LEAST_20="+(major>=20));'
fi
if command -v npm >/dev/null 2>&1; then
  printf 'NPM_VERSION=%s\n' "$(npm --version 2>/dev/null || printf unavailable)"
fi

printf '\n[GRAPHICS]\n'
if command -v lspci >/dev/null 2>&1; then
  lspci -nn 2>/dev/null | grep -Ei 'VGA|3D controller|Display controller' | sed -E 's/^[^:]+: //' || true
else
  printf 'PCI_GRAPHICS=UNAVAILABLE_LSPCI_NOT_INSTALLED\n'
fi
if command -v glxinfo >/dev/null 2>&1; then
  glxinfo -B 2>/dev/null | awk '/OpenGL vendor|OpenGL renderer|OpenGL version/ {print}' || true
else
  printf 'OPENGL_INFO=UNAVAILABLE\n'
fi
if command -v vulkaninfo >/dev/null 2>&1; then
  vulkaninfo --summary 2>/dev/null | grep -E 'deviceName|driverName|apiVersion' | head -n 12 || true
else
  printf 'VULKAN_INFO=UNAVAILABLE\n'
fi
if command -v nvidia-smi >/dev/null 2>&1; then
  nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader 2>/dev/null || true
else
  printf 'NVIDIA_GPU=NOT_DETECTED_BY_NVIDIA_SMI\n'
fi
render_nodes=0
for path in /dev/dri/renderD*; do
  if [[ -e "$path" ]]; then
    printf 'DRM_RENDER_NODE=%s\n' "${path##*/}"
    render_nodes=1
  fi
done
if [[ "$render_nodes" -eq 0 ]]; then
  printf 'DRM_RENDER_NODE=NONE_VISIBLE\n'
fi

printf '\n[SAFETY]\n'
printf 'NETWORK_PROBES=0\nPACKAGE_INSTALLS=0\nFILES_WRITTEN=0\nSERVICE_CHANGES=0\nPRODUCTION_MUTATIONS=0\n'
printf 'NOTE=Run on Node002/NextGen, not Penguin. Output contains capability metadata only; do not append credentials or private file paths.\n'
