# Civic Grid — DAILYGAME-000

Civic Grid is Evercraft LLC’s original daily civilization puzzle for Reddit’s Game of the Day Hackathon. The initial local HTML proof remains in this directory for historical comparison. The competition implementation is the official Devvit Web app in [`devvit/`](./devvit/).

Current verified source state:

- Official Devvit Web 0.15.4 React/Hono client-server architecture.
- Server-authoritative UTC puzzle generation and server-side plan validation.
- Exhaustive optimum across all 56 three-project combinations.
- Redis daily result, streak, lifetime and community persistence.
- Mobile-first two-column project board, keyboard focus and reduced-motion behavior.
- Spoiler-free Reddit comment share grid.
- Five automated tests, 730-day deterministic/solvability sweep, TypeScript, ESLint and Devvit/Vite build passing locally.

Still requires authenticated receipts: Devpost registration, Reddit/Devvit CLI login, app upload, public test-subreddit post, actual Reddit desktop/mobile playtest and final Devpost submission. No scheduler was added; the existing Kaidance/Systemia heartbeat remains the continuity path.
