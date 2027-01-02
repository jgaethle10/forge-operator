#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
for tool in iverilog vvp yosys; do command -v "$tool" >/dev/null || { echo "BLOCKED: missing $tool" >&2; exit 2; }; done
out="$(mktemp -d)"
echo "Evidence directory: $out"
sed -e 's/^ epu_tile tile(/ epu_tile_narrow tile(/' -e 's/^ gemv16 gemv(/ gemv16_narrow gemv(/' tb_epu.sv > "$out/tb_narrow.sv"
for mode in baseline narrow; do
 if [[ "$mode" == baseline ]]; then tops=(epu_tile gemv16); bench=tb_epu.sv; else tops=(epu_tile_narrow gemv16_narrow); bench="$out/tb_narrow.sv"; fi
 iverilog -g2012 -s tb_epu -o "$out/$mode.vvp" "${tops[0]}.sv" "${tops[1]}.sv" "$bench" 2>&1 | tee "$out/$mode.compile.log"
 vvp "$out/$mode.vvp" | tee "$out/$mode.rtl.log"
 grep -Eq '^RTL_PASS tile_cases=10260 gemv_cases=2068 stall_edges=[0-9]+$' "$out/$mode.rtl.log"
 for top in "${tops[@]}"; do
  yosys -Q -T -p "read_verilog -sv $top.sv; hierarchy -check -top $top; synth -top $top; check -assert; stat; write_json $out/$top.json" 2>&1 | tee "$out/$top.synth.log"
 done
done
sha256sum epu_tile*.sv gemv16*.sv tb_epu.sv run-width-review.sh > "$out/source.sha256"
sha256sum "$out/"*.log "$out/"*.json > "$out/evidence.sha256"
echo "BASELINE_AND_NARROW_RTL_AND_GENERIC_SYNTHESIS_PASS; no physical timing/power proof"
