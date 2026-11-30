# Flight Sentinel on NextGen | reversible research staging

**Disposition:** Source-only NextGen installation rehearsal; no current claim of installed resident, active Kaidance R&D mission, fleet protection, or production deployment.

This script belongs to the existing Kaidance integration review PR #2592 and combines:
- Integration source from a commit-pinned snapshot of PR #2592;
- Aircraft research source at commit 43e859908e220ef976ad36b6fadfe068e8b68ed3 (PR #1882);
- Infrastructure research source at commit 19ac61a4cf2b247feb38a8f9d1c601153fa33abd (PR #2112).

## Operator invocation on NextGen WSL2

Never pipe remote source directly to a shell. Pin the reviewed integration commit in the command below, fetch it into an isolated private directory, verify exact SHA, then run its saved script.

~~~bash
(
set -Eeuo pipefail
umask 077
PIN="REPLACE_WITH_REVIEWED_INTEGRATION_COMMIT_SHA"
ROOT="$HOME/.local/share/evercraft/storage/engineering"
mkdir -p "$ROOT"
RUN="$(mktemp -d "$ROOT/flight-sentinel-bootstrap.XXXXXXXX")"
git -C "$RUN" init -q
timeout 180s git -C "$RUN" fetch --depth=1 --filter=blob:none --no-tags \
  https://github.com/jgaethle10/forge-operator.git "$PIN"
test "$(git -C "$RUN" rev-parse FETCH_HEAD)" = "$PIN"
git -C "$RUN" checkout -q --detach FETCH_HEAD
bash "$RUN/systemia/organism/flight-sentinel-nextgen-stage.sh"
)
~~~

Requires WSL2, Git, Node.js, Python 3.10 or newer and GNU timeout. Creates an isolated private research tree under the NextGen engineering storage path. Copies integration source and the aircraft v0.3-v0.6 and infrastructure v0.1-v0.2 research directories, then runs read-only Node and Python tests. The combined checkout is deliberately not the newer mainline Systemia runtime and must not be auto-promoted.

It reports the EXISTING Systemia Core service LoadState/ActiveState/SubState/MainPID via read-only systemctl. It does not enable services, schedulers, network monitors, flight controllers, private R&D exports or code writers.

## Required readback before any owner-authorized release

1. The script must print OFFLINE_NODE_REGRESSIONS=PASS and TWO_RESEARCH_TRACKS_PRESENT=TRUE. It must also print PRODUCTION_MODIFIED=FALSE, SERVICES_RESTARTED=FALSE, NEW_SCHEDULER_CREATED=FALSE and KAIDANCE_LIVE_ACTIVATION=FALSE.
2. If the existing Systemia unit is inactive on NextGen, do not start a second resident. Record this node as a staging host and inspect Penguin/other existing owner-resident authority first.
3. Rebase the PR #2592 changes into the CURRENT reviewed mainline source, preserving newer Kaidance integrations. Never replace the active runner with an old branch wholesale.
4. Keep the existing owner-private all-R&D exporter complete. Reconcile actual admitted Flight Sentinel mission identifiers and goal receipts without inventing public mission IDs or research artifacts.
5. Require owner authorization and the verified release process for one existing Systemia heartbeat; confirm installed SHA, private readbacks and three consecutive real five-minute receipts. This script does none of those.
6. Maintain aviation and network safety holds. No live aircraft, drones, flight buses, FAA/ATC networks, network isolation or experimental hardware.

**Failure posture:** A failed fetch, SHA check, source collision, parser, test, or source observation exits with HOLD; it does not mutate live work. Keep the staged evidence for review. Do not claim successful installation until the owner supplies a terminal receipt.
