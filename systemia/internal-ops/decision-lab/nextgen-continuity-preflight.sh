#!/usr/bin/env bash
# Owner-local staging/preflight only. Never restarts, changes service env or schedules.
set -Eeuo pipefail
umask 077
cd "$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
ROOT="$PWD"
LAB="$ROOT/systemia/internal-ops/decision-lab"
echo "=== PINNED SOURCE AND TESTS ==="
git rev-parse HEAD
node --version
node --check systemia/organism/kaidance-company-heartbeat-runner.mjs
node --check "$LAB/local-review.mjs"
node "$LAB/source-proof.mjs"
node --test "$LAB/continuity.test.mjs"
echo "=== INSTALLED R8 HTTP INTEGRITY ==="
EXPECTED="$(sha256sum "$LAB/index.html" | cut -d' ' -f1)"
ACTUAL="$(curl --noproxy '*' -fsS --max-time 4 http://127.0.0.1:18757/healthz || true)"
if [[ "$EXPECTED" == "$ACTUAL" ]]; then echo "DECISION_LAB_HTTP=PASS"; else echo "DECISION_LAB_HTTP=HOLD"; fi
echo "=== EXISTING RESIDENT SUPERVISORS ==="
for UNIT in evercraft-local-organism.service evercraft-systemia-core.service; do
  echo "$UNIT"
  systemctl --user show "$UNIT" -p ActiveState -p MainPID -p WorkingDirectory
done
echo "=== PRIVATE HEARTBEAT BINDING (NO SECRETS) ==="
python3 - <<'PY'
import os, pathlib, stat, json, time
uid=os.getuid()
matches=[]
for proc in pathlib.Path('/proc').iterdir():
    if not proc.name.isdigit(): continue
    try:
        if proc.stat().st_uid!=uid: continue
        args=(proc/'cmdline').read_bytes().split(b'\0')
        if not any(a.rsplit(b'/',1)[-1] in (b'resident-supervisor.mjs',b'resident-supervisor-runner.mjs',b'kaidance-company-heartbeat-runner.mjs',b'runtime-node.mjs',b'local-organism.mjs') for a in args): continue
        env=dict(x.split(b'=',1) for x in (proc/'environ').read_bytes().split(b'\0') if b'=' in x)
        raw=env.get(b'SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR',b'').decode()
        if not raw and b'--out' in args:
            raw=args[args.index(b'--out')+1].decode()
        item={'pid':int(proc.name),'cwd':str((proc/'cwd').resolve()),'binding_present':bool(raw),'enabled':env.get(b'SYSTEMIA_KAIDANCE_INTERNAL_OPS_ENABLED')==b'true','local_ai_enabled':env.get(b'SYSTEMIA_KAIDANCE_INTERNAL_OPS_LOCAL_AI')==b'true'}
        if raw:
            p=pathlib.Path(raw)
            item['heartbeat_path']=str(p)
            item['owner_private']=False
            if p.is_absolute() and p.name=='kaidance-company-heartbeat':
                if p.exists():
                    st=p.lstat()
                    item['owner_private']=stat.S_ISDIR(st.st_mode) and st.st_uid==uid and st.st_mode&0o077==0
            if item['owner_private']:
                for name in ('state.json','latest.json'):
                    f=p/name
                    if f.is_file() and not f.is_symlink():
                        st=f.stat()
                        if st.st_uid==uid and not st.st_mode&0o077 and st.st_size<=2_000_000:
                            data=json.loads(f.read_text())
                            if name=='state.json': item['heartbeat_tick']=data.get('tick')
                            else: item['heartbeat_observed_at']=data.get('observed_at')
        matches.append(item)
    except (OSError,ValueError,IndexError): continue
print(json.dumps({'observed_processes':matches,'runtime_binding_verified':False},indent=2))
PY
echo "=== OWNED AI CAPACITY ==="
node --input-type=module -e "$(cat <<'JS'
import {makeLocalLlamaTutor} from './systemia/classroom/tutor-runtime.mjs';
try{
 const adapter=makeLocalLlamaTutor({origin:'http://127.0.0.1:8080',fetchImpl:(url,opts)=>fetch(url,{...opts,redirect:'error'})});
 const proof=await adapter.validate();
 console.log(JSON.stringify({local_model:'available',provider:proof.provider,model:proof.model}));
}catch{console.log(JSON.stringify({local_model:'held',reason:'existing_loopback_model_not_validated'}));}
JS
)"
echo "PRODUCTION_MODIFIED=FALSE"
echo "SERVICES_RESTARTED=FALSE"
echo "SCHEDULERS_CREATED=FALSE"
echo "HEARTBEAT_ACTIVATED=FALSE"
