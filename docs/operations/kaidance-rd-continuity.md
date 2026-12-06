# Kaidance | owner-private R&D continuity bridge

Source successor to conflict-blocked #2214; original assessor, proof and recovery index preserved. Refs #1426, #2213, #1852 and #1891. No new scheduler or ledger. No live admission, worker launch, safety certification, hardware operation, or experiment.

The existing company runner calls the adapter once per nonduplicate 300-second tick before its state watermark. Disabled unless the owner configures `SYSTEMIA_KAIDANCE_RD_CONTINUITY_ENABLED=true` on the existing supervisor. The private authoritative export producer is NOT implemented or verified by this PR. The owner must reconcile the actual Systemia schema first; do not invent an export or treat the fixtures as production.

Required local sibling directory: `kaidance-rd-continuity` adjacent to the company output, outside the source checkout; service-user owned, 0700. An independently authorized Systemia exporter must atomically write `mission-export.json` (0600), schema `evercraft.systemia.rd-continuity-export.v1`, scope `all_rd`, coverage_complete true only when supported, exported_at ISO UTC within 15 minutes, priority_mission_ids (owner-resolved priority IDs, including the existing private energy research lane) and missions. Each normalized mission: mission_id, admission_state, disposition, disposition_reason if paused/terminal, owner, next_action.description and due_at, last_work_receipt.ref and observed_at, receipt_sla_seconds. Proposed/discovered/rejected rows do not become admitted. Every admitted row requires a mission-specific SLA. No raw private identifiers or notes are projected into shared company reports; latest.json resides in the same private directory. A source-reported receipt is not verified research.

Activation gates: validate the real export's completeness, provenance and authority; approve deployment with existing resident supervisor; verify three real ticks, priority mission coverage and independent artifact receipts. Then route actual next actions through existing authenticated Systemia/Saban leases, not this reader. Physical experiments require separate qualified review and authorization. No private export or output in CI, public snapshot, artifacts or Harbor. Preserve historical research and negative findings in the canonical private evidence vault.

## Durable goal checkpoint crosswalk

The existing `evercraft.goal.state.v1` store can now substantiate a reported completed-work receipt with an explicit owner-supplied optional per-mission `goal_binding: {goal_key,work_key,state_relpath}`. The relative path must point to the real existing goal checkpoint inside the private state parent, with service-owner-only directories and a 0600 file, not a duplicate store. Identity, completed task result, positive attempt, matching receipt ref and matching persisted task outcome timestamp must agree. A running task heartbeat, missing binding, mismatched ref, or recovery hold cannot satisfy this check. Active/blocked missions without a matching checkpoint are marked for review. A matching local checkpoint is still not independent verification of a scientific artifact; no coverage or artifact verification is claimed. An authoritative all-R&D export producer remains necessary. No raw crosswalk or goal file is committed to GitHub.

## Explicit private authority binding (review candidate)

The normal Core workspace is shared with other resident lanes (0750). Do not change its permissions to satisfy the legacy R&D sibling-directory check. An opt-in, service-owner-only `rd-continuity-binding.json` inside the existing private company heartbeat output selects two existing private directories relative to the owner state root (`~/.local/state/evercraft`). Example using **illustrative paths only**, not a production configuration:

```json
{
  "schema": "evercraft.owner.rd-continuity-binding.v1",
  "observation_only": true,
  "export_dir": "systemia-authority/rd-continuity",
  "goal_root": "existing-private-goal-store"
}
```

The marker and export must be 0600, directories owner-only, no symlink, non-owner-writable ancestor or checkout overlap. The explicit goal root can be separate from the export directory. The reader validates every descendant of that root on the existing explicit crosswalk and will not crawl files, migrate checkpoints or alter the shared workspace. A valid marker opts into **observation only** even if the legacy environment flag is unset. Invalid markers hold rather than falling back. Remove the marker to return to the prior configuration; do not remove evidence.

The explicit binding permits an honest incremental export with the same v1 schema, `scope: "recovered_rd"`, `coverage_complete: false`, fresh observation time, owner-resolved priority IDs and evidence-backed rows. Proposed/discovered/rejected rows never become admitted, and absent work receipts are not completed work. Partial coverage always returns `private_partial_review` (private detail `partial_coverage_review_required`), even if individual receipts reconcile. The legacy full-export contract remains fail-closed. Neither export mode independently verifies completeness or scientific artifacts. Only a coarse status leaves the private store.

No exporter, marker, private directory, inventory, admission or task execution is created by this source change. An authorized Systemia export producer still must establish provenance and refresh from real records, not update timestamps on an old snapshot. Review actual owner-local roots and authority before any deployment or marker creation. Preserve the existing 300-second heartbeat and prior release rollback; no new scheduler, no permission widening, no publication, no physical experimentation or automatic worker dispatch.
