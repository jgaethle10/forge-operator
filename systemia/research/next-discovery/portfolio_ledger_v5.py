"""Portfolio-scoped append-only evidence ledger for Next Discovery.

Hash-linked and locally permission-checked; not signed, tamper-proof, or a
production authority. Historical imports never become prospective observations.
"""
from __future__ import annotations
import datetime as dt
import hashlib
import json
import math
import os
import re
import stat
from pathlib import Path
from typing import Any
try:
    import fcntl
except ImportError:
    fcntl = None

SCHEMA = "evercraft.next-discovery.portfolio-ledger.v1"
RESOURCE_FIELDS = ("wall_seconds", "cpu_seconds", "bytes_read", "bytes_written", "usd_micros", "energy_wh")
INTEGER_RESOURCES = {"bytes_read", "bytes_written", "usd_micros"}
PROVENANCE = {"owner_terminal_transcript", "owner_file", "system_receipt", "external_source", "synthetic_simulation", "chat_host_execution"}
OUTCOMES = {"completed", "failed", "blocked", "inconclusive"}
DISPOSITIONS = {"accepted", "rejected", "inconclusive"}
SLUG = re.compile(r"^[a-z0-9][a-z0-9._-]{0,79}$")
HEX64 = re.compile(r"^[0-9a-f]{64}$")

def canonical_hash(value: Any) -> str:
    raw = json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()

def now_utc() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()

def parse_time(value: str) -> dt.datetime:
    if not isinstance(value, str):
        raise ValueError("timestamp must be text")
    parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.utcoffset() is None:
        raise ValueError("timestamp requires timezone")
    return parsed.astimezone(dt.timezone.utc)

def _slug(value: Any, label: str) -> None:
    if not isinstance(value, str) or not SLUG.fullmatch(value):
        raise ValueError(f"invalid {label}")

def _refs(value: Any, required: bool = True) -> None:
    if not isinstance(value, list) or (required and not value):
        raise ValueError("evidence references required")
    for ref in value:
        if not isinstance(ref, dict) or set(ref) - {"uri", "sha256", "provenance", "note"}:
            raise ValueError("invalid evidence reference shape")
        uri = ref.get("uri")
        if not isinstance(uri, str) or not (uri.startswith("https://") or uri.startswith("artifact://") or uri.startswith("conversation://")):
            raise ValueError("evidence URI must be an explicit reference")
        if ref.get("sha256") is not None and (not isinstance(ref["sha256"], str) or not HEX64.fullmatch(ref["sha256"])):
            raise ValueError("invalid evidence digest")
        if ref.get("provenance") not in PROVENANCE:
            raise ValueError("invalid evidence provenance")

def _resources(value: Any) -> None:
    if not isinstance(value, dict) or set(value) != set(RESOURCE_FIELDS):
        raise ValueError("resource vector must contain every field; use null for unknown")
    for key, amount in value.items():
        if amount is None:
            continue
        if isinstance(amount, bool) or not isinstance(amount, (int, float)):
            raise ValueError(f"invalid resource value: {key}")
        if not math.isfinite(amount) or amount < 0:
            raise ValueError(f"negative or nonfinite resource value: {key}")
        if key in INTEGER_RESOURCES and not isinstance(amount, int):
            raise ValueError(f"resource must be integer: {key}")

def _private_regular(path: Path, fd: int) -> None:
    st = os.fstat(fd)
    if not stat.S_ISREG(st.st_mode):
        raise ValueError("ledger must be a regular file")
    if stat.S_IMODE(st.st_mode) & 0o077:
        raise PermissionError("ledger permissions must be 0600 or stricter")
    if path.is_symlink():
        raise ValueError("ledger symlink rejected")

