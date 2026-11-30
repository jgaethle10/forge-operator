#!/usr/bin/env bash
# One bounded owner-local inference proof. No installation, service restart or scheduler.
set -Eeuo pipefail
umask 077
[[ "$(id -u)" != 0 && "$(hostname | tr '[:upper:]' '[:lower:]')" == nextgen* ]]
ENG="$HOME/.local/share/evercraft/storage/engineering"
CAND="$ENG/internal-ops-unified.grLdT5iU/repo"
BASE="$ENG/one-body-recovery.HT097dfl/repo"
PIN="b450464c39dcd3127751665c7af65e5361cb5143"
TREE="bb16089593fcb1f7486db55c24913b111e0e8d7f"
[[ "$(git -C "$CAND" rev-parse HEAD)" == "$PIN" ]]
[[ "$(git -C "$CAND" rev-parse HEAD^{tree})" == "$TREE" ]]
[[ -z "$(git -C "$CAND" status --porcelain)" ]]
echo "=== UNIFIED HANDOFF ==="
echo "CANDIDATE=$PIN"
echo "CURRENT_UNIFIED_HEAD=$(git -C "$BASE" rev-parse HEAD)"
echo "CURRENT_UNIFIED_DIRTY_ENTRIES=$(git -C "$BASE" status --porcelain | wc -l)"
PATCH="$ENG/internal-ops-unified.grLdT5iU/internal-ops-unified.patch"
if git -C "$BASE" apply --check "$PATCH" >/dev/null 2>&1; then
  echo "PARALLEL_WORK_PATCH_COMPATIBILITY=PASS"
else
  echo "PARALLEL_WORK_PATCH_COMPATIBILITY=RECONCILIATION_REQUIRED"
fi
echo "=== VERIFIED LOCAL MODEL ASSETS ==="
AIROOT="$HOME/.local/state/evercraft/eo001-sovereign-staging/verified-3zjvwku2/stage-root/opt/evercraft-ai"
MODEL="$AIROOT/models/node001/Qwen3-4B-Q4_K_M.gguf"
RUNTIME="$AIROOT/runtime/llama.cpp-b10751-x86_64/payload/llama-b10751"
SERVER="$RUNTIME/llama-server"
[[ -f "$MODEL" && ! -L "$MODEL" && -x "$SERVER" && ! -L "$SERVER" ]]
test "$(stat -c %s "$MODEL")" = 2497280256
printf '%s  %s\n' "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5" "$MODEL" | sha256sum --check --status
echo "MODEL_SHA256=PASS"
AVAIL="$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)"
[[ "$AVAIL" =~ ^[0-9]+$ && "$AVAIL" -ge 4194304 ]] || { echo "HOLD: less than 4 GiB available; avoid starving resident workloads"; exit 1; }
echo "AVAILABLE_MEMORY_KIB=$AVAIL"
cd "$CAND"
OUT="$(mktemp -d "$ENG/internal-ops-ai-proof.XXXXXXXX")"
echo "PROOF_DIR=$OUT"
python3 - "$SERVER" "$MODEL" "$RUNTIME" "$CAND" "$OUT" <<'PY'
import os, sys, subprocess, socket, time, json, urllib.request, hashlib, signal, pathlib
server, model, runtime, repo, out = sys.argv[1:]
out=pathlib.Path(out)
port=8080
# The committed adapter uses exactly this endpoint. Never terminate an existing listener.
with socket.socket() as sock:
    try: sock.bind(('127.0.0.1', port))
    except OSError: raise SystemExit('HOLD: port 8080 already in use; reconcile existing provider first')
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
env=dict(os.environ, LD_LIBRARY_PATH=runtime)
args=[server,'--model',model,'--alias','leiland-qwen3-4b','--host','127.0.0.1','--port',str(port),'--ctx-size','2048','--threads','2','--parallel','1','--n-gpu-layers','0','--no-webui']
proc=None
def interrupted(signum,frame):
    raise KeyboardInterrupt('proof_interrupted')
