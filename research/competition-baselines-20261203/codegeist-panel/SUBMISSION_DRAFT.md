# Codegeist 2026 private submission draft

**Status:** Live development-tenant behavior verified; final source redeploy and founder review remain. Not approved for public distribution or submission.

**Deadline:** December 22, 2026 at 12:00 p.m. Pacific.

## Project

**Name:** Evercraft Evidence Review

**Category:** Apps for Software Teams

**Bonus prizes:** None claimed. The current app does not use a Rovo agent, expose an Atlassian MCP server, integrate with Teamwork Graph, or have a Marketplace listing.

## Short description

Evercraft Evidence Review is a read-only Jira issue panel that recursively traces visible blockers and subtasks so software teams can find transitive unfinished work, dependency cycles, access gaps, and incomplete reviews before a decision.

## Project description

Release and readiness reviews often stop at the current Jira issue or its first layer of links. That makes it easy to miss an unfinished dependency several levels upstream, a cycle that prevents a clean resolution, or a relationship the reviewer cannot access.

Evercraft Evidence Review adds a focused Forge UI Kit panel to a Jira issue. On demand, it follows the issue's visible default `is blocked by` relationships and subtasks, reads each item with the current user's Jira permissions, and returns a bounded review. It distinguishes unresolved work, dependency cycles, inaccessible or malformed data, traversal limits, a completed issue with no visible blockers, and an open issue with no visible blockers.

The app is deliberately honest about what it knows. Unknown relationships and exhausted budgets fail closed instead of producing a false green result. Every result states that restricted links may be invisible, the snapshot can become stale, and the review is not release approval.

The implementation runs on Atlassian Forge and integrates directly with Jira through `@forge/bridge` `requestJira`. It has no backend resolver, write scope, storage, scheduled trigger, external API, or data export. This keeps the experience fast, permission-aware, and inexpensive while putting useful context directly where software teams already make decisions.

## Main technology requirement

Evidence Review is a Forge application using the `jira:issuePanel` module and modern UI Kit. It integrates with Jira's issue context and REST API. `view.getContext()` identifies the active Jira issue, and `requestJira()` reads status, issue links, and subtasks as the current user under the declared `read:jira-work` scope.

## What was built during the submission period

The Codegeist work is a new isolated prototype: the Jira issue panel, bounded graph traversal, fail-closed validation, adversarial synthetic tests, development Forge registration and deployment, Jira installation, live synthetic-issue validation plan, competition testing instructions, and demo plan. Earlier Evercraft systems are not part of the submitted app and are not required to run it.

## Judge installation

**Installation link:** `[PENDING — create the Forge sharing link only after live validation and founder approval]`

**App ID:** `[PENDING — copy from the authenticated Developer Console; do not place it in source code]`

### Verified development fixture

The dedicated Jira development tenant contains the isolated **Evidence Review Lab** (`ERL`) space and exposes **Ask Rovo**, consistent with the organizer-provisioned Rovo-enabled environment.

- `ERL-1` — Release review — synthetic Evidence Review test — **In Progress**
- `ERL-2` — Build package — synthetic dependency — **Done**
- `ERL-3` — Security check — synthetic transitive blocker — **To Do**
- Relationships: `ERL-3 blocks ERL-2`; `ERL-2 blocks ERL-1`

The installed development 2.0.0 panel read all three issues and returned **Blockers found / ERL-3**. Moving ERL-3 to Done changed the result to **Open; no visible blockers** with three issue reads. Restoring ERL-3 to To Do restored the blocked result. No app runtime failure was observed. A deployed-source Forge warning about the deprecated `Heading as` prop is already corrected in the pending source with `Heading size="medium"`.

### Primary test path

