#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
PIN=9a3cbf9ad338a9baad9653ce59e7a3c49b99edc5
BASE=research/competition-baselines-20261203
REPO=$1
git -C "$REPO" cat-file -e "$PIN^{commit}"
WORK=$(mktemp -d); trap 'rm -rf -- "$WORK"' EXIT
OUT=$(mktemp -d "$HOME/evercraft-competition-receipt.XXXXXXXX")
for f in qnx_classifier_benchmark.py voice_relay.py scout_eval.mjs grid_ingest.mjs jira_review.mjs codegeist-panel/src/graph.mjs; do
 mkdir -p "$WORK/$(dirname "$f")"
 git -C "$REPO" show "$PIN:$BASE/$f" > "$WORK/$f"
done
printf '%s\n' "$PIN" > "$OUT/source_commit.txt"
(cd "$WORK"; sha256sum qnx_classifier_benchmark.py voice_relay.py scout_eval.mjs grid_ingest.mjs jira_review.mjs codegeist-panel/src/graph.mjs) > "$OUT/source_sha256.txt"
run() { local label=$1; shift; if timeout 60s "$@" > "$OUT/$label.json" 2> "$OUT/$label.stderr"; then printf '%s PASS\n' "$label"; else printf '%s BLOCKED_OR_FAILED\n' "$label"; fi; }
if command -v python3 >/dev/null && command -v cc >/dev/null; then run qnx python3 "$WORK/qnx_classifier_benchmark.py"; else echo 'QNX host check blocked: Python3 or C compiler missing'; fi
if command -v python3 >/dev/null && python3 -c 'import websockets.asyncio.server, websockets.asyncio.client' 2>/dev/null; then run voice python3 "$WORK/voice_relay.py"; else echo 'Voice check blocked: Python websockets asyncio package missing'; fi
if command -v node >/dev/null; then
 cd "$WORK"
 run scout node --input-type=module -e 'import {checks} from "./scout_eval.mjs";const r=checks();console.log(JSON.stringify(r,null,2));process.exitCode=Number(r.checks.some(x=>!x.pass));'
 run grid node --input-type=module -e 'import {fixtureChecks} from "./grid_ingest.mjs";const r=await fixtureChecks();console.log(JSON.stringify(r,null,2));process.exitCode=Number(r.passed!==r.total);'
 run jira node --input-type=module -e 'import {testReview} from "./jira_review.mjs";const r=await testReview();console.log(JSON.stringify(r,null,2));process.exitCode=Number(r.passed!==r.total);'
 run graph node --input-type=module -e 'import {graphTests} from "./codegeist-panel/src/graph.mjs";const r=await graphTests();console.log(JSON.stringify(r,null,2));process.exitCode=Number(r.passed!==r.total);'
else echo 'Node checks blocked: Node missing'; fi
{
 echo 'Tool presence only; not authenticated or verified platform access.'
 for tool in qcc forge zstd node python3 cc; do if command -v "$tool" >/dev/null; then printf '%s present\n' "$tool"; else printf '%s missing\n' "$tool"; fi; done
} | tee "$OUT/platform_preflight.txt"
printf 'Receipts: %s\n' "$OUT"
echo 'No install, external sponsor call, production change, or scheduler created.'