signal.signal(signal.SIGTERM,interrupted)
try:
    with open(out/'server.log','xb') as log:
        proc=subprocess.Popen(args,cwd=runtime,env=env,stdout=log,stderr=subprocess.STDOUT,start_new_session=True)
        deadline=time.monotonic()+90
        while time.monotonic()<deadline:
            if proc.poll() is not None: raise RuntimeError('owned_model_process_exited')
            try:
                with opener.open(f'http://127.0.0.1:{port}/v1/models',timeout=2) as r:
                    models=json.load(r)
                if any(m.get('id')=='leiland-qwen3-4b' for m in models.get('data',[])): break
            except (OSError,ValueError): pass
            time.sleep(1)
        else: raise RuntimeError('owned_model_readiness_timeout')
        if proc.poll() is not None: raise RuntimeError('owned_model_exited_before_review')
        print('OWNED_MODEL_LIST=PASS',flush=True)
        # Run the exact existing company runner, not a second scheduler or an independent model demo.
        js="""
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {runCompanyHeartbeat} from './systemia/organism/kaidance-company-heartbeat-runner.mjs';
const outDir=process.env.INTERNAL_OPS_PROOF_OUT;
const at=new Date();
const opts={root:process.cwd(),outDir,now:at,internalOpsEnabled:true,internalOpsAI:true};
const first=runCompanyHeartbeat(opts);
const a=first.report.internal_ops;
assert.equal(a.state,'reconciled');assert.equal(a.simulator_status,'passed');assert.equal(a.ai_status,'completed');
assert.equal(a.ai_review_this_tick,true);assert.equal(a.memory_records,1);
assert.equal(runCompanyHeartbeat(opts).duplicate,true);
const second=runCompanyHeartbeat({...opts,now:new Date(+at+300000)});
assert.equal(second.report.internal_ops.memory_records,2);
assert.equal(second.report.internal_ops.ai_review_this_tick,false);
const m=JSON.parse(fs.readFileSync(path.join(outDir,'internal-ops','memory.json'),'utf8'));
assert.equal(m.ai.model,'leiland-qwen3-4b');
assert.match(m.ai.receipt,/^sha256:[a-f0-9]{64}$/);
assert.equal(m.history.length,2);assert.equal(m.history[1].ai_attempted,false);
console.log(JSON.stringify({provider:'llama.cpp',model:m.ai.model,receipt:m.ai.receipt,
 advice_sha256:createHash('sha256').update(m.ai.advice).digest('hex'),synthetic_only:true,memory_records:2}));
"""
        proof_env={**os.environ,'NO_PROXY':'127.0.0.1,localhost','INTERNAL_OPS_PROOF_OUT':str(out/'kaidance-company-heartbeat')}
        result=subprocess.run(['node','--input-type=module','-e',js],cwd=repo,env=proof_env,capture_output=True,text=True,timeout=75)
        if result.returncode:
            (out/'proof-error.log').write_text(result.stderr[-8000:])
            raise RuntimeError('integrated_owned_model_review_held')
        data=json.loads(result.stdout.strip().splitlines()[-1])
        assert proc.poll() is None
        with open(out/'review.json','x') as f: json.dump(data,f,indent=2)
        print('OWNED_MODEL_INFERENCE=PASS')
        print('INTEGRATED_AI_AND_MEMORY_TICK_PROOF=PASS')
        print(json.dumps(data))
        # Proof of actual adapter execution, not automatic judgment of model advice.
finally:
    if proc is not None and proc.poll() is None:
        os.killpg(proc.pid,signal.SIGTERM)
        try: proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid,signal.SIGKILL)
            proc.wait(timeout=5)
    print('TEMPORARY_MODEL_PROCESS_STOPPED='+str(proc is None or proc.poll() is not None).upper(),flush=True)
PY
echo "PRODUCTION_MODIFIED=FALSE"
echo "PERSISTENT_SERVICE_CREATED=FALSE"
echo "SCHEDULERS_CREATED=FALSE"
echo "HEARTBEAT_ACTIVATED=FALSE"
