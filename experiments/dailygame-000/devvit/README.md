# Civic Grid

Civic Grid is a bite-sized daily civilization puzzle built for Reddit with the official Devvit Web SDK. Every player receives the same server-authoritative UTC challenge: choose exactly three of eight civic projects, stay under budget, meet minimum power and water targets, and serve as many people as possible.

## How to play

1. Open the daily Civic Grid post and tap **Build today’s city**.
2. Select exactly three projects. Each project changes cost, power, water, and people served.
3. Commit a viable plan. The first viable plan becomes the player’s official result for that UTC day.
4. Compare the plan with the mathematically optimal plan, build a daily streak, and copy the compact result grid into the Reddit discussion.

## Daily and social loop

- The puzzle is deterministically generated from the server’s UTC date.
- The server exhaustively checks all 56 three-project combinations to establish the optimum.
- Redis stores each player’s official daily result, current/best streak, play count, and perfect-plan count across app updates.
- Redis also maintains daily community completion and perfect-plan totals.
- The result card produces a spoiler-free eight-cell share grid suitable for Reddit comments.

## Development

Requires Node.js 24 or newer.

```sh
npm install
npm run verify
npm run login
npm run dev
```

`npm run dev` invokes `devvit playtest` and requires an authenticated Reddit/Devvit account. Use a public test subreddit with fewer than 200 members for the competition demo post. Upload/playtest the private app; do not submit it for broad publishing review before the hackathon concludes.

## Architecture and privacy

- React client in the Reddit webview.
- Hono server endpoints in Devvit’s serverless runtime.
- `@devvit/web/server` supplies Reddit identity/context and Redis.
- The authoritative engine is shared by server and tests, but plans are validated and scored on the server.
- No ads, payments, external APIs, telemetry, location, private messages, or personal profile collection.
- All art and code in this app are original text/CSS/logic produced for Evercraft LLC during the competition period.

## Verification

`npm run verify` runs deterministic engine tests across 730 UTC puzzles, invalid-input tests, streak/idempotency tests, TypeScript project checks, ESLint, and the official Devvit/Vite build.

Mission: DAILYGAME-000 · GitHub issue #2735 · draft PR #2736.
