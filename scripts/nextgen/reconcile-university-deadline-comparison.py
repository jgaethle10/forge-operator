#!/usr/bin/env python3
"""Read-only reconciliation of the exact owner-local comparison. No dispatch."""
import hashlib
import json
import os
from pathlib import Path
from datetime import datetime
import re
import subprocess

root=Path.home()/".local/share/evercraft/storage/research/superteam"
round_dir=root/"institutional-deadline-comparison-001"
execution=round_dir/"execution"
def read(p,limit=512000):
    assert p.is_file() and not p.is_symlink()
    s=p.stat()
    assert s.st_uid==os.getuid() and not s.st_mode&0o077 and s.st_size<=limit
    return p.read_bytes()
def load(p):
    return json.loads(read(p))
def sha(b):
    return "sha256:"+hashlib.sha256(b).hexdigest()
def dt(s):
    return datetime.fromisoformat(s.replace("Z","+00:00"))

out=load(execution/"outcome.json")
allocation=load(execution/"allocation.json")
cleanup=load(execution/"cleanup.json")
commission=load(round_dir/"commissioning.json")
lease="university-training:db928db7d3e5552c21e31115bfb1eb7ab71a6b2d459a8f459f1cc7a6bcbddbe7"
assert out["lease_id"]==allocation["lease_id"]==commission["lease_id"]==lease
assert out["round_id"]==commission["round_id"]=="commissioning-deadline-comparison-001"
assert out["gate_state"]=="started" and out["gateway_post_attempts"]==1
assert out["failure_stage"]=="gateway_http_status"
assert out["private_grant_revoked"] is True
assert cleanup["temporary_service_stopped"] and cleanup["production_process_unchanged"]
assert cleanup["original_round_bytes_unchanged"]
stem=sha(lease.encode())[7:]
transport_bytes=read(execution/"receipts"/(stem+".transport.json"))
diagnostic_bytes=read(execution/"receipts"/(stem+".failure.json"))
assert sha(transport_bytes)==out["transport_receipt"]=="sha256:af0216fcd71eebdf2f96be2286e35a145698bd3875006dbe636e3af02fc62300"
assert sha(diagnostic_bytes)==out["diagnostic_receipt"]=="sha256:b9940d63f7e39c69897870bc86250c5b8e7d3332a6379af1d37d6a0aebabfebf"
transport=json.loads(transport_bytes)
diagnostic=json.loads(diagnostic_bytes)
for entry in (transport,diagnostic):
    assert entry["lease_id"]==lease
    assert entry["request_fingerprint"]==commission["request_fingerprint"]
assert diagnostic["stage"]=="gateway_http_status"
assert diagnostic["transport_receipt"]==out["transport_receipt"]
assert sha(transport["body"].encode())==transport["body_sha256"]
assert transport["http_ok"] is False
body=json.loads(transport["body"])
assert isinstance(body,dict)
reason=body.get("blocked_reason",body.get("error",""))
# Only return the short provider diagnostic, not prompt, response text,
# headers, tokens, or raw service logs. Unknown/sensitive-looking text stays local.
safe_reason=None
if isinstance(reason,str) and len(reason)<=400 and not re.search(r"(?i)bearer|authorization|password|api[_ -]?key|secret|token[=:]|https?://|[a-f0-9]{40,}",reason):
    safe_reason=" ".join(reason.split())
events=[json.loads(x) for x in read(execution/"gate/execution-lease-events.jsonl").splitlines() if x.strip()]
events=[e for e in events if e["lease_id"]==lease]
assert [e["state"] for e in events]==["preparing","prepared","started"]
revocations=[json.loads(x) for x in read(execution/"passport/revocations.jsonl").splitlines() if x.strip()]
assert len(revocations)==1
elapsed=(dt(revocations[0]["revoked_at"])-dt(events[-1]["recorded_at"])).total_seconds()
unit=allocation["unit"]
assert re.fullmatch(r"evercraft-university-round-[a-f0-9]{32}\.service",unit)
journal=subprocess.run(["journalctl","--user","-u",unit,"--no-pager","-o","cat"],capture_output=True,text=True,timeout=15)
log=journal.stdout.lower()
report={
    "schema":"evercraft.university.comparison-reconciliation.v1",
    "transport_hash_verified":True,
    "diagnostic_hash_verified":True,
    "gateway_http_status":transport["http_status"],
    "gateway_status":body.get("status") if body.get("status") in ("blocked","failed","completed") else None,
    "gateway_blocked_reason":safe_reason,
    "blocked_reason_withheld":safe_reason is None,
    "dispatch_to_revocation_seconds":elapsed,
    "near_provider_deadline":abs(elapsed-210)<=2,
    "near_client_deadline":abs(elapsed-225)<=2,
    "journal_available":bool(log.strip()),
    "journal_read_success":journal.returncode==0,
    "oom_indication":any(x in log for x in ("oom-kill","out of memory","oom killer")),
    "timeout_indication":any(x in log for x in ("timed out","timeout","time limit")),
    "original_round_preserved":True,
    "gate_state":"started",
    "model_completion_verified":False,
    "new_inference_calls":0,
    "production_mutations":0
}
print(json.dumps(report,indent=2))
