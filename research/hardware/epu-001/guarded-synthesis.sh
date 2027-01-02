#!/usr/bin/env bash
# One top per invocation. No installation, network, cleanup or service control.
set -euo pipefail
export LC_ALL=C
policy() {
    local disk=$1 mem=$2 load=$3 cpus=$4
    [[ $disk =~ ^[0-9]+$ && $mem =~ ^[0-9]+$ && $cpus =~ ^[1-9][0-9]*$ && $load =~ ^[0-9]+([.][0-9]+)?$ ]] || return 1
    (( disk >= 1572864 && mem >= 1572864 )) || return 1
    awk -v l="$load" -v n="$cpus" 'BEGIN {exit !(l <= n/2)}'
}
if [[ ${1:---check} == --self-test ]]; then
    policy 1572864 1572864 2 4
    ! policy 954368 2097152 0 4 || exit 1
    ! policy 1572863 2097152 0 4 || exit 1
    ! policy 2097152 1572863 0 4 || exit 1
    ! policy 2097152 2097152 2.01 4 || exit 1
    ! policy 2097152 2097152 0 0 || exit 1
    ! policy unknown 2097152 0 4 || exit 1
    ! policy 2097152 2097152 unknown 4 || exit 1
    echo POLICY_SELF_TEST_PASS_8
    exit 0
fi
mode=${1:---check}
[[ $mode == --check || $mode == --run ]] || { echo 'Use --check or --run TOP EVIDENCE_DIR'; exit 2; }
if [[ $mode == --run ]]; then
    [[ $# == 3 ]] || exit 2
    top=$2
    case $top in
        epu_tile|gemv16|epu_tile_narrow|gemv16_narrow) src="$top.sv";;
        epu_mmio) src='gemv16_narrow.sv epu_mmio.sv';;
        *) echo INVALID_TOP; exit 2;;
    esac
    cd -- "$3"
else
    cd -- "$HOME"
fi
check_resources() {
    local disk mem load cpus
    disk=$(df -Pk . | awk 'NR==2 {print $4}')
    mem=$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)
    read -r load _ < /proc/loadavg
    cpus=$(nproc)
    printf 'disk_kib=%s available_memory_kib=%s load1=%s cpus=%s\n' "$disk" "$mem" "$load" "$cpus"
    policy "$disk" "$mem" "$load" "$cpus" || { echo BLOCKED_RESOURCE_HEADROOM; return 1; }
    for tool in yosys nice ionice timeout flock prlimit sha256sum; do
        command -v "$tool" >/dev/null || { echo "BLOCKED_MISSING_TOOL=$tool"; return 1; }
    done
    echo RESOURCE_GATE_PASS
}
check_resources || exit 2
[[ $mode == --run ]] || exit 0
# Only explicitly selected evidence directory; original files are read-only inputs.
sha256sum -c evidence.sha256
exec 9>>"$HOME/.epu-synthesis.lock"
flock -n 9 || { echo BLOCKED_EPU_ALREADY_RUNNING; exit 2; }
check_resources || exit 2
out=$(mktemp -d "synth-$top.XXXXXX")
echo "EVIDENCE_DIRECTORY=$out"
# Limits apply to launched synthesis process and its descendants, not existing services.
# One process group, 120s wall time, 512 MiB virtual memory per process,
# 16 MiB per file, low scheduler and I/O priorities. Not a machine-wide quota.
if nice -n 19 ionice -c 3 timeout -k 5s 120s \
    prlimit --as=536870912 --fsize=16777216 --core=0 -- \
    yosys -Q -T -p "read_verilog -sv $src; hierarchy -check -top $top; synth -top $top; check -assert; stat; write_json $out/netlist.json" \
    > "$out/synthesis.log" 2>&1; then
    sha256sum "$out/netlist.json" "$out/synthesis.log" > "$out/evidence.sha256"
    echo "GENERIC_SYNTHESIS_PASS=$top"
else
    rc=$?
    echo "SYNTHESIS_INCOMPLETE=$rc; retained evidence at $out"
    exit "$rc"
fi
check_resources || { echo HEADROOM_REVIEW_REQUIRED; exit 2; }
