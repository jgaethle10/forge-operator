# American Infrastructure Watch: NextGen capacity and ingress migration

**Status:** NextGen static pre-staging only. **No production cutover authorized or performed.**

## Why migrate

The Penguin Chromebook's storage capacity is constrained and its public edge relies on a fragile chain:

`Public DNS -> household WAN/router 443 -> ChromeOS port forwarding -> Penguin/Crostini 8443 -> Caddy -> static AIW page`

As independently confirmed on November 29, public DNS still resolves to `50.46.190.39`, but an external GitHub runner times out connecting to port 443. The same runner reaches GitHub over 443 normally. This is an **ingress availability failure**, not yet a demonstrated bad webpage. Simply moving the AIW tarball does not restore inbound connectivity.

The AIW tarball itself is only **388,949 bytes**, so moving just these files will not materially solve Penguin's disk exhaustion. The architectural reason to move is to relieve Penguin as a permanent web-host dependency and use NextGen's larger compute/storage.

NextGen's Windows + WSL2 network mode, Windows/Hyper-V firewall behavior, LAN reachability and uptime **must be inspected**. WSL2 NAT/mirrored networking differences mean a locally working web server does not prove public ingress.

## Owned-only design

- GitHub remains canonical source and courier, not production hosting.
- Stage the same SHA-pinned public-only 2025 FHWA state summaries / Washington 2026 records on NextGen.
- Reconstruct the exact branded HTML and enforce the **identical HTML SHA-256** returned from Penguin's verified brand hotfix.
- No raw NextGen private SQLite database, production credentials or unreleased research enters the public release.
- Serve a **loopback local preview** first on NextGen `127.0.0.1:8896`, not a WAN listener.
- Verify real map interaction (desktop and touch/mobile emulation) with the staged static release, including Washington record selection. Network/file HTTP 200 is not enough.
- Verify Windows host to WSL service continuity and an independent LAN inbound test before touching router rules.
- Decide a **single shared-public-edge** topology explicitly: the existing `fabric.systemiacommandcenters.com:443` currently hosts Fabric, Home, remote and other routes, not just AIW. Moving its 443 ingress to NextGen must preserve them all with independently verified internal upstreams.
- Retain a rollback-ready original router destination, trusted TLS configuration and exact public service health receipts. Do not redirect DNS or change router 443 merely because AIW on NextGen passes a local test.
- Do not delete Penguin releases or private backups until the new public ingress and a separate service-by-service continuity test both pass.

## Implemented stage

`research/infrastructure-watch/release/aiw-nextgen-fetch-stage.sh`:
- Runs as the unprivileged owner on NextGen; requires >500 MiB free in the destination filesystem.
- Pins GitHub courier commit `4cad9f0bebb6ada6a7f1449e067f511c9ff2e470`, approved branding source `df745ef6cde0632a6ecf7b9557b5e6d104fb3cf4`, and offline staging verifier `247ab459518bc97409db8ebd8aae377ef5a65134`.
- Verifies the public-data archive SHA-256 `47d8da45c45db533cad3556766195e077f62070bd683e5b90f120b01c32e16c7`.
- Creates an isolated NextGen-only `~/.local/share/evercraft/storage/engineering/aiw-nextgen-public/releases/<pinned-release>-evercraft-brand-v2`.
- Enforces that all nonbranding federal data and map assets are identical. The branded HTML must have SHA-256 `7dc0c40e22ab1a94500a20574820cd66689b5e866b546eafeb29da28c3214472`.
- Does not restart any service, modify Caddy/DNS/router/Windows firewall, or remove anything from Penguin.

## Recommended acceptance sequence

1. Read-only NextGen `df -h`, `wsl --status`, Windows networking mode and current listeners.
2. Stage release and verify exact SHA receipts.
3. Local loopback browser QA of map/state selection, Washington records, and mobile layout.
4. Prove **Windows host / LAN** access through an approved non-production test port; avoid automatic wide-open Windows/Hyper-V firewall rules.
5. Review host uptime/reboot/recovery behavior and TLS certificate ownership.
6. Design a config preserving the other Evercraft services on the existing shared 443 hostname.
7. Controlled router cutover and independent GitHub public browser tests; rollback on any failure.
8. Only then mark NextGen primary public edge and consider freeing verified obsolete Penguin duplicate cache.

**No claims of NextGen production service, public migration, or restored external HTTPS are supported until those real receipts exist.**
