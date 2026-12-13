#!/usr/bin/env python3
"""One owner-approved synthetic round in an isolated commissioning ledger.
No shared-service writes, production grant, permanent scheduler, or fallback."""
import hashlib
import json
import os
import pathlib
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import uuid

P = pathlib.Path
PIN = "b843c71af7aa73941e87dd861f1a75a0b1d6bf10"
MODEL = "qwen2.5:1.5b"
MODEL_DIGEST = "65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b"
MEMORY = 3 * 1024**3
TASKS = 64
home = P.home()
root = home / ".local/share/evercraft/storage/research/superteam"
unit = "evercraft-university-round-" + uuid.uuid4().hex + ".service"
organism = "evercraft-local-organism.service"

def run(*args, timeout=15):
    return subprocess.check_output(args, text=True, timeout=timeout).strip()

def ctl(*args):
    return run("/usr/bin/systemctl", "--user", *args)

def show(name):
    out = ctl("show", name, "-p", "ActiveState", "-p", "MainPID",
              "-p", "ControlGroup", "-p", "InvocationID", "-p", "NRestarts")
    return dict(line.split("=", 1) for line in out.splitlines())

def hashfile(p):
    with p.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def regular(p):
    assert p.resolve() == p and stat.S_ISREG(p.lstat().st_mode), "unsafe model path"

assert os.uname().nodename == "NextGen"
source = P(sys.argv[1]).resolve()
assert run("git", "-C", str(source), "rev-parse", "HEAD") == PIN
assert not run("git", "-C", str(source), "status", "--porcelain")
before = show(organism)
assert before["ActiveState"] == "active"
assert P(os.readlink("/proc/" + before["MainPID"] + "/cwd")).name == "24880115b818a61896fe7bcadcffc063ead30129"
assert root.resolve() == root and root.stat().st_uid == os.getuid()
original=root/"institutional-first-round.yEZMBa"
comparison=root/"institutional-deadline-comparison-001"
baseline=root/"institutional-training-calibration-001"
round_dir=root/"institutional-cpu-calibration-002"
host_client=P(sys.argv[2]).resolve()
assert host_client.is_file()
node_for_prepare=shutil.which("node")
assert node_for_prepare
original_files=["commissioning.json","handoff.private.json","execution/outcome.json","execution/cleanup.json","execution/gate/execution-lease-events.jsonl"]
original_hashes={name:hashfile(original/name) for name in original_files}
comparison_files=original_files+[str(p.relative_to(comparison)) for p in sorted((comparison/"execution/receipts").glob("*.json"))]
comparison_hashes={name:hashfile(comparison/name) for name in comparison_files}
baseline_files=original_files+["execution/provider-timing.json","execution/resource-samples.json"]+[str(p.relative_to(baseline)) for p in sorted((baseline/"execution/receipts").glob("*.json"))]
baseline_hashes={name:hashfile(baseline/name) for name in baseline_files}
baseline_out=json.loads((baseline/"execution/outcome.json").read_bytes())
assert baseline_out["gate_state"]=="completed" and baseline_out["gateway_post_attempts"]==1
assert baseline_out["outcome_evidence_ref"]=="sha256:b92f78a9f8555574d8a6bf188cc5bbaf547ccd5b0e113d58dca01ccd11d236e3"
stem=hashlib.sha256(baseline_out["lease_id"].encode()).hexdigest()
attempt_path=baseline/"execution/receipts"/(stem+".json")
assert "sha256:"+hashfile(attempt_path)==baseline_out["outcome_evidence_ref"]
transport_path=baseline/"execution/receipts"/(stem+".transport.json")
assert "sha256:"+hashfile(transport_path)==baseline_out["transport_receipt"]
attempt=json.loads(attempt_path.read_bytes())
transport=json.loads(transport_path.read_bytes())
assert attempt["evidence"]["transportReceipt"]==baseline_out["transport_receipt"]
assert "sha256:"+hashlib.sha256(transport["body"].encode()).hexdigest()==transport["body_sha256"]
assert transport["http_status"]==200
assert attempt["review"]["status"]=="held"
print("BASELINE_REVIEW="+json.dumps({"status":attempt["review"]["status"],"reason":attempt["review"].get("reason"),"benchmark":attempt["review"].get("benchmark") is not None,"evidence_verified":True}),flush=True)

