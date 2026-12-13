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
if command -v nproc >/dev/null 2>&1; then
  printf 'CPU_LOGICAL_CORES=%s\n' "$(nproc)"
fi
if command -v lscpu >/dev/null 2>&1; then
  lscpu 2>/dev/null | awk -F: '/^Model name:/ {gsub(/^[ \t]+/, "", $2); print "CPU_MODEL="$2; exit}'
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
if [[ -x /usr/bin/python3 ]]; then
  /usr/bin/python3 -B - <<'PY'
import importlib.util, platform
print("SYSTEM_PYTHON_VERSION=" + platform.python_version())
print("SYSTEM_PYTHON_PILLOW_AVAILABLE=" + str(importlib.util.find_spec("PIL") is not None).lower())
PY
fi

printf '\n[GRAPHICS]\n'
printf '[WSL_GRAPHICS_BRIDGE]\n'
printf 'DISPLAY=%s\n' "${DISPLAY:-unset}"
printf 'WAYLAND_DISPLAY=%s\n' "${WAYLAND_DISPLAY:-unset}"
if [[ -d /mnt/wslg ]]; then printf 'WSLG_RUNTIME=present\n'; else printf 'WSLG_RUNTIME=not_visible\n'; fi
if [[ -d /usr/lib/wsl/lib ]]; then printf 'WSL_GRAPHICS_LIB_DIR=present\n'; else printf 'WSL_GRAPHICS_LIB_DIR=not_visible\n'; fi
for lib in libd3d12.so libdxcore.so libvulkan.so.1 libGLX_mesa.so.0; do
  if [[ -e "/usr/lib/wsl/lib/$lib" ]]; then printf 'WSL_GRAPHICS_LIBRARY=%s\n' "$lib"; fi
done
if [[ -d /usr/lib/wsl/drivers ]]; then printf 'WSL_HOST_DRIVER_SHARE=present\n'; else printf 'WSL_HOST_DRIVER_SHARE=not_visible\n'; fi
for node in /sys/class/drm/renderD*/device; do
  [[ -e "$node" ]] || continue
  printf 'DRM_SYSFS_VENDOR=%s\n' "$(cat "$node/vendor" 2>/dev/null || printf unavailable)"
  printf 'DRM_SYSFS_DEVICE=%s\n' "$(cat "$node/device" 2>/dev/null || printf unavailable)"
  printf 'DRM_SYSFS_DRIVER=%s\n' "$(basename "$(readlink -f "$node/driver" 2>/dev/null)" 2>/dev/null || printf unavailable)"
done
PS_BIN="$(command -v powershell.exe || command -v pwsh.exe || true)"
if [[ -n "$PS_BIN" ]]; then
  printf 'WINDOWS_GPU_QUERY=attempted_read_only\n'
  if command -v timeout >/dev/null 2>&1; then
    timeout 12s "$PS_BIN" -NoLogo -NoProfile -NonInteractive -Command '$cs=Get-CimInstance Win32_ComputerSystem; "WINDOWS_PHYSICAL_RAM_GIB=$([math]::Round($cs.TotalPhysicalMemory/1GB,2))"; $os=Get-CimInstance Win32_OperatingSystem; "WINDOWS_FREE_RAM_GIB=$([math]::Round($os.FreePhysicalMemory/1MB,2))"; Get-CimInstance Win32_VideoController | ForEach-Object { "WINDOWS_GPU_NAME=$($_.Name)"; "WINDOWS_GPU_DRIVER=$($_.DriverVersion)"; "WINDOWS_GPU_DRIVER_DATE=$($_.DriverDate)"; "WINDOWS_GPU_PROCESSOR=$($_.VideoProcessor)"; "WINDOWS_GPU_ADAPTER_RAM_BYTES=$($_.AdapterRAM)"; "WINDOWS_GPU_MODE=$($_.VideoModeDescription)" }' 2>/dev/null | tr -d '\r' || printf 'WINDOWS_GPU_QUERY=unavailable_or_timed_out\n'
  else
    "$PS_BIN" -NoLogo -NoProfile -NonInteractive -Command '$cs=Get-CimInstance Win32_ComputerSystem; "WINDOWS_PHYSICAL_RAM_GIB=$([math]::Round($cs.TotalPhysicalMemory/1GB,2))"; $os=Get-CimInstance Win32_OperatingSystem; "WINDOWS_FREE_RAM_GIB=$([math]::Round($os.FreePhysicalMemory/1MB,2))"; Get-CimInstance Win32_VideoController | ForEach-Object { "WINDOWS_GPU_NAME=$($_.Name)"; "WINDOWS_GPU_DRIVER=$($_.DriverVersion)"; "WINDOWS_GPU_DRIVER_DATE=$($_.DriverDate)"; "WINDOWS_GPU_PROCESSOR=$($_.VideoProcessor)"; "WINDOWS_GPU_ADAPTER_RAM_BYTES=$($_.AdapterRAM)"; "WINDOWS_GPU_MODE=$($_.VideoModeDescription)" }' 2>/dev/null | tr -d '\r' || printf 'WINDOWS_GPU_QUERY=unavailable\n'
  fi
else
  printf 'WINDOWS_GPU_QUERY=POWERSHELL_NOT_FOUND\n'
fi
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
