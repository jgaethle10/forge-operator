#!/usr/bin/env bash
# Stage the on-demand owned inference lease on the actual unified release.
# No active checkout mutation, restart, new scheduler or production admission.
set -Eeuo pipefail
umask 077
[[ "$(id -u)" != 0 && "$(hostname | tr '[:upper:]' '[:lower:]')" == nextgen* ]]
SRC="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
ENG="$HOME/.local/share/evercraft/storage/engineering"
BASE="$ENG/one-body-recovery.HT097dfl/repo"
PREV="$ENG/internal-ops-cpu-recovery.75XImq9k/repo"
PATCH="$ENG/internal-ops-cpu-recovery.75XImq9k/internal-ops-cpu-recovery.patch"
LAB="systemia/internal-ops/decision-lab"
[[ "$(git -C "$PREV" rev-parse HEAD)" == 11d8ea208ea591479649915393de4bb715428faf ]]
[[ "$(git -C "$PREV" rev-parse HEAD^{tree})" == 31ea609e3adf9e9e551f054a76ec0c4726f8bdd0 ]]
[[ -z "$(git -C "$PREV" status --porcelain)" ]]
HEAD="$(git -C "$BASE" rev-parse HEAD)"
git -C "$BASE" merge-base --is-ancestor 40237968df3141e12559fe61374a8d8a524b002e "$HEAD"
[[ -z "$(git -C "$BASE" status --porcelain)" ]] || { echo "HOLD: parallel changes not committed"; exit 1; }
git -C "$BASE" apply --check "$PATCH"
RUN="$(mktemp -d "$ENG/internal-ops-owned-lease.XXXXXXXX")"
echo "UNIFIED_BASE=$HEAD"
echo "STAGING=$RUN/repo"
git -C "$BASE" worktree add --detach "$RUN/repo" "$HEAD"
cd "$RUN/repo"
git apply --index "$PATCH"
for F in continuity.mjs continuity.test.mjs core-bindings.mjs local-review.mjs; do
  cmp -s "$PREV/$LAB/$F" "$LAB/$F" || { echo "HOLD: unexpected predecessor $F"; exit 1; }
done
for F in continuity.mjs continuity.test.mjs core-bindings.mjs; do
  install -m 600 "$SRC/$LAB/$F" "$LAB/$F"
done
[[ ! -e "$LAB/owned-model-lease.mjs" && ! -L "$LAB/owned-model-lease.mjs" ]]
install -m 600 "$SRC/$LAB/owned-model-lease.mjs" "$LAB/owned-model-lease.mjs"
python3 - <<'PY'
from pathlib import Path
p=Path('systemia/compute/runtime-node.mjs')
s=p.read_text()
old="            SYSTEMIA_KAIDANCE_INTERNAL_OPS_LOCAL_AI:internalOpsEnv.SYSTEMIA_KAIDANCE_INTERNAL_OPS_LOCAL_AI||'',"
if s.count(old)!=1: raise SystemExit('HOLD: unified Core AI binding anchor not unique')
p.write_text(s.replace(old,old+"\n            SYSTEMIA_INTERNAL_OPS_ON_DEMAND_MODEL:internalOpsEnv.SYSTEMIA_INTERNAL_OPS_ON_DEMAND_MODEL||'',",1))
PY
for F in "$LAB"/{owned-model-lease,continuity,core-bindings,local-review}.mjs systemia/compute/runtime-node.mjs; do
  node --check "$F"
done
node "$LAB/source-proof.mjs"
node --test "$LAB/continuity.test.mjs" tests/kaidance-company-heartbeat.test.mjs
git add -- "$LAB"/{continuity,continuity.test,core-bindings,owned-model-lease}.mjs systemia/compute/runtime-node.mjs
git diff --cached --check
git diff --cached --binary > "$RUN/internal-ops-owned-lease.patch"
git -c user.name="Evercraft Integration" -c user.email="integration@evercraft.local" commit -m "Integrate bounded owned-model lease into existing One Body heartbeat"
echo "LEASE_CANDIDATE=$(git rev-parse HEAD)"
echo "LEASE_TREE=$(git rev-parse HEAD^{tree})"
echo "LEASE_PATCH=$RUN/internal-ops-owned-lease.patch"
echo "STAGED_CANDIDATE=$RUN/repo"
echo "=== REAL ISOLATED COMPANY TICK (ON-DEMAND MODEL) ==="
AVAIL="$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)"
echo "AVAILABLE_MEMORY_KIB=$AVAIL"
if [[ "$AVAIL" =~ ^[0-9]+$ ]] && (( AVAIL >= 4194304 )); then
  PROOF="$RUN/isolated-proof/kaidance-company-heartbeat"
  SYSTEMIA_INTERNAL_OPS_ON_DEMAND_MODEL=true SYSTEMIA_INTERNAL_OPS_MODEL_KEY_FILE= \
  INTERNAL_OPS_PROOF_OUT="$PROOF" node --input-type=module -e "$(cat <<'JS'
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {runCompanyHeartbeat} from './systemia/organism/kaidance-company-heartbeat-runner.mjs';
const at=new Date(),outDir=process.env.INTERNAL_OPS_PROOF_OUT;
const opts={root:process.cwd(),outDir,now:at,internalOpsEnabled:true,internalOpsAI:true};
const first=runCompanyHeartbeat(opts);
const a=first.report.internal_ops;
assert.equal(a.state,'reconciled');
assert.equal(a.simulator_status,'passed');
assert.equal(a.ai_status,'completed',JSON.stringify({reason:a.ai_hold_reason}));
assert.equal(a.ai_review_this_tick,true);
assert.equal(runCompanyHeartbeat(opts).duplicate,true);
const two=runCompanyHeartbeat({...opts,now:new Date(+at+300000)});
assert.equal(two.report.internal_ops.memory_records,2);
assert.equal(two.report.internal_ops.ai_review_this_tick,false);
const m=JSON.parse(fs.readFileSync(path.join(outDir,'internal-ops','memory.json'),'utf8'));
assert.equal(m.ai.model,'leiland-qwen3-4b');assert.match(m.ai.receipt,/^sha256:[a-f0-9]{64}$/);
assert.equal(m.history[1].ai_attempted,false);
assert.equal(fs.existsSync(path.join(os.homedir(),'.local/state/evercraft/shared-model-lease/model.lock')),false);
console.log(JSON.stringify({status:'passed',model:m.ai.model,receipt:m.ai.receipt,memory_records:2,lease_released:true,synthetic_only:true}));
console.log('ON_DEMAND_AI_AND_MEMORY_PROOF=PASS');
JS
)"
else
  echo "ON_DEMAND_AI_AND_MEMORY_PROOF=HELD_MEMORY"
fi
echo "PRODUCTION_MODIFIED=FALSE"
echo "SCHEDULERS_CREATED=FALSE"
echo "PERSISTENT_MODEL_SERVICE_CREATED=FALSE"
echo "HEARTBEAT_ACTIVATED=FALSE"