subprocess.run([node_for_prepare,str(host_client),str(source),str(round_dir),"--prepare"],check=True,timeout=20)

assert round_dir.resolve()==round_dir and round_dir.stat().st_uid==os.getuid()
assert not round_dir.stat().st_mode&0o077
for name in ("handoff.private.json","commissioning.json"):
    p=round_dir/name
    assert p.is_file() and not p.is_symlink() and p.stat().st_uid==os.getuid()
    assert not p.stat().st_mode&0o077 and p.stat().st_size<100000
commission=json.loads((round_dir/"commissioning.json").read_bytes())
assert commission["round_id"]=="commissioning-cpu-calibration-002"
assert commission["prior_round_id"]=="commissioning-training-calibration-001"
assert re.fullmatch(r"sha256:[a-f0-9]{64}",commission["request_fingerprint"])
assert commission["prior_outcome_sha256"]=="sha256:"+baseline_hashes["execution/outcome.json"]
assert commission["calibration_only"] is True
assert not (round_dir/"execution").exists(), "round already claimed; reconcile, never retry"
available = int(next(x.split()[1] for x in P("/proc/meminfo").read_text().splitlines()
                     if x.startswith("MemAvailable:"))) * 1024
assert available >= MEMORY + 1024**3, "insufficient host headroom"
assert len(os.sched_getaffinity(0)) >= 4, "insufficient CPU headroom for two-CPU experiment"
# Check shared ancestor headroom independently, as in EO-001.
cgroot = P("/sys/fs/cgroup")
ancestor = (cgroot / before["ControlGroup"].lstrip("/")).parent
while ancestor.is_relative_to(cgroot):
    cap, used = ancestor / "memory.max", ancestor / "memory.current"
    if cap.is_file() and used.is_file() and cap.read_text().strip() != "max":
        assert int(cap.read_text()) - int(used.read_text()) >= MEMORY + 512*1024**2
    if ancestor == cgroot:
        break
    ancestor = ancestor.parent

# Verify the live provider identity before selecting on-disk assets. This GET
# never loads a model or submits a prompt. A changed digest is a hold, not a repin.
import urllib.request
import pwd
import io
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
with opener.open("http://127.0.0.1:11434/api/tags", timeout=5) as response:
    raw = response.read(1024*1024+1)
assert len(raw)<=1024*1024
matches = [x for x in json.loads(raw)["models"] if x.get("name")==MODEL]
assert len(matches)==1, "expected local model absent or ambiguous"
assert matches[0].get("digest")==MODEL_DIGEST, "resident model digest changed; do not repin silently"
print("LIVE_MODEL_DIGEST_MATCHED", flush=True)

ollama = P(shutil.which("ollama") or "/nonexistent").resolve()
node = P(shutil.which("node") or "/nonexistent").resolve()
assert ollama.is_file() and node.is_file()
relative = P("manifests/registry.ollama.ai/library/qwen2.5/1.5b")
stores = [home / ".ollama/models", P("/usr/share/ollama/.ollama/models"),
          P("/var/lib/ollama/.ollama/models")]
service_user = run("systemctl", "show", "ollama.service", "-p", "User", "--value")
if service_user == "ollama":
    stores.insert(0, P(pwd.getpwnam("ollama").pw_dir) / ".ollama/models")
try:
    import shlex
    env = run("systemctl", "show", "ollama.service", "-p", "Environment", "--value")
    for item in shlex.split(env):
        if item.startswith("OLLAMA_MODELS="):
            p = P(item.split("=", 1)[1])
            if p.is_absolute() and ".." not in p.parts:
                stores.insert(0, p)
except (OSError, subprocess.SubprocessError, ValueError):
    pass
