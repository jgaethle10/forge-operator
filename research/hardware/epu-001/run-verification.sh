#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
for tool in iverilog vvp yosys; do
 command -v "$tool" >/dev/null || { echo "BLOCKED: missing $tool" >&2; exit 2; }
done
out="$(mktemp -d)"
echo "Evidence directory: $out"
iverilog -g2012 -s tb_epu -o "$out/tb" epu_tile.sv gemv16.sv tb_epu.sv 2>&1 | tee "$out/compile.log"
vvp "$out/tb" | tee "$out/rtl.log"
grep -Eq '^RTL_PASS tile_cases=10260 gemv_cases=2068 stall_edges=[0-9]+$' "$out/rtl.log"
for top in epu_tile gemv16; do
 yosys -Q -T -p "read_verilog -sv $top.sv; hierarchy -check -top $top; synth -top $top; check -assert; stat; write_json $out/$top.json" 2>&1 | tee "$out/$top.synth.log"
done
sha256sum epu_tile.sv gemv16.sv tb_epu.sv run-verification.sh > "$out/source.sha256"
sha256sum "$out/"*.log "$out/"*.json > "$out/evidence.sha256"
echo "RTL_AND_GENERIC_SYNTHESIS_PASS; not FPGA timing, power or physical proof"
