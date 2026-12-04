# NextGen handoff custody

Source-only, default-off sub-lane of the existing 300-second company heartbeat. No new runtime, service, scheduler, command execution, upload, deletion, or submission. The existing authenticated rclone remote remains owner-controlled. GitHub stays canonical for code; private artifact bytes stay outside GitHub.

Delivery convention: one unique, flat payload name and a corresponding `.sha256` file in the private handoff folder. Use ordinary sha256sum format (64 lowercase hex, two spaces, exact basename). Duplicate remote names, mismatches, oversized payloads and unsafe local paths fail closed. A remote sidecar is an integrity claim, not a trusted signature or authorization. The receiver never runs payloads. Independent Systemia admission must bind an approved source digest, allowed operation, resource limits and durable job identity before execution.

Each nonduplicate company tick examines at most one pair selected by tick number; bounded subprocess deadlines, 32 MiB/file, 256 listing entries, 1 GiB private custody cap. Payloads are stored mode 0600 under the user's private handoff/verified/<digest> directory, with custody receipts. No automatic eviction. Existing identical custody is reconciled without re-downloading the payload. The owner can remove the opt-in marker to stop future retrieval.

Deployment gates: review CI, merge reviewed source, use the existing approved local-organism release and rollback path, verify actual Core supervisor and company tick are active, verify private output root and rclone remote access under the real resident account. Only then create ~/.config/evercraft/nextgen-handoff.enabled as an owner-only regular file (0600) containing exactly enabled plus newline. This marker is never downloaded from Drive. GitHub Actions remain inert even with a marker. Prove two actual resident cycles and inspect local custody receipts. Do not infer deployment from a PR or a successful manual rclone transfer. Execution, automatic research dispatch, fresh-cohort validation, and secure return transport are separate gates.

Run fixtures: node --test systemia/organism/kaidance-nextgen-handoff.test.mjs