# Ask the installed server for its actual model blob reference, rather than
# inferring the store from the systemd account home. This is metadata only.
# Do not display the returned Modelfile or use its contents as instructions.
try:
    request=urllib.request.Request("http://127.0.0.1:11434/api/show",
        data=json.dumps({"model":MODEL}).encode(),
        headers={"Content-Type":"application/json"},method="POST")
    with opener.open(request,timeout=5) as response:
        raw=response.read(4*1024*1024+1)
    assert len(raw)<=4*1024*1024
    modelfile=json.loads(raw).get("modelfile","")
    refs=[P(m) for m in re.findall(r"(?m)^FROM (/[^ \r\n]+/blobs/sha256-[a-f0-9]{64})\r?$",modelfile)]
    if len(refs)==1 and ".." not in refs[0].parts:
        actual_store=refs[0].parent.parent
        # Only use a real model-store-shaped path, not an arbitrary file.
        assert actual_store.name=="models" or actual_store in stores
        stores.insert(0,actual_store)
        print("MODEL_STORE_FROM_PROVIDER_METADATA="+str(actual_store),flush=True)
except (OSError,ValueError,AssertionError):
    print("PROVIDER_MODEL_STORE_METADATA_UNAVAILABLE",flush=True)
try:
    with opener.open("http://127.0.0.1:11434/api/version",timeout=3) as response:
        version=json.loads(response.read(4096)).get("version","")
    if re.fullmatch(r"[0-9A-Za-z.+-]{1,80}",version):
        print("OLLAMA_VERSION="+version,flush=True)
except (OSError,ValueError):
    pass
stores = list(dict.fromkeys(P(os.path.abspath(p)) for p in stores))

# Ollama's newer v2 name index points to content-addressed manifest blobs.
# Read the exact pinned manifest blob directly, avoiding name-index symlinks.
# Legacy stores may use either public registry hostname.
manifest_candidates=[
    P("blobs")/("sha256-"+MODEL_DIGEST),
    relative,
    P("manifests/ollama.com/library/qwen2.5/1.5b"),
]


# Default to direct owner-readable assets. Optional one-time read-only
# delegation to the existing non-root Ollama service account is explicitly
# approved at the owner's terminal. Never run this launcher as root.
assert os.geteuid()!=0
approved = False
def approve_service_read():
    global approved
    if approved:
        return
    assert service_user=="ollama" and pwd.getpwnam("ollama").pw_uid!=0, "no supported non-root model service account"
    assert shutil.which("sudo"), "sudo unavailable; owner-readable model copy required"
    with open("/dev/tty","w") as tty:
        tty.write("Read the pinned model assets as the existing Ollama service account? No permission or service changes. Type COPY MODEL to approve: ")
        tty.flush()
    with open("/dev/tty","r") as tty:
        assert tty.readline().strip()=="COPY MODEL", "owner declined model asset read"
    approved=True

