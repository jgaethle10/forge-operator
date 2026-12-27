# AIW NextGen origin: Systemia admission and LAN cutover boundary

**Scope**: American Infrastructure Watch's public-only, SHA-pinned static beta files are already verified on NextGen. The existing website URL remains unavailable from outside after the November 29 independent GitHub-runner probe timed out on public TCP 443. This lane implements an **owned static origin**, not a new public TLS edge or an automatic router migration.

## Readback Nov 29, 2026
- WSL2 Linux IP: `192.168.10.42`, default gateway `192.168.0.1`.
- Windows Wi-Fi IP in operator output: `192.168.88.4`, home router `192.168.88.1`.
- Existing Windows portproxy entry: **`192.168.88.6:22222 → 192.168.10.42:22222`**. Its listen IP differs from the latest Windows Wi-Fi IP, so the original SSH forwarding may be stale. **Do not overwrite or delete this unrelated mapping.**
- Linux listener `127.0.0.1:8787` and Windows listener `127.0.0.1:8787` are existing Fabric activity: **preserve port 8787**.
- Windows currently had no listener on TCP 80, 443, 8443 or 8896, but that does not prove router or firewall reachability.
- Windows firewall Domain profile reported enabled; Private/Public reported disabled. **Do not broaden or reset profiles**; any new inbound rule must be scoped to a verified host interface and target port.
- `iphlpsvc` was running.
- Windows → WSL loopback temporary preview `127.0.0.1:8896` returned HTTP 200 and the exact branded public HTML digest.

## Resident implementation
- `systemia/infrastructure-watch/aiw-nextgen-static-origin.mjs`: dependency-free, read-only HTTP origin. It validates all published SHA256SUMS/manifest fields, the actual federal-data counts and the approved branded HTML SHA **before binding**. Only eleven explicitly allowlisted public files, `/health`, and an exact `/infrastructure-watch/` path can be served. No private raw files, source repository contents, directory listing or public Caddy config are served. Public assets are hash-checked on each request; mutation fails closed.
- `systemia/infrastructure-watch/aiw-nextgen-static-origin.workflow.json`: explicitly review-gated resident mission.
- `systemia/core/resident-services.json`: opt-in `aiw-nextgen-static-origin` resident entry, disabled until an owner provides a pinned release path and private receipt directory in the **existing** Systemia Core supervisor environment.
- `--bind 127.0.0.1` is the default. Binding to `0.0.0.0` requires `--bind 0.0.0.0 --admit-wsl-nat-listener true` explicitly, and only exposes the WSL NAT interface at that point. A Windows LAN listener/portproxy remains separately gated.
- No new scheduler, hosting account, TLS authority, DNS change, router change, external publisher or Windows firewall mutation.

## Deployment gates
1. Obtain passing GitHub CI test receipts for both the regression suite and the actual pinned NextGen static-release replay.
2. Run a **transient** NextGen `--check` and loopback HTTP canary from a pinned source commit. Confirm Windows still reaches it and the precise live branded HTML digest is unchanged.
3. Inspect the **actual active** Windows IPv4 and compare it to any existing portproxy listeners. Reject conflicts rather than altering `22222` or other Evercraft ports.
4. Explicitly admit a LAN origin on TCP 8896 only after a readback, under Systemia; use a Windows portproxy bound to the verified NextGen Wi-Fi address and the currently assigned WSL2 IPv4, with any firewall permission scoped to the specific private-network clients. WSL2 NAT IP can change after restart; record a fail-closed refresh strategy rather than promising static portproxy continuity.
5. Verify that another LAN machine (Penguin or other authorized client) reaches the origin and can open the map. Windows loopback alone does **not** prove LAN ingress.
6. Document a separate shared-public-edge migration preserving the existing `fabric.systemiacommandcenters.com` services: Fabric, Home, Remote Operator, Worlds, and their upstream health/TLS. **Do not simply forward public WAN 443 to NextGen 8896.** That would bypass TLS and other routes.
7. Only after reviewing a prepared Caddy/TLS config and rollback, and independent outside-in public TLS + desktop/mobile browser QA, change any public ingress.

## Truth boundary
The AIW NextGen staged website is verified. The portproxy entry is **not** the AIW origin. No public NextGen listener, Windows LAN forward, router cutover or public site recovery is verified merely by merging this source.
