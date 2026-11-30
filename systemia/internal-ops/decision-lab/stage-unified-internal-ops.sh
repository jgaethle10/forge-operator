#!/usr/bin/env bash
# Stage only: reuse One Body's admitted company clock. Never edit active install.
set -Eeuo pipefail
umask 077
SRC="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
ENG="$HOME/.local/share/evercraft/storage/engineering"
BASE="$ENG/one-body-recovery.HT097dfl/repo"
KNOWN="6aec295c8f6c12a6bd9238d966e53997e63a91bc"
LAB="systemia/internal-ops/decision-lab"
[[ "$(id -u)" != 0 && -d "$BASE" && ! -L "$BASE" ]]
HEAD="$(git -C "$BASE" rev-parse HEAD)"
git -C "$BASE" merge-base --is-ancestor "$KNOWN" "$HEAD" || { echo "HOLD: unexpected unified lineage"; exit 1; }
# Snapshot only committed baseline. Never reset/stash/copy over concurrent revenue work.
echo "UNIFIED_BASE=$HEAD"
echo "BASE_DIRTY_ENTRIES=$(git -C "$BASE" status --porcelain | wc -l)"
RUN="$(mktemp -d "$ENG/internal-ops-unified.XXXXXXXX")"
echo "STAGING=$RUN/repo"
git -C "$BASE" worktree add --detach "$RUN/repo" "$HEAD"
cd "$RUN/repo"
mkdir -p "$LAB"
for F in index.html source-proof.mjs local-review.mjs continuity.mjs core-bindings.mjs continuity.test.mjs; do
  if [[ -e "$LAB/$F" || -L "$LAB/$F" ]]; then
    [[ ! -L "$LAB/$F" ]] && cmp -s "$SRC/$LAB/$F" "$LAB/$F" || { echo "HOLD: conflicting existing $LAB/$F"; exit 1; }
  else
    install -m 600 "$SRC/$LAB/$F" "$LAB/$F"
  fi
done
python3 - <<'PY'
from pathlib import Path
import json

def edit(p, pairs):
    s=p.read_text()
    for old,new in pairs:
        if s.count(old)!=1:
            raise SystemExit(f"HOLD: anchor not unique in {p}: {old}")
        s=s.replace(old,new,1)
    return s

local=Path('systemia/compute/local-organism.mjs')
runtime=Path('systemia/compute/runtime-node.mjs')
runner=Path('systemia/organism/kaidance-company-heartbeat-runner.mjs')
config=json.loads(Path('systemia/core/resident-services.json').read_text())
cycles=[s for s in config['services'] if s.get('service_key')=='kaidance-company-heartbeat']
if len(cycles)!=1 or cycles[0].get('cadence_seconds')!=300 or cycles[0].get('env_args',{}).get('--out')!='SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR':
    raise SystemExit('HOLD: existing company cycle contract missing')
for p in (local,runtime,runner):
    if 'internal_ops_continuity' in p.read_text() or 'runInternalOpsContinuity' in p.read_text() or 'internalOpsCoreBindings' in p.read_text():
        raise SystemExit(f'HOLD: existing Internal Ops hook needs reconciliation: {p}')
r=runtime.read_text()
for marker in ("companyHeartbeatEnabled","companyHeartbeatOut","SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR","body.input?.company_heartbeat","EVERCRAFT_KAIDANCE_COMPANY_ADMISSION"):
    if marker not in r: raise SystemExit(f'HOLD: shared admission missing {marker}')
