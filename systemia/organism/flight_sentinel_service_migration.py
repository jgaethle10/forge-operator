"""Read-only classification of service removals for a NextGen release review.

This module has NO ability to change a service, state, schedule, or ledger.
The supervisor health record is observational, not independent evidence that
a retired workflow's duties were transferred to another workflow.
"""
from __future__ import annotations

import re

SAFE_STATES = frozenset({
    "running", "idle", "disabled", "held", "failed", "completed", "stopped",
    "not_configured", "unknown", "degraded", "skipped",
})
UTC_STAMP = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$")


def summarize_removal_history(removed_keys, supervisor_services):
    """Return bounded, public-safe metadata, never private payloads/paths.

    Every removed service requires an independent migration decision.
    A previous run count is evidence of scheduling, not useful completed work.
    """
    if (not isinstance(removed_keys, list) or
        any(not isinstance(k, str) or not k or len(k) > 120
            for k in removed_keys) or len(set(removed_keys)) != len(removed_keys)
        or not isinstance(supervisor_services, list)):
        raise ValueError("invalid_service_migration_inventory")

    rows = {}
    for row in supervisor_services:
        if not isinstance(row, dict):
            continue
        key = row.get("service_key")
        if key in removed_keys:
            rows.setdefault(key, []).append(row)

    summaries = []
    for key in sorted(removed_keys):
        matched = rows.get(key, [])
        entry = matched[0] if len(matched) == 1 else {}
        state = entry.get("status")
        state = state if isinstance(state, str) and state in SAFE_STATES else "unknown"
        count = entry.get("run_count")
        count = count if type(count) is int and 0 <= count <= 1_000_000_000 else None
        exit_code = entry.get("last_exit_code")
        exit_code = exit_code if type(exit_code) is int and -32768 <= exit_code <= 32767 else None
        when = entry.get("last_completed_at")
        when = when if isinstance(when, str) and UTC_STAMP.fullmatch(when) else None
        scheduling_history = bool((count is not None and count > 0) or when)
        possibly_active = state in {"running", "idle"} and len(matched) == 1
        summaries.append({
            "service_key": key,
            "supervisor_rows": len(matched),
            "status": state,
            "run_count": count,
            "last_exit_code": exit_code,
            "last_completed_at": when,
            "scheduling_history_present": scheduling_history,
            "appears_currently_active_or_idle": possibly_active,
            "migration_review_required": True,
            "retirement_automatically_authorized": False,
        })

    has_history = any(s["scheduling_history_present"] for s in summaries)
    has_active = any(s["appears_currently_active_or_idle"] for s in summaries)
    return {
        "removed_services": summaries,
        "removed_service_with_run_history": has_history,
        "removed_service_currently_active_or_idle": has_active,
        "no_unreviewed_service_removal_allowed": True,
        "release_gate": (
            "HOLD_REMOVED_SERVICE_WITH_HISTORY"
            if has_history or has_active else
            "HOLD_REMOVED_SERVICE_REVIEW_REQUIRED"
            if summaries else "NO_REMOVED_SERVICES"
        ),
        "observational_only": True,
        "physical_or_network_action_performed": False,
    }