1. Open the approved Forge installation link and install the app into a Jira Cloud test site. Approve only the requested `read:jira-work` scope.
2. Confirm the tester can edit the target issue; Jira exposes issue-panel controls only to users with edit permission.
3. In a test project, create three synthetic issues (or use the verified ERL fixture):
   - `Release review — synthetic Evidence Review test` — status **In Progress**.
   - `Build package — synthetic dependency` — status **Done**.
   - `Security check — synthetic transitive blocker` — status **To Do**.
4. Configure `Build package` to block `Release review`, then configure `Security check` to block `Build package`.
5. Open `Release review`, add/open the **Evidence Review** issue panel, and select **Run evidence review**.
6. Expected result: **BLOCKED**; the panel names `Security check`'s issue key as an unresolved transitive dependency and shows the issue-read and relationship counts.
7. Move `Security check` to **Done**, return to `Release review`, and select **Review again**.
8. Expected result: **OPEN — No visible blockers found** because the root issue remains open. The panel must still warn that the result is not release approval and may omit restricted links.

### Optional adversarial checks

- Add a circular blocker chain and verify the panel reports a dependency cycle.
- Review as a user who cannot browse one linked issue and verify the result is incomplete or unavailable, not clear.
- Add a non-default or custom inward relationship and verify the review fails closed as incomplete.

### Configuration notes

- No external account, API key, resolver, storage, webhook, or data seed is required.
- The app does not write to Jira.
- Use synthetic Jira issues only; do not enter customer or production data.

## Demonstration video plan — target 3:45

The final video must be under five minutes, publicly viewable on YouTube, and approved before publication.

1. **0:00–0:20 — Problem and audience.** Show the Jira issue and say: software teams can miss blockers several links away; Evidence Review surfaces the visible dependency path without changing Jira.
2. **0:20–0:45 — Product in context.** Open the Evidence Review issue panel. Point out that it is read-only and runs with the current user's permissions.
3. **0:45–1:35 — Transitive blocker.** Run the review on the three-issue synthetic chain. Show the BLOCKED state, unresolved issue key, traversal counts, and timestamp.
4. **1:35–2:15 — State transition.** Mark the deepest dependency Done, rerun, and show the OPEN / no-visible-blockers result. Emphasize that open is not release approval.
5. **2:15–2:55 — Honest uncertainty.** Demonstrate one cycle or inaccessible relationship and show that the app reports the uncertainty instead of producing a false clear result.
6. **2:55–3:25 — Implementation.** Briefly show the Forge issue-panel placement, current-user Jira reads, `read:jira-work` scope, and zero-write/no-storage architecture.
7. **3:25–3:45 — Impact.** Close with the audience, saved review effort, and why fail-closed dependency context helps teams ship with confidence.

## Evidence to capture before approval

- [Verified] Dedicated development-site URL, Rovo availability, and isolated ERL test space.
- [Verified] Installed application name and development version 2.0.0.
- [Pending final recording] Panel on blocked and clear synthetic test states.
- [Verified] Synthetic issue keys and exact relationship/status setup.
- [Verified] Browser diagnostics; no app runtime failure, with the pending source already correcting the Forge Heading deprecation warning.
- Fresh `npm test` and `forge lint` output after the final source change.
- Development deploy/install version after the final source change.
- Forge sharing URL tested in an independent test site or judge-equivalent account.
- App ID copied from Developer Console.
- Final public YouTube URL and duration.
- Completed Devpost required-field checklist.

## Submission checklist from organizer email

- Forge app integrates with Jira.
- Public YouTube demonstration is under five minutes and shows the working app.
- Judge installation link works and includes every configuration/testing step.
- App ID is included.
- Description explains features and the Forge/Jira technology requirement.
- Apps for Software Teams category is selected; no unsupported bonus prize is selected.
- New work during the submission period is explained.
- Required project start date, Forge feedback, AI-tools questions, survey questions, eligibility checkboxes, and any teammate invitations are complete.

Do not click Devpost **Submit**, publish the video, or distribute the installation link until the founder explicitly approves those actions.