def transfer(asset, output, limit, delegated=False):
    """Bounded byte copy. Privileged process, if needed, is only cat as ollama."""
    proc=None
    digest=hashlib.sha256()
    count=0
    try:
        if delegated:
            assert approved and service_user=="ollama"
            proc=subprocess.Popen(["sudo","-u","ollama","--","/usr/bin/cat","--",str(asset)],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
            stream=proc.stdout
        else:
            regular(asset)
            stream=asset.open("rb")
        with stream:
            while True:
                chunk=stream.read(min(1024*1024,limit-count+1))
                if not chunk:
                    break
                count+=len(chunk)
                assert count<=limit, "model asset exceeds bound"
                digest.update(chunk)
                output.write(chunk)
        if proc is not None:
            assert proc.wait(timeout=15)==0, "service-account read failed"
        return count,digest.hexdigest()
    finally:
        if proc is not None and proc.poll() is None:
            proc.kill()
            proc.wait(timeout=5)

def manifest_for(candidate,relative_path,delegated=False):
    out=io.BytesIO()
    n,d=transfer(candidate/relative_path,out,65536,delegated)
    if n==0 or d!=MODEL_DIGEST:
        print(json.dumps({"manifest_candidate":str(candidate/relative_path),
                          "status":"digest_mismatch","bytes":n,"sha256":d}),flush=True)
        raise AssertionError("manifest digest mismatch")
    return out.getvalue()

store=None
manifest_bytes=None
manifest_layout=None
delegated=False
def locate(use_service=False):
    for candidate in stores:
        if use_service and candidate.is_relative_to(home):
            continue
        for relative_path in manifest_candidates:
            try:
                body=manifest_for(candidate,relative_path,use_service)
                return candidate,body,relative_path
            except (OSError,AssertionError,subprocess.SubprocessError) as exc:
                print(json.dumps({"manifest_candidate":str(candidate/relative_path),
                                  "read_mode":"service_account" if use_service else "owner",
                                  "status":"not_verified","reason":type(exc).__name__}),flush=True)
    return None,None,None

store,manifest_bytes,manifest_layout=locate()
if store is None:
    print("OWNER_READABLE_PINNED_MANIFEST_NOT_FOUND",flush=True)
    approve_service_read()
    store,manifest_bytes,manifest_layout=locate(True)
    delegated=store is not None
assert store is not None, "no exact pinned manifest found; no permissions changed"
print("MODEL_MANIFEST_LAYOUT="+str(manifest_layout),flush=True)
obj = json.loads(manifest_bytes)
assert isinstance(obj.get("config"),dict) and isinstance(obj.get("layers"),list) and not obj.get("manifests"), "unsupported manifest list; child identity needs independent verification"
layers = [obj["config"], *obj["layers"]]
assert 1 <= len(layers) <= 32
assets={}
for layer in layers:
    digest=layer["digest"]
    size=layer["size"]
    assert re.fullmatch(r"sha256:[a-f0-9]{64}",digest)
    assert type(size) is int and 0<=size<=2*1024**3
    name=digest.replace(":","-")
    if name in assets:
        assert assets[name]==(store/"blobs"/name,digest[7:],size)
    assets[name]=(store/"blobs"/name,digest[7:],size)
total=sum(size for _,_,size in assets.values())
assert 0<total<=2*1024**3
assert shutil.disk_usage(root).free>=total+512*1024**2
work=P(tempfile.mkdtemp(prefix="university-isolation.",dir=root))
models=work/"models"
ipc=work/"ipc"
ipc.mkdir(mode=0o700)
(models/"blobs").mkdir(parents=True,mode=0o700)
(models/relative.parent).mkdir(parents=True,mode=0o700)
try:
    (models/relative).write_bytes(manifest_bytes)
    assert hashfile(models/relative)==MODEL_DIGEST
    if manifest_layout.parts[0]=="blobs":
        # Preserve the verified v2 blob and its canonical named index, not
        # a symlink to the shared production store.
        pinned_blob=models/"blobs"/("sha256-"+MODEL_DIGEST)
        pinned_blob.write_bytes(manifest_bytes)
        pinned_blob.chmod(0o400)
        v2=models/"manifests-v2/ollama.com/library/qwen2.5/1.5b"
        v2.parent.mkdir(parents=True,mode=0o700)
        v2.symlink_to(os.path.relpath(pinned_blob,v2.parent))
        assert v2.resolve()==pinned_blob
        assert hashfile(v2)==MODEL_DIGEST
    for name,(asset,expected,size) in assets.items():
        target=models/"blobs"/name
        try:
            with target.open("xb") as output:
                n,d=transfer(asset,output,size,delegated)
        except PermissionError:
            # Manifest may be public while a blob is restricted.
            target.unlink(missing_ok=True)
            assert not delegated
            approve_service_read()
            with target.open("xb") as output:
                n,d=transfer(asset,output,size,True)
        assert n==size and d==expected
        assert hashfile(target)==expected
        target.chmod(0o400)
    (models/relative).chmod(0o400)
except BaseException:
    shutil.rmtree(models)
    raise
print("MODEL_ASSET_CUSTODY=verified_private_copy",flush=True)
print("SERVICE_ACCOUNT_READ_USED="+str(approved).lower(),flush=True)

# This process starts ONLY a private metadata endpoint; no generation request.
worker = work / "probe.mjs"
worker.write_text(r"""
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const [source, binary, ipc, hostNet, models] = process.argv.slice(2);
assert.notEqual(fs.readlinkSync('/proc/self/ns/net'),hostNet);
assert.deepEqual(Object.keys(os.networkInterfaces()),['lo']);
const {startRavenInferenceGateway}=await import(pathToFileURL(source+'/systemia/raven/inference-gateway.mjs').href);
const child=spawn(binary,['serve'],{stdio:['ignore','pipe','pipe'],env:{PATH:'/usr/bin:/bin',HOME:'/tmp',OLLAMA_MODELS:models,OLLAMA_HOST:'127.0.0.1:11434',OLLAMA_NUM_PARALLEL:'1',OLLAMA_MAX_LOADED_MODELS:'1',OLLAMA_NO_CLOUD:'1'}});
// Bounded local-only provider diagnostic capture. Never expose raw logs
// in the terminal or publish them to the repository.
let logBytes=0;
const logFd=fs.openSync(ipc+'/provider.private.log','wx',0o600);
for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{
 const remaining=131072-logBytes;
 if(remaining>0){const piece=chunk.subarray(0,remaining);fs.writeSync(logFd,piece);logBytes+=piece.length}
});
let gateway;
let generationCalls=0;
async function profiledFetch(url,init){
 const u=new URL(url);assert.equal(u.origin,'http://127.0.0.1:11434');
 if(u.pathname!=='/api/generate')return fetch(url,init);
 assert.equal(++generationCalls,1);
 const begin=performance.now();
 const payload=JSON.parse(init.body);
 const timing={schema:'evercraft.university.provider-calibration.v1',request_started:true,model:payload.model,prompt_bytes:Buffer.byteLength(payload.prompt),num_predict:payload.options?.num_predict??null,num_ctx:payload.options?.num_ctx??null,structured_format:typeof payload.format==='object'};
 try{
  const response=await fetch(url,init);
  timing.http_status=response.status;
  const body=await response.clone().json();
  for(const key of ['total_duration','load_duration','prompt_eval_count','prompt_eval_duration','eval_count','eval_duration']){
   if(Number.isFinite(body?.[key])&&body[key]>=0)timing[key]=body[key];
  }
  timing.done=body?.done===true;
  timing.done_reason=['stop','length'].includes(body?.done_reason)?body.done_reason:null;
  return response;
 }catch(e){timing.error_type=['AbortError','TimeoutError','TypeError','SyntaxError','Error'].includes(e?.name)?e.name:'Other';throw e}
 finally{
  timing.elapsed_ms=Math.round(performance.now()-begin);
  fs.writeFileSync(ipc+'/provider-timing.json',JSON.stringify(timing)+'\n',{flag:'wx',mode:0o600});
 }
}
try{
 let tags;
 for(let i=0;i<50;i++){
  assert.equal(child.exitCode,null);
  try{const r=await fetch('http://127.0.0.1:11434/api/tags',{signal:AbortSignal.timeout(500),redirect:'error'});if(r.ok){tags=await r.json();break}}catch{}
  await new Promise(r=>setTimeout(r,200));
 }
 assert.ok(tags);
 assert.equal(tags.models.length,1);
 const item=tags.models[0];
 assert.equal(item.name,'qwen2.5:1.5b');
 assert.equal(item.digest,'65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b');
 const token=randomBytes(32).toString('hex');
 gateway=await startRavenInferenceGateway({host:'127.0.0.1',port:4322,provider:'ollama',model:item.name,controlToken:token,universityTrainingTimeoutMs:210000,fetchImpl:profiledFetch});
 const health=await (await fetch(gateway.url+'/health')).json();
 assert.equal(health.university_training_profile,'university-training-json-v1');
 assert.equal(health.university_training_timeout_ms,210000);
 assert.equal(health.external_side_effects_authorized,false);
 const deny=await fetch(gateway.url+'/v1/validate',{method:'POST'});
 assert.equal(deny.status,401);
 const r=await fetch(gateway.url+'/v1/validate',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({schema:'evercraft.raven.inference-validation.request.v1'})});
 const v=await r.json();
 assert.ok(r.ok&&v.ok&&v.inference_performed===false&&v.prompt_sent===false);
 const rec={schema:'evercraft.university.isolated-provider-probe.v1',model:item.name,model_digest:item.digest,provider_pid:child.pid,worker_pid:process.pid,private_network_observed:true,structured_profile:health.university_training_profile,validation_receipt:v.validation_receipt,unauthorized_request_blocked:true,model_calls:0,execution_authorized:false};
 fs.writeFileSync(ipc+'/ready.json',JSON.stringify(rec)+'\n',{mode:0o600,flag:'wx'});
 // Private Unix bridge, only for the host's native gated worker.
 const net=await import('node:net');
 const socket=ipc+'/g.sock';
 const bridge=net.createServer(client=>{
  const upstream=net.createConnection({host:'127.0.0.1',port:4322});
  const close=()=>{client.destroy();upstream.destroy()};
  client.setTimeout(235000,close);upstream.setTimeout(235000,close);
  client.on('error',close);upstream.on('error',close);
  client.on('close',close);upstream.on('close',close);
  client.pipe(upstream);upstream.pipe(client);
 });
 await new Promise((resolve,reject)=>{bridge.once('error',reject);bridge.listen(socket,resolve)});
 fs.chmodSync(socket,0o600);
 fs.writeFileSync(ipc+'/control.token',token,{flag:'wx',mode:0o600});
 fs.writeFileSync(ipc+'/bridge.ready','ready',{flag:'wx',mode:0o600});
 await new Promise(resolve=>setTimeout(resolve,280000));
 bridge.close();
}finally{
 if(gateway)await gateway.close();
 child.kill('SIGTERM');
}
""")
worker.chmod(0o600)
hostnet = os.readlink("/proc/self/ns/net")
assert " " not in str(work) and " " not in str(source)
# The source and model bytes are read-only; only a fresh private receipt dir
# is writable. No permanent service or scheduler is installed.
args = [
    "/usr/bin/systemd-run", "--user", "--unit="+unit, "--collect",
    "-p", "Type=exec", "-p", "PrivateUsers=yes",
    "-p", "PrivateNetwork=yes", "-p", "PrivateTmp=yes",
    "-p", "PrivateDevices=yes", "-p", "ProtectHome=tmpfs",
    "-p", "ProtectSystem=strict",
    "-p", "BindReadOnlyPaths="+str(source)+" "+str(work),
    "-p", "BindPaths="+str(ipc),
    "-p", "InaccessiblePaths=-/mnt -/media -/run/user",
    "-p", "NoNewPrivileges=yes", "-p", "UMask=0077",
    "-p", "MemoryMax="+str(MEMORY), "-p", "MemorySwapMax=0",
    "-p", "CPUQuota=200%", "-p", "TasksMax="+str(TASKS),
    "-p", "RuntimeMaxSec=310s", "-p", "TimeoutStopSec=5s",
    "-p", "KillMode=control-group",
    "/usr/bin/env", "-i", "PATH=/usr/bin:/bin", "HOME=/tmp",
    str(node), str(worker), str(source), str(ollama), str(ipc), hostnet, str(models)
]
print("PINNED_MODEL_BYTES_VERIFIED",flush=True)
print("ROUND_WORKSPACE="+str(round_dir),flush=True)
print("ISOLATION_WORKSPACE="+str(work),flush=True)
print("Scope: ONE new single-claim CPU calibration, quota 200%, otherwise unchanged; no replay, no production authority.",flush=True)
with open("/dev/tty","w") as tty:
    tty.write("Type COMPARE CPU to authorize exactly one new local inference: ")
    tty.flush()
with open("/dev/tty","r") as tty:
    approved_round=tty.readline().strip()=="COMPARE CPU"
if not approved_round:
    shutil.rmtree(models)
    raise SystemExit("OWNER_CANCELLED")
# A durable exclusive round directory is never removed or reused on failure.
execution=round_dir/"execution"
execution.mkdir(mode=0o700)
dirfd=os.open(round_dir,os.O_RDONLY|os.O_DIRECTORY)
try:
    os.fsync(dirfd)
finally:
    os.close(dirfd)
approval={"schema":"evercraft.university.owner-local-commissioning-approval.v1",
          "round_id":commission["round_id"],"request_fingerprint":commission["request_fingerprint"],
          "lease_id":commission["lease_id"],"uid":os.getuid(),"approved_at":time.time(),
          "model_digest":MODEL_DIGEST,"source":PIN,"scope":"one synthetic local inference",
          "production_authority":False}
def durable(path,obj):
    with path.open("x") as f:
        os.fchmod(f.fileno(),0o600)
        json.dump(obj,f,separators=(",",":"))
        f.write("\n")
        f.flush()
        os.fsync(f.fileno())
    d=os.open(path.parent,os.O_RDONLY|os.O_DIRECTORY)
    try:
        os.fsync(d)
    finally:
        os.close(d)
durable(execution/"approval.json",approval)

observed = None
started = False
try:
    started = True
    service_started_at=time.time()
    subprocess.run(args, check=True, timeout=20)
    ready = ipc / "ready.json"
    deadline = time.monotonic()+25
    while not ready.is_file() or not (ipc/"bridge.ready").is_file():
        assert time.monotonic()<deadline, "metadata readiness timeout"
        assert show(unit)["ActiveState"] in ("active","activating"), "isolated service unavailable"
        time.sleep(.25)
    data = json.loads(ready.read_bytes())
    a = show(unit)
    assert a["ActiveState"] == "active" and a["InvocationID"]
    assert int(a["MainPID"]) == data["worker_pid"]
    group = a["ControlGroup"]
    assert group.startswith("/") and P(group).name == unit
    leaf = (cgroot / group.lstrip("/")).resolve()
    assert leaf.is_relative_to(cgroot)
    def read_controls():
        for pid in (data["worker_pid"], data["provider_pid"]):
            assert isinstance(pid,int) and pid>1
            assert P(f"/proc/{pid}/cgroup").read_text().strip()=="0::"+group
        assert (leaf/"memory.max").read_text().strip()==str(MEMORY)
        assert (leaf/"memory.swap.max").read_text().strip()=="0"
        quota,period=map(int,(leaf/"cpu.max").read_text().split())
        assert quota==2*period and quota>0
        assert (leaf/"pids.max").read_text().strip()==str(TASKS)
        assert "populated 1" in (leaf/"cgroup.events").read_text().splitlines()
    read_controls()
    assert show(unit)==a
    read_controls()
    assert data["model_calls"]==0 and data["execution_authorized"] is False
    observed={**data,"kernel_memory_cpu_tasks_verified":True,
              "memory_max_bytes":MEMORY,"cpu_quota_percent":200,
              "tasks_max":TASKS,"swap_max_bytes":0,"invocation_id":a["InvocationID"],
              "network_namespace_observed_by_worker":True,
              "owned_allocation_verified":False,"passport_grant_verified":False}
    # Give the native worker a fresh receipt bound to this live invocation,
    # not the earlier metadata-only capacity rehearsal.
    allocation={**observed,"unit":unit,"group":group,
                "source":PIN,"lease_id":commission["lease_id"],
                "round_id":commission["round_id"],
                "request_fingerprint":commission["request_fingerprint"],
                "reserved_at":time.time(),"expires_at":min(time.time()+260,service_started_at+285),
                "scope":"private_owner_local_commissioning_only"}
    durable(execution/"allocation.json",allocation)
    # Sample actual cgroup usage while the authorized request runs.
    samples=[]
    client=subprocess.Popen([str(node),str(host_client),str(source),str(round_dir),str(ipc)])
    begin=time.monotonic()
    try:
        while client.poll() is None:
            assert time.monotonic()-begin<245, "host client deadline exceeded"
            cpu={k:int(v) for k,v in (line.split() for line in (leaf/"cpu.stat").read_text().splitlines())}
            mem={k:int(v) for k,v in (line.split() for line in (leaf/"memory.events").read_text().splitlines())}
            samples.append({"elapsed_ms":round((time.monotonic()-begin)*1000),
                            "memory_current":int((leaf/"memory.current").read_text()),
                            "cpu_usage_usec":cpu.get("usage_usec"),
                            "cpu_throttled_usec":cpu.get("throttled_usec"),
                            "oom":mem.get("oom"),"oom_kill":mem.get("oom_kill")})
            time.sleep(2)
        assert client.returncode==0
    finally:
        if client.poll() is None:
            client.kill()
            client.wait(timeout=5)
        durable(execution/"resource-samples.json",samples)
    timing_file=ipc/"provider-timing.json"
    if timing_file.is_file() and not timing_file.is_symlink() and timing_file.stat().st_size<8192:
        timing=json.loads(timing_file.read_bytes())
        durable(execution/"provider-timing.json",timing)
        print("PROVIDER_TIMING="+json.dumps(timing),flush=True)
        prior_timing=json.loads((baseline/"execution/provider-timing.json").read_bytes())
        def speed(t,count,duration):
            return round(t[count]*1e9/t[duration],3) if t.get(duration,0)>0 and count in t else None
        print("CPU_COMPARISON="+json.dumps({"baseline_cpu_percent":100,"new_cpu_percent":200,
             "baseline_elapsed_ms":prior_timing["elapsed_ms"],"new_elapsed_ms":timing["elapsed_ms"],
             "baseline_prompt_tokens_per_second":speed(prior_timing,"prompt_eval_count","prompt_eval_duration"),
             "new_prompt_tokens_per_second":speed(timing,"prompt_eval_count","prompt_eval_duration"),
             "baseline_generation_tokens_per_second":speed(prior_timing,"eval_count","eval_duration"),
             "new_generation_tokens_per_second":speed(timing,"eval_count","eval_duration"),
             "baseline_generated_tokens":prior_timing.get("eval_count"),"new_generated_tokens":timing.get("eval_count"),
             "single_sample_not_causal_proof":True}),flush=True)
    if samples:
        print("RESOURCE_SAMPLE_SUMMARY="+json.dumps({"samples":len(samples),
             "peak_observed_memory_bytes":max(x["memory_current"] for x in samples),
             "cpu_usage_delta_usec":samples[-1]["cpu_usage_usec"]-samples[0]["cpu_usage_usec"],
             "cpu_throttled_delta_usec":samples[-1]["cpu_throttled_usec"]-samples[0]["cpu_throttled_usec"],
             "oom_kill_delta":samples[-1]["oom_kill"]-samples[0]["oom_kill"]}),flush=True)
    read_controls()
    assert show(unit)==a
    outcome=json.loads((execution/"outcome.json").read_bytes())
    observed["round_outcome"]=outcome
    observed["gateway_post_attempts"]=outcome["gateway_post_attempts"]
    observed["model_calls"]=1 if outcome["status"]=="attempt_recorded_pending_independent_review" else (None if outcome["gateway_post_attempts"] else 0)
    observed["owned_allocation_verified"]=outcome["allocation_verified"]
    observed["private_commissioning_passport_grant_verified"]=outcome["private_grant_verified"]

finally:
    if started:
        # Stop only our randomly named temporary service, never the resident.
        subprocess.run(["/usr/bin/systemctl","--user","stop",unit],
                       timeout=15,check=False,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    assert show(organism)==before, "production identity changed during probe"
    assert original_hashes=={name:hashfile(original/name) for name in original_files}, "prior round custody changed"
    assert comparison_hashes=={name:hashfile(comparison/name) for name in comparison_files}, "comparison custody changed"
    assert baseline_hashes=={name:hashfile(baseline/name) for name in baseline_files}, "completed calibration custody changed"
    if observed is not None:
        stopped = subprocess.run(["/usr/bin/systemctl","--user","is-active",unit],
                                 capture_output=True,text=True,timeout=5)
        assert stopped.stdout.strip() in ("inactive","failed","unknown")
        assert not (leaf/"cgroup.procs").exists() or not (leaf/"cgroup.procs").read_text().strip()
        observed["temporary_service_stopped"]=True
        observed["production_process_unchanged"]=True
        observed["original_round_bytes_unchanged"]=True
        observed["comparison_round_bytes_unchanged"]=True
        observed["completed_calibration_bytes_unchanged"]=True
        observed["calibration_only"]=True
        observed["persistent_service_created"]=False
        observed["new_scheduler"]=False
        observed["status"]="isolated_round_cleanup_observed" if "round_outcome" in observed else "isolated_round_requires_reconciliation"
        report=execution/"cleanup.json"
        with report.open("x") as f:
            os.chmod(report,0o600)
            json.dump(observed,f,indent=2)
            f.flush()
            os.fsync(f.fileno())
        print(json.dumps(observed,indent=2))
        print("ROUND_CLEANUP_RECEIPT="+str(report))
    # Remove only our staged duplicate model bytes, retain receipt/workspace.
    shutil.rmtree(models)
    (ipc/"control.token").unlink(missing_ok=True)
assert observed is not None and "round_outcome" in observed