# Add opt-in to existing request, gated on the already-admitted shared heartbeat.
l=edit(local,[
 ("  companyHeartbeat = false,", "  companyHeartbeat = false,\n  internalOpsContinuity = null,"),
 ("...(companyHeartbeat === true ? {company_heartbeat:true} : {}),","...(companyHeartbeat === true ? {company_heartbeat:true} : {}),\n        ...(companyHeartbeat === true && internalOpsContinuity ? {internal_ops_continuity:internalOpsContinuity} : {}),"),
 ("companyHeartbeat: process.env.EVERCRAFT_KAIDANCE_COMPANY_ADMISSION === 'true',","companyHeartbeat: process.env.EVERCRAFT_KAIDANCE_COMPANY_ADMISSION === 'true',\n    internalOpsContinuity: process.env.SYSTEMIA_KAIDANCE_INTERNAL_OPS_ENABLED === 'true'\n      ? {enabled:true,local_ai:process.env.SYSTEMIA_KAIDANCE_INTERNAL_OPS_LOCAL_AI === 'true'} : null,")
])
r=edit(runtime,[
 ("import { SystemiaCoreResidentSupervisor } from '../core/resident-supervisor.mjs';","import { SystemiaCoreResidentSupervisor } from '../core/resident-supervisor.mjs';\nimport { internalOpsCoreBindings } from '../internal-ops/decision-lab/core-bindings.mjs';"),
 ("          const serviceEnv = {","""          let internalOpsEnv={};
          if(body.input?.internal_ops_continuity !== undefined){
            if(!companyHeartbeatEnabled || process.env.SYSTEMIA_KAIDANCE_INTERNAL_OPS_ENABLED !== 'true')
              return send(res,422,{error:'internal_ops_shared_heartbeat_admission_required'});
            try{
              internalOpsEnv=internalOpsCoreBindings({admission:body.input.internal_ops_continuity,workspaceRoot});
              if(internalOpsEnv.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR!==companyHeartbeatOut)
                throw Error('shared_heartbeat_path_mismatch');
              if(internalOpsEnv.SYSTEMIA_KAIDANCE_INTERNAL_OPS_LOCAL_AI==='true' &&
                process.env.SYSTEMIA_KAIDANCE_INTERNAL_OPS_LOCAL_AI!=='true')
                throw Error('local_ai_not_admitted');
            }catch{return send(res,422,{error:'internal_ops_core_binding_held'});}
          }
          const serviceEnv = {
            SYSTEMIA_KAIDANCE_INTERNAL_OPS_ENABLED:internalOpsEnv.SYSTEMIA_KAIDANCE_INTERNAL_OPS_ENABLED||'',
            SYSTEMIA_KAIDANCE_INTERNAL_OPS_LOCAL_AI:internalOpsEnv.SYSTEMIA_KAIDANCE_INTERNAL_OPS_LOCAL_AI||'',"""),
])
h=edit(runner,[
 ("import {reviewGemsResearchSource} from './kaidance-gems-research-continuity.mjs';","import {reviewGemsResearchSource} from './kaidance-gems-research-continuity.mjs';\nimport {runInternalOpsContinuity} from '../internal-ops/decision-lab/continuity.mjs';"),
 ("export function runCompanyHeartbeat({","export function runCompanyHeartbeat({\n internalOpsEnabled=false,internalOpsAI=false,"),
 ("const gemsResearch=reviewGemsResearchSource({root:repo,now});","const gemsResearch=reviewGemsResearchSource({root:repo,now});\n const internalOps=runInternalOpsContinuity({enabled:internalOpsEnabled,allowAI:internalOpsAI,root:repo,outDir:out,now,spawn});"),
 ("const report={...planned.report,proof,","const report={...planned.report,proof,internal_ops:internalOps,"),
 ("...gemsResearch.review_candidates,","""...gemsResearch.review_candidates,
   ...(internalOps.state==='held'||internalOps.simulator_status==='held'||internalOps.ai_status==='held'?[{work_key:'internal-ops:continuity-proof',lane_key:null,priority:2,action:'review_internal_ops_source_memory_or_local_inference_hold',authority:'systemia_operator_review_required',execution_authorized:false}]:[]),"""),
 ("const result=runCompanyHeartbeat({","const result=runCompanyHeartbeat({\n    internalOpsEnabled:process.env.GITHUB_ACTIONS!=='true'&&process.env.SYSTEMIA_KAIDANCE_INTERNAL_OPS_ENABLED==='true',\n    internalOpsAI:process.env.SYSTEMIA_KAIDANCE_INTERNAL_OPS_LOCAL_AI==='true',")
])
# No writes until every anchor has been verified.
for p,s in ((local,l),(runtime,r),(runner,h)): p.write_text(s)
print('EXISTING_COMPANY_ADMISSION_REUSED=TRUE')
PY
for F in systemia/compute/local-organism.mjs systemia/compute/runtime-node.mjs systemia/organism/kaidance-company-heartbeat-runner.mjs "$LAB"/{source-proof,local-review,continuity,core-bindings}.mjs; do
  node --check "$F"
