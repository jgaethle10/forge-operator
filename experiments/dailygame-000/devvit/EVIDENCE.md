# DAILYGAME-000 evidence ledger

## Canonical coordination

- Systemia intake: issue #2735.
- Working branch/PR: `systemia/dailygame-000`, draft PR #2736.
- Existing Kaidance/Systemia 300-second continuity is referenced, not duplicated. This app defines no scheduler, cron, recurring trigger, or alternate runtime.
- No Base44, TinyFish, DigitalOcean, payments, or paid dependency.

## Recovered design knowledge

- Aiden’s Lab #2386: actual interactive experiences must have exact owned routes, mobile checks, privacy boundaries, and separate source/public proof.
- Aiden’s Lab #2408: three-second first interaction, touch-first controls, deterministic instruments, reduced motion, keyboard focus, no scroll trap, and no performance claims without device evidence.
- Founders Arena: GitHub issue/code searches on 2026-12-05 found no verifiable source under `Founders Arena`, `founders-arena`, or related exact terms. No source was inferred or reused.

## Official platform baseline

- Devvit Web official React template inspected 2026-12-05, package version `0.15.4`.
- Architecture uses `devvit.json`, `@devvit/web/client`, `@devvit/web/server`, Hono, Vite, React, and Redis.
- Competition rules verified 2026-12-05: organizations/LLCs are eligible with an authorized individual representative, no purchase is required, the game must run as a Reddit Interactive Post, and submission requires an app listing, root README, public test subreddit and demo post.

## Local verification

Executed from `experiments/dailygame-000/devvit` on 2026-12-05 with Node `v24.22.3` and npm `11.19.1`:

```text
npm install
added 552 packages

npm run verify
tests 5 · pass 5 · fail 0
TypeScript build: PASS
ESLint: PASS
Devvit/Vite build: PASS (581ms)
```

The test suite covers 730 consecutive deterministic/solvable UTC puzzles, exhaustive optimum agreement, malformed selections, score bounds, consecutive-day streaks, same-day idempotency, and streak reset after a gap. This is source/build evidence only; it is not a substitute for authenticated Reddit playtesting or physical phone interaction.

## Authenticated gates

- Devpost Join Hackathon registration and entrant declarations.
- Reddit/Devvit account connection and CLI login.
- Unique app-name creation/upload receipt.
- Public subreddit install and actual Reddit playtest on desktop/mobile viewport.
- App listing and public demo-post URLs.
- Final Devpost submission and receipt.
