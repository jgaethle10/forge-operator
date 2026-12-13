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

for tool in node ollama unshare timeout ip systemd-run docker podman bwrap firejail strace; do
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
    console.log(JSON.stringify({available:false,http_status:response.status,inference_requests:0}));
  } else {
    const body = await response.json();
    const models = Array.isArray(body.models) ? body.models : [];
    console.log(JSON.stringify({
      available:true,
      metadata_only:true,
      inference_requests:0,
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
    inference_requests:0,
    reason:error.cause?.code ?? error.name ?? 'unavailable'
  }));
}
NODE
else
  printf 'Node unavailable; local model inventory not queried.\n'
fi

printf '\n=== USER-NAMESPACE CREATION TEST ===\n'
if command -v unshare >/dev/null 2>&1 && command -v timeout >/dev/null 2>&1; then
  if userns_output="$(timeout 5s unshare --user --map-root-user --fork sh -c '
    set -eu
    printf "child_userns=%s\n" "$(readlink /proc/self/ns/user)"
    printf "mapped_uid=%s\n" "$(id -u)"
    cat /proc/self/uid_map
  ' 2>&1)"; then
    printf 'Result: PASS\n%s\n' "$userns_output"
  else
    userns_status=$?
    printf 'Result: FAIL (exit %s)\n' "$userns_status"
    if [[ -n "$userns_output" ]]; then printf 'Diagnostic: %s\n' "$userns_output"; else printf 'Diagnostic: no output captured\n'; fi
  fi

  printf '\n=== NETWORK-NAMESPACE CREATION AND OBSERVATION ===\n'
  parent_netns="$(readlink /proc/self/ns/net)"
  printf 'parent_netns=%s\n' "$parent_netns"
  if namespace_output="$(PARENT_NETNS="$parent_netns" timeout 5s unshare --user --map-root-user --net --fork sh -c '
    set -eu
    child_netns="$(readlink /proc/self/ns/net)"
    interfaces="$(ip -o link show | awk -F": " "{print \$2}" | sed "s/@.*//" | sort | paste -sd, -)"
    ipv4_routes="$(ip -4 route show)"
    ipv6_routes="$(ip -6 route show)"
    printf "child_netns=%s\n" "$child_netns"
    printf "interfaces=%s\n" "$interfaces"
    printf "ipv4_routes_begin\n%s\nipv4_routes_end\n" "$ipv4_routes"
    printf "ipv6_routes_begin\n%s\nipv6_routes_end\n" "$ipv6_routes"
    test "$child_netns" != "$PARENT_NETNS"
    test "$interfaces" = "lo"
    test -z "$ipv4_routes"
    test -z "$ipv6_routes"
  ' 2>&1)"; then
    printf 'Result: PASS (distinct network namespace; loopback only; no IPv4/IPv6 routes observed)\n%s\n' "$namespace_output"
  else
    namespace_status=$?
    printf 'Result: FAIL or observation mismatch (exit %s)\n' "$namespace_status"
    if [[ -n "$namespace_output" ]]; then printf 'Diagnostic: %s\n' "$namespace_output"; else printf 'Diagnostic: no output captured\n'; fi
    printf 'Note: creation failure and post-creation observation mismatch are now distinguishable from the child output when available.\n'
  fi
else
  printf 'Result: NOT TESTED (unshare or timeout missing)\n'
fi


printf '\n=== LOCAL MODEL STORE CANDIDATE (READ-ONLY) ===\n'
if [[ -n "$(printenv OLLAMA_MODELS 2>/dev/null || true)" ]]; then
  model_store_candidate="$(printenv OLLAMA_MODELS)"
  model_store_source="OLLAMA_MODELS environment override"
else
  model_store_candidate="$HOME/.ollama/models"
  model_store_source="current-user Ollama default"
fi
if [[ -d "$model_store_candidate/manifests" && -d "$model_store_candidate/blobs" ]]; then
  printf 'Candidate: present (%s)\n' "$model_store_source"
  printf 'Model store path is intentionally not printed.\n'
else
  printf 'Candidate: not found (%s)\n' "$model_store_source"
  printf 'The active Ollama service may use another account or OLLAMA_MODELS override.\n'
fi

printf '\n=== BUBBLEWRAP READ-ONLY FILESYSTEM + NETWORK PROBE ===\n'
if command -v bwrap >/dev/null 2>&1 && command -v timeout >/dev/null 2>&1; then
  if bwrap_output="$(timeout 8s bwrap \
    --unshare-user --unshare-net --unshare-pid --unshare-ipc --unshare-uts \
    --die-with-parent \
    --ro-bind / / \
    --tmpfs /home --tmpfs /root --tmpfs /tmp --tmpfs /run --tmpfs /var \
    --tmpfs /mnt --tmpfs /media --tmpfs /opt --tmpfs /srv \
    --proc /proc --dev /dev \
    --setenv HOST_HOME "$HOME" \
    -- /bin/sh -c '
      set -eu
      parent_netns="$1"
      child_netns="$(readlink /proc/self/ns/net)"
      ip link set lo up
      interfaces="$(ip -o link show | awk -F": " "{print \\$2}" | sed "s/@.*//" | sort | paste -sd, -)"
      defaults="$(ip -4 route show default; ip -6 route show default)"
      root_opts="$(awk '\\''$5=="/" {print $6; exit}'\\'' /proc/self/mountinfo)"
      printf "child_netns=%s\n" "$child_netns"
      printf "interfaces=%s\n" "$interfaces"
      if [ -n "$defaults" ]; then printf "default_routes=%s\n" "$defaults"; else printf "default_routes=none\n"; fi
      printf "root_mount_options=%s\n" "$root_opts"
      if [ ! -e "$HOST_HOME" ]; then printf "host_home_hidden=yes\n"; else printf "host_home_hidden=no\n"; fi
      test "$child_netns" != "$parent_netns"
      test "$interfaces" = "lo"
      test -z "$defaults"
      case ",$root_opts," in *,ro,*) ;; *) exit 21 ;; esac
      test ! -e "$HOST_HOME"
    ' sh "$(readlink /proc/self/ns/net)" 2>&1)"; then
    printf 'Result: PASS (distinct network namespace; loopback only; no default routes; root read-only; host home hidden)\n%s\n' "$bwrap_output"
  else
    bwrap_status=$?
    printf 'Result: FAIL or unavailable (exit %s)\n' "$bwrap_status"
    if [[ -n "$bwrap_output" ]]; then printf 'Diagnostic: %s\n' "$bwrap_output"; else printf 'Diagnostic: no output captured\n'; fi
  fi
else
  printf 'Result: NOT TESTED (bwrap or timeout missing)\n'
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
