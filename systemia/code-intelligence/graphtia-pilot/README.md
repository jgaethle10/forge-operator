# Graphtia Explorer on NextGen: isolated evaluation

Status: **Linux package staged and checksum-verified on NextGen; not installed. Windows-host staging available, but not yet run.** This branch does not install Graphtia, index code, start services, grant MCP access, or modify production.

## Found compatibility blocker: Ubuntu 26.04

NextGen confirmed Ubuntu 26.04.1 LTS on WSL2 (x86-64, WSLg files present, ~935 GB free). The verified Linux .deb depends on `libllvm18 (= 1:18.1.3-1ubuntu1)`, while the official Ubuntu 26.04 library is `1:18.1.8-20ubuntu8`. The exact version constraint points to Ubuntu 24.04 (Noble) updates, not to the user's WSL2 release. The actual package install has not been simulated on NextGen; this is a verified mismatch between package metadata and the Ubuntu package catalog.

The .deb also includes a **767-line preinst script** and a 7-line postinst script. Their filenames and lengths were enumerated but their **contents were not inspected**. Do not install it, force dependencies, pull older-release APT repositories into NextGen, or execute maintainer scripts. Prefer the current native Windows x64 beta on the **Windows side of the same NextGen machine**.

Ubuntu package references: https://packages.ubuntu.com/resolute/libllvm18 and https://packages.ubuntu.com/noble-updates/libllvm18 .

### Windows-side staging without install

Run `nextgen-windows-stage.ps1 -Mode Probe` from Windows PowerShell to print a preflight. With permission, `-Mode Stage` downloads the vendor's exact version to `%LOCALAPPDATA%\\Evercraft\\Engineering\\GraphtiaPilot`, checks the published SHA-256 and reports the Authenticode signature status. The script never executes the EXE or grants app access. Review signature/publisher and installer prompts before separately deciding to install; a hash match alone does not establish trust.


## Why NextGen

NextGen has Windows + WSL2 and more working storage than Penguin. Pilot a local code-intelligence layer there; retain GitHub as canonical and Systemia/Kaidance as the authoritative orchestration/evidence systems. Graphtia is an optional read-only engineering aid, not a deployment platform or production dependency.

## Official package and version pin

- Official download landing page: https://graphtia.com/downloads
- Version observed: **0.1.101 Beta**, released November 15, 2026.
- Ubuntu x64 DEB: `graphtia-explorer_0.1.101-1_amd64.deb`
- Official displayed SHA-256: `25e40b62a582c9ac8b2e2ee838df6315f167025e4db9b7c080d53b3bf7d57a00`
- Windows x64 EXE: `Graphtia-Explorer-Setup-0.1.101-build-9e6eeb2dea1b6867.exe`
- Official displayed Windows SHA-256: `33aab5c061ea8a5f78d22d8d059f8d1504469ff4db96c39f7a2bfbc165c73199`

Vendor documentation may still refer to older private-Beta distribution; the current Downloads and FAQ pages explicitly offer the installer publicly. Verify release and hashes again before installation if the vendor updates the build.

## Run the environment probe, not the installer

From the NextGen Ubuntu/WSL2 shell in a clean *non-production* checkout of this branch:

```bash
bash systemia/code-intelligence/graphtia-pilot/nextgen-probe-and-stage.sh --probe
```

The probe reports Ubuntu/architecture, whether this shell appears to have WSLg or X11/Wayland, and disk space. **A GUI display marked available in an SSH session is not proof the desktop application will launch.** Determine whether NextGen's local Windows desktop can open it.

If the probe passes, run:

```bash
bash systemia/code-intelligence/graphtia-pilot/nextgen-probe-and-stage.sh --stage
```

Stage downloads the .deb from the vendor, matches the official SHA-256 and checks the architecture. It stops there. It does not invoke `apt`, `dpkg -i`, `sudo`, an installer, or an app. If the download changes or is withdrawn, stop and re-evaluate rather than overriding hash checks.

Before any manual Linux install, review package metadata and maintainer scripts with `dpkg-deb --ctrl-tarfile PACKAGE | tar -tvf -` and then inspect their content. A matching hash only means it matches the vendor's stated binary, not that the binary is audited or safe.

**For the confirmed Ubuntu 26.04 dependency mismatch:** Prefer the native Windows installer **on the NextGen Windows desktop**, downloaded from the official site and verified with `Get-FileHash -Algorithm SHA256` in PowerShell. The Windows app should index a separate Windows-local export of public source, not the live WSL production directory. The Linux staging script is not needed for the Windows path.

## Safe first indexed workspace

1. Prepare a separate disposable copy of a **public, non-sensitive** subset of the canonical GitHub repo, such as the Decision Lab demo code. Use a fixed commit; exclude `.env`, credentials, runtime SQLite databases, private customer records, incident evidence, and private operational state.
2. Use Explorer to register *only* that disposable folder. Do not point it to the WSL home directory or a whole production checkout. Free tier is currently limited to two registered local workspaces and 100,000 source lines each.
3. Complete indexing and record the indexed revision, missing/partial coverage, CPU/memory utilization, and whether edges point to actual source. Confirm incremental indexing by changing a disposable test file only.
4. Optional later: connect **one** read-only agent using the supported local stdio MCP path. Approve only the test workspace for one hour; inspect and revoke access. Do not auto-install agent configuration, grant persistent access, or turn on experimental recovery cache.
5. Compare results with Evercraft's existing static analysis and test evidence. Acceptance: accurate file relationships, auditable source ranges, meaningful related-test suggestions, and low overhead with no service interruptions.

## Explicit holds

- No production deployment or modifications to the Kaidance heartbeat.
- No new scheduler or resident service.
- No broad GitHub account authorization or indexing private data.
- No outbound automated messages, commerce actions, or changes to Systemia authority.
- **No claim that the app is installed or working** until a human on NextGen supplies a verified launch/index receipt.

Vendor references: https://graphtia.com/faq and https://graphtia.com/docs/integrations/universal-mcp .