def verify_events(rows: list[dict[str, Any]]) -> str:
    previous = "0" * 64
    last_recorded = None
    plans, anchors, observations, reviews, imports = {}, {}, {}, set(), set()
    for index, event in enumerate(rows):
        if not isinstance(event, dict) or set(event) != {"schema", "seq", "prev", "recorded_at", "kind", "payload", "sha256"}:
            raise ValueError("invalid event envelope")
        if event["schema"] != SCHEMA or event["seq"] != index or event["prev"] != previous:
            raise ValueError("sequence, schema, or chain mismatch")
        body = {k: v for k, v in event.items() if k != "sha256"}
        if event["sha256"] != canonical_hash(body):
            raise ValueError("event digest mismatch")
        recorded = parse_time(event["recorded_at"])
        if last_recorded is not None and recorded < last_recorded:
            raise ValueError("record time reversal")
        last_recorded, previous = recorded, event["sha256"]
        kind, p = event["kind"], event["payload"]
        if not isinstance(p, dict):
            raise ValueError("payload must be an object")

        if kind == "historical_import":
            required = {"import_id", "project_id", "source_class", "source_refs", "occurred_at", "outcome", "metrics", "resource_actuals", "prospective", "policy_learning_eligible", "review_status"}
            if set(p) != required: raise ValueError("historical import fields mismatch")
            _slug(p["import_id"], "import id"); _slug(p["project_id"], "project id")
            if p["import_id"] in imports: raise ValueError("duplicate historical import")
            imports.add(p["import_id"])
            if p["source_class"] not in PROVENANCE: raise ValueError("unknown source class")
            _refs(p["source_refs"])
            if p["occurred_at"] is not None: parse_time(p["occurred_at"])
            if p["outcome"] not in OUTCOMES: raise ValueError("invalid historical outcome")
            if not isinstance(p["metrics"], dict): raise ValueError("metrics must be an object")
            json.dumps(p["metrics"], allow_nan=False)
            _resources(p["resource_actuals"])
            if p["prospective"] is not False or p["policy_learning_eligible"] is not False or p["review_status"] != "pending":
                raise ValueError("historical imports are never prospective or learning-eligible")

        elif kind == "plan":
            required = {"round_id", "project_id", "candidates", "budget_minutes", "reserve_minutes", "recommendations", "execution_authorized", "estimates_only", "source_refs"}
            if set(p) != required: raise ValueError("plan fields mismatch")
            rid = p["round_id"]; _slug(rid, "round id"); _slug(p["project_id"], "project id")
            if rid in plans or p["execution_authorized"] is not False or p["estimates_only"] is not True:
                raise ValueError("duplicate round or unsafe plan authority")
            budget, reserve = p["budget_minutes"], p["reserve_minutes"]
            if isinstance(budget, bool) or not isinstance(budget, (int, float)) or not math.isfinite(budget) or budget <= 0:
                raise ValueError("invalid budget")
            if isinstance(reserve, bool) or not isinstance(reserve, (int, float)) or not math.isfinite(reserve) or reserve < 0 or reserve >= budget:
                raise ValueError("invalid reserve")
            if not isinstance(p["candidates"], list) or not p["candidates"]: raise ValueError("candidates required")
            by_id = {}
            for c in p["candidates"]:
                if not isinstance(c, dict) or set(c) != {"candidate_id", "expected_minutes", "predicted_value", "held"}:
                    raise ValueError("candidate fields mismatch")
                cid = c["candidate_id"]; _slug(cid, "candidate id")
                mins, val = c["expected_minutes"], c["predicted_value"]
                if cid in by_id: raise ValueError("duplicate candidate")
                if isinstance(mins, bool) or not isinstance(mins, (int, float)) or not math.isfinite(mins) or mins <= 0:
                    raise ValueError("invalid expected minutes")
                if val is not None and (isinstance(val, bool) or not isinstance(val, (int, float)) or not math.isfinite(val)):
                    raise ValueError("invalid predicted value")
                if not isinstance(c["held"], bool): raise ValueError("held must be boolean")
                by_id[cid] = c
            recs = p["recommendations"]
            if not isinstance(recs, dict) or not recs: raise ValueError("policy recommendations required")
            for policy, selected in recs.items():
                _slug(policy, "policy id")
                if not isinstance(selected, list) or len(selected) != len(set(selected)) or not set(selected) <= set(by_id):
                    raise ValueError("invalid recommendation")
                if any(by_id[cid]["held"] for cid in selected): raise ValueError("held candidate recommended")
                if sum(by_id[cid]["expected_minutes"] for cid in selected) > budget - reserve + 1e-9:
                    raise ValueError("recommendation exceeds unreserved budget")
            _refs(p["source_refs"], required=False)
            plans[rid] = {"event": event, "payload": p, "candidates": by_id}

        elif kind == "anchor":
            if set(p) != {"round_id", "plan_sha256", "external_reference", "verification_status"}:
                raise ValueError("anchor fields mismatch")
            rid = p["round_id"]
            if rid not in plans or rid in anchors or p["plan_sha256"] != plans[rid]["event"]["sha256"]:
                raise ValueError("anchor does not bind to plan")
            if not isinstance(p["external_reference"], str) or not p["external_reference"].startswith("https://github.com/"):
                raise ValueError("anchor requires GitHub reference")
            if p["verification_status"] != "unverified_external_assertion":
                raise ValueError("external anchor verification must not be overstated")
            anchors[rid] = event

        elif kind == "observation":
            required = {"round_id", "project_id", "candidate_id", "observed_policy", "started_at", "finished_at", "outcome", "resource_actuals", "metrics", "evidence_refs", "review_status", "measured_information_gain", "counterfactual_utility"}
            if set(p) != required: raise ValueError("observation fields mismatch")
            rid, cid, policy = p["round_id"], p["candidate_id"], p["observed_policy"]
            if rid not in anchors or rid not in plans: raise ValueError("observation requires pre-execution anchor")
            plan = plans[rid]["payload"]
            if p["project_id"] != plan["project_id"]: raise ValueError("project mismatch")
            if cid not in plans[rid]["candidates"] or cid not in plan["recommendations"].get(policy, []):
                raise ValueError("observation was not preselected by policy")
            key = (rid, cid)
            if key in observations: raise ValueError("duplicate observation")
            started, finished = parse_time(p["started_at"]), parse_time(p["finished_at"])
            if not parse_time(anchors[rid]["recorded_at"]) <= started <= finished <= recorded:
                raise ValueError("observation is not prospective")
            if p["outcome"] not in OUTCOMES: raise ValueError("invalid outcome")
            _resources(p["resource_actuals"])
            if not isinstance(p["metrics"], dict): raise ValueError("metrics must be an object")
            json.dumps(p["metrics"], allow_nan=False); _refs(p["evidence_refs"])
            if p["review_status"] != "pending" or p["measured_information_gain"] is not None or p["counterfactual_utility"] is not None:
                raise ValueError("unreviewed or counterfactual fields cannot be asserted")
            observations[key] = event

        elif kind == "review":
            required = {"round_id", "candidate_id", "observation_sha256", "reviewer_id", "reviewer_authentication", "disposition", "review_reference"}
            if set(p) != required: raise ValueError("review fields mismatch")
            key = (p["round_id"], p["candidate_id"])
            if key not in observations or key in reviews or p["observation_sha256"] != observations[key]["sha256"]:
                raise ValueError("review does not bind to a unique observation")
            _slug(p["reviewer_id"], "reviewer id")
            if p["reviewer_authentication"] != "unverified_identity_assertion":
                raise ValueError("reviewer identity must not be overstated")
            if p["disposition"] not in DISPOSITIONS: raise ValueError("invalid review disposition")
            if not isinstance(p["review_reference"], str) or not p["review_reference"].startswith("https://"):
                raise ValueError("review reference required")
            reviews.add(key)
        else:
            raise ValueError("unknown event kind")
    return previous

