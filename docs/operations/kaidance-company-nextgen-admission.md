# NextGen: Company heartbeat through the existing local organism

**Source-only admission candidate, 2026-11-30. No live deployment or systemd restart.**

## Actual owner-host finding

The live NextGen user service is **`evercraft-local-organism.service`**, not
`evercraft-systemia-core.service` (which has no installed unit). An owner-run
read-only inspection reported the local organism's Kaidance and Systemia as
healthy, with a bound `evercraft.systemia.core-deployment-binding.v1`
receipt, a running internal supervisor with **25** services (17 healthy),
and live source release `12a70de4a149a33ab67169fa4fec2c3f80f87067`.
The company-heartbeat service was not among the observed Kaidance units,
and `workspace/kaidance-company-heartbeat/latest.json` was absent. The
separate pinned Kennedy/EV staging passed 34 Node and 59 Python tests, but
produced **synthetic** output outside the running organism.

The source problem: `kaidance-company-heartbeat` is already defined as an
**optional cycle** in `systemia/core/resident-services.json` and only enables
when `SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR` is present. The existing Yard Core
`serviceEnv` previously did not pass that binding at all.

## Fix in this PR

Only the **already running** local organism passes a new boolean input
`kaidance_company_heartbeat_enabled` to the **already existing** Yard Core
workload, sourced from an explicit owner-side local environment setting
`EVERCRAFT_LOCAL_COMPANY_HEARTBEAT_ENABLED=true`.

If and only if admitted, Core binds the private output path derived from its
own existing `state_root/workspace`:

```
SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR=<owned-core-workspace>/kaidance-company-heartbeat
```

It also registers **one optional** company snapshot source inside the **existing**
mission-publisher config:

```
kaidance-company-heartbeat/mission-snapshot.json
```

The **independently gated** second boolean
`EVERCRAFT_LOCAL_KENNEDY_QUALITY_ENABLED=true` passes the optional,
workplace-private (no automatic file creation) receipt path:

```
SYSTEMIA_KENNEDY_QUALITY_RECEIPT_FILE=<owned-core-workspace>/kennedy-quality/latest.json
```

The Kennedy consumer source still needs integration from #2669, and
the real private producer from #2582/#2312. **A source path alone is NOT
proof of fresh private QA evidence, signed producer identity, or autonomous
rendering development.** No synthetic CI file is automatically copied into
production.

## Admission and rollback boundaries

- **Both flags default to false.** No existing service starts because this
  code is merged, no second timer or process is introduced, and no separate
  `evercraft-systemia-core.service` is needed.
- Do not directly install a draft branch over the active local organism:
  the existing user installer removes and recopies the installed source tree.
  Promotion requires review and passing CI, signed Systemia release selection,
  an operator-approved maintenance window and a working rollback of the
  current user service installation and private state.
- The release must include current-main Kennedy/EV consumer code (#2669 or its
  approved successor), the relevant tested Kennedy producer, and the existing
  canonical opportunity source. Never promote a stale branch over the current
  one-body organism.
- After authorized release, verify the **same** Core supervisor instance
  contains the company service. Read back two fresh distinct `cycle.completed`
  receipts, matching `latest.json`/state tick, a current non-synthetic
  `kaidance-company-heartbeat/mission-snapshot.json`, and the publisher's
  ingress ACK to that exact source. Use
  `docs/operations/kaidance-owned-resident-readback.md` for existing
  independent proof requirements; it may require the actual mapped private
  directory names and the existing Worlds Saban service to be present.
- Releasing this source does not authorize EV/RIVET legal-held assets,
  unsolicited outreach, bids, payments, customer data access, historical
  Kennedy imagery rights, or any autonomous code writer.
- A 300-second heartbeat is a **best-effort** local cadence; source refreshes
  follow their own bounded schedules. One World Bank API classification is
  not worldwide commercial buyer coverage.

## Safe read-only owner inspection

The owner may read the following private JSON locally, reporting **status only**
rather than posting raw file contents or credentials:

```bash
python3 - <<'PY'
from pathlib import Path
import json
base=Path.home()/'.local/state/evercraft/organism/compute/services/systemia-core'
f=base/'supervisor/health.json'
if not f.is_file() or f.is_symlink():
    print('SUPERVISOR=HOLD_NOT_FOUND')
else:
    h=json.loads(f.read_text())
    print('CORE_RUNNING=',h.get('running'))
    for s in h.get('services',[]):
        if s.get('service_key') in ('kaidance-company-heartbeat','kaidance-mission-publisher'):
            print('SERVICE=',s.get('service_key'),
                  'STATE=',s.get('status'),'RUNS=',s.get('run_count'),
                  'LAST_COMPLETED=',s.get('last_completed_at'))
f=base/'workspace/kaidance-company-heartbeat/latest.json'
if f.is_file() and not f.is_symlink():
    r=json.loads(f.read_text())
    print('COMPANY_TICK=',r.get('tick'),'OBSERVED_AT=',r.get('observed_at'))
else:
    print('COMPANY=HOLD_NOT_FOUND')
print('PRODUCTION_MUTATIONS=0')
PY
```

This readback is not a deployment operation and cannot assert the source
release was actually promoted.