done
node "$LAB/source-proof.mjs"
node --test "$LAB/continuity.test.mjs"
node --test tests/kaidance-company-heartbeat.test.mjs
echo "=== INTEGRATED COMPANY TICK PROOF (ISOLATED STATE, AI OFF) ==="
node --input-type=module -e "$(cat <<'JS'
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {runCompanyHeartbeat} from './systemia/organism/kaidance-company-heartbeat-runner.mjs';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'internal-ops-unified-proof-'));
try{
 const outDir=path.join(dir,'kaidance-company-heartbeat');
 const at=new Date('2026-11-29T20:00:00Z');
 const opts={root:process.cwd(),outDir,now:at,internalOpsEnabled:true,internalOpsAI:false};
 const one=runCompanyHeartbeat(opts);
 assert.equal(one.report.internal_ops.state,'reconciled');
 assert.equal(one.report.internal_ops.simulator_status,'passed');
 assert.equal(one.report.internal_ops.ai_status,'not_admitted');
 assert.equal(one.report.internal_ops.memory_records,1);
 assert.equal(runCompanyHeartbeat(opts).duplicate,true);
 const two=runCompanyHeartbeat({...opts,now:new Date(+at+300000)});
 assert.equal(two.report.internal_ops.memory_records,2);
 assert.equal(two.report.internal_ops.simulator_proof_this_tick,false);
 const memory=JSON.parse(fs.readFileSync(path.join(outDir,'internal-ops','memory.json'),'utf8'));
 assert.equal(memory.history.length,2);
 console.log('UNIFIED_COMPANY_TICK_INTEGRATION=PASS');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
JS
)"
git add -- "$LAB"/{index.html,source-proof.mjs,local-review.mjs,continuity.mjs,core-bindings.mjs,continuity.test.mjs} \
  systemia/compute/local-organism.mjs systemia/compute/runtime-node.mjs systemia/organism/kaidance-company-heartbeat-runner.mjs
git diff --cached --check
git diff --cached --stat
git diff --cached --binary > "$RUN/internal-ops-unified.patch"
git -c user.name="Evercraft Integration" -c user.email="integration@evercraft.local" commit -m "Integrate Internal Ops continuity into existing One Body company heartbeat"
echo "INTEGRATION_COMMIT=$(git rev-parse HEAD)"
echo "INTEGRATION_TREE=$(git rev-parse HEAD^{tree})"
echo "INTEGRATION_PATCH=$RUN/internal-ops-unified.patch"
echo "STAGED_CANDIDATE=$RUN/repo"
echo "=== EXISTING LOCAL MODEL CAPACITY (READ ONLY) ==="
MODEL="$HOME/.local/state/evercraft/eo001-sovereign-staging/verified-3zjvwku2/stage-root/opt/evercraft-ai/models/node001/Qwen3-4B-Q4_K_M.gguf"
LLAMA="$HOME/.local/state/evercraft/eo001-sovereign-staging/verified-3zjvwku2/stage-root/opt/evercraft-ai/runtime/llama.cpp-b10751-x86_64/payload/llama-b10751/llama-server"
[[ ! -L "$MODEL" && -r "$MODEL" && -x "$LLAMA" ]] && echo "LOCAL_MODEL_AND_RUNTIME_PRESENT=TRUE" || echo "LOCAL_MODEL_AND_RUNTIME_PRESENT=FALSE"
for PORT in 8080 18080; do
  if curl --noproxy '*' -fsS --max-time 3 "http://127.0.0.1:$PORT/v1/models" 2>/dev/null | python3 -c 'import json,sys; d=json.load(sys.stdin); assert any(isinstance(m.get("id"),str) and m["id"] for m in d.get("data",[]))' 2>/dev/null; then
    echo "LOOPBACK_MODEL_LIST_PORT_$PORT=AVAILABLE"
  else
    echo "LOOPBACK_MODEL_LIST_PORT_$PORT=HELD"
  fi
done
echo "ORIGINAL_UNIFIED_CHECKOUT_UNCHANGED_BY_SCRIPT=TRUE"
echo "PRODUCTION_MODIFIED=FALSE"
echo "SERVICES_RESTARTED=FALSE"
echo "NEW_SCHEDULERS=0"
echo "HEARTBEAT_ACTIVATED=FALSE"