def _open_private(path: Path, flags: int) -> int:
    if fcntl is None: raise RuntimeError("safe append requires POSIX advisory file locking")
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if stat.S_IMODE(path.parent.stat().st_mode) & 0o077: raise PermissionError("ledger directory must be private")
    flags |= getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0)
    fd = os.open(path, flags, 0o600); _private_regular(path, fd); return fd

def read_events(path: str | Path) -> list[dict[str, Any]]:
    path = Path(path)
    if not path.exists(): return []
    fd = _open_private(path, os.O_RDONLY)
    with os.fdopen(fd, "r", encoding="utf-8") as stream:
        rows = [json.loads(line) for line in stream if line.strip()]
    verify_events(rows); return rows

def append_event(path: str | Path, kind: str, payload: dict[str, Any]) -> dict[str, Any]:
    path = Path(path); fd = _open_private(path, os.O_CREAT | os.O_RDWR | os.O_APPEND)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        with os.fdopen(fd, "r+", encoding="utf-8") as stream:
            stream.seek(0); rows = [json.loads(line) for line in stream if line.strip()]
            previous = verify_events(rows)
            event = {"schema": SCHEMA, "seq": len(rows), "prev": previous, "recorded_at": now_utc(), "kind": kind, "payload": payload}
            event["sha256"] = canonical_hash(event); verify_events(rows + [event])
            stream.seek(0, os.SEEK_END)
            stream.write(json.dumps(event, sort_keys=True, ensure_ascii=False, allow_nan=False) + "\n")
            stream.flush(); os.fsync(stream.fileno()); return event
    finally:
        try: os.close(fd)
        except OSError: pass

def portfolio_report(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Descriptive report only; never pools historical and prospective evidence."""
    verify_events(rows); projects = {}
    for event in rows:
        p, kind = event["payload"], event["kind"]; project = p.get("project_id")
        if project is None and kind in ("anchor", "review"):
            target = "plan" if kind == "anchor" else "observation"
            project = next((x["payload"]["project_id"] for x in rows if x["kind"] == target and x["payload"]["round_id"] == p["round_id"]), None)
        if project is None: continue
        b = projects.setdefault(project, {"historical_imports":0,"plans":0,"anchors":0,"observations":0,"reviews":0,"historical_outcomes":{},"prospective_outcomes":{},"provenance_counts":{},"historical_resources":{f:[] for f in RESOURCE_FIELDS},"prospective_resources":{f:[] for f in RESOURCE_FIELDS},"policy_update_eligible":False})
        b[{"historical_import":"historical_imports","plan":"plans","anchor":"anchors","observation":"observations","review":"reviews"}[kind]] += 1
        if kind == "historical_import":
            b["historical_outcomes"][p["outcome"]] = b["historical_outcomes"].get(p["outcome"],0)+1
            b["provenance_counts"][p["source_class"]] = b["provenance_counts"].get(p["source_class"],0)+1
            group = "historical_resources"
        elif kind == "observation":
            b["prospective_outcomes"][p["outcome"]] = b["prospective_outcomes"].get(p["outcome"],0)+1
            group = "prospective_resources"
        else: continue
        for field in RESOURCE_FIELDS: b[group][field].append(p["resource_actuals"][field])
    for b in projects.values():
        for group in ("historical_resources","prospective_resources"):
            for field, values in b[group].items():
                b[group][field] = sum(values) if values and all(v is not None for v in values) else None
    return {"schema":SCHEMA,"event_count":len(rows),"projects":projects,"automatic_training":False,"policy_promotion":False,"execution_authorized":False}
