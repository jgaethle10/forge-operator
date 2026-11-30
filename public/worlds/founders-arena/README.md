# Founders Arena II public playtest v0.12

Static browser-only build. Eight civilizations, rule-based opponents, spectator mode, local saves, shared initial world seeds, terrain and diplomacy. No private inference or voice API clients, no external runtime, no new scheduler. The private sovereign edition remains separate. CSP connect-src 'none'.

Original Git blob: 739d6acbbfb01e26ea25d017524c10463abea3cd.

## Release gate
Target: https://worlds.systemiacommandcenters.com/worlds/founders-arena/

Follow docs/worlds/AAAR-FLIGHT-SAFARI-RELEASE.md using the existing owned Worlds vault. Review and accept this branch on main before promoting the accepted SHA through the existing release mechanism. Confirm the actual host and its pinned public root; do not change shared DNS, Caddy, edge leases or expose port 8788. Verify HTTP 200, HTML MIME and exact SHA256 of index.html on both local loopback and public HTTPS. Test real iPhone Safari and desktop Chrome: map tap, end turn, spectator, terrain, diplomacy, save/reload/load, export, same-seed share. Retain device and rollback evidence. Do not announce as live until verified.

Prior local mobile-emulated tests passed as reported in v0.12 release package; physical Safari, persistent storage and hosted route unverified. This branch is a source candidate only. No live model or Bella playback in public build.
