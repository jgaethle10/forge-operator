#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

# Read-only host readiness. Ollama calls below are metadata GETs only:
# no prompts, inference, downloads, installation, service changes or privilege escalation.
printf '=== SOVEREIGN AI LAB HOST READINESS R0 ===\n'
printf 'Kernel: '; uname -s
printf 'Kernel release: '; uname -r
printf 'Architecture: '; uname -m
printf 'CPU count: '; getconf _NPROCESSORS_ONLN
awk '/^MemTotal:|^MemAvailable:/ {print}' /proc/meminfo
df -Pk /tmp | awk 'NR==2 {print "Temporary filesystem available KiB: " $4}'
if grep -qi microsoft /proc/sys/kernel/osrelease 2>/dev/null; then
  printf 'Environment hint: Microsoft/WSL kernel signature detected (not a namespace failure diagnosis)\n'
fi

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

printf '\n=== LOCAL OLLAMA MODEL INVENTORY (METADATA ONLY) ===\n'
if command -v node >/dev/null 2>&1; then
  node --input-type=module <<'NODE'
try {
  const response = await fetch('http://127.0.0.1:11434/api/tags', {
    redirect: 'error',
    signal: AbortSignal.timeout(2500)
  });
  if (!response.ok) {
    console.log(JSON.stringify({available:false,http_status:response.status,model_requests:0}));
  } else {
    const body = await response.json();
    const models = Array.isArray(body.models) ? body.models : [];
    console.log(JSON.stringify({
      available:true,
      metadata_only:true,
      model_requests:0,
      model_count:models.length,
      models:models.map(model => ({
        name:model.name ?? null,
        digest:model.digest ?? null,
        size_bytes:Number.isFinite(model.size) ? model.size : null,
        parameter_size:model.details?.parameter_size ?? null,
        quantization:model.details?.quantization_level ?? null,
        family:model.details?.family ?? null
      }))
    },null,2));
  }
} catch (error) {
  console.log(JSON.stringify({
    available:false,
    model_requests:0,
    reason:error.cause?.code ?? error.name ?? 'unavailable'
  }));
}
NODE
else
  printf 'Node unavailable; local model inventory not queried.\n'
fi

printf '\n=== TRANSIENT NETWORK NAMESPACE DIAGNOSTIC ===\n'
if command -v unshare >/dev/null 2>&1 && command -v timeout >/dev/null 2>&1; then
  namespace_output=''
  if namespace_output="$(timeout 5s unshare --user --map-root-user --net -- sh -c '
    set -eu
    test "$(ls -1 /sys/class/net)" = lo
    test "$(wc -l < /proc/net/route)" -eq 1
  ' 2>&1)"; then
    printf 'Result: available\n'
    printf 'Observation: loopback-only interface and no IPv4 routes observed\n'
  else
    namespace_status=$?
    printf 'Result: unavailable or observation failed (exit %s)\n' "$namespace_status"
    if [[ -n "$namespace_output" ]]; then
      printf 'Diagnostic: %s\n' "$namespace_output"
    else
      printf 'Diagnostic: command returned no stderr; inspect kernel/container policy.\n'
    fi
  fi
else
  printf 'Result: not tested (unshare or timeout missing)\n'
fi
for setting in /proc/sys/user/max_user_namespaces /proc/sys/kernel/unprivileged_userns_clone; do
  if [[ -r "$setting" ]]; then
    printf '%s: ' "$setting"
    cat "$setting"
  fi
done

printf '\n=== SAFETY BOUNDARY ===\n'
printf 'Ollama prompts/inference: 0\n'
printf 'Downloads or installation: 0\n'
printf 'Persistent service changes: 0\n'
printf 'Installation authorized: false\n'
printf 'Physical offline inference verified: false\n'
printf 'Note: host inventory and namespace diagnostics do not establish a disposable host, resource reservation or sandbox security.\n'
