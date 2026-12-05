# Build with What You Have | production and commerce packet
Refs #2712, #2713, #2695, #1873, #2661, #2232. Source candidate; private admission, media, sale and delivery not verified. Existing module 1 and free preview remain canonical in 2712-first-recording-kit.md. No new app, course engine, checkout, scheduler, device fleet or worker enrollment.

## Proposed customer-facing offer (draft, not published)
**Build with What You Have**
Learn how to turn AI conversations into small, useful systems you can run, test and improve on your own equipment. Six short lessons, practical worksheets and an independent mini-project. Beginner-friendly; no programming background required to follow the explanations. Running the local exercises requires an existing Python 3 environment and, for optional version-control practice, Git. Phone learners can follow along and complete paper/text exercises. No additional paid service required for the supplied offline exercises. $29 one-time proposed, no subscription, not yet available for purchase. No income guarantee, professional credential, job offer or hardware contribution requirement.

## Recording production cards
Use clean fictional data and existing first-lesson CSV checker. Show real results as observed; record errors rather than staging fake terminal output. Keep each clip 8–12 minutes. Export actual captions/transcript after recording; do not label narration cues as recorded footage.

### 2 | Give an idea a job
0–2 min: explain a vague request versus a bounded mission. Narration: "Make this better is an idea. Tell me which items are ready, and stop if the list is invalid, is a job."
2–5 min: write a one-page mission on screen using the same fictional CSV: input, output, constraints, authority, expected tests.
5–8 min: deliberately omit the invalid-data rule, explain the ambiguity, then add it. Compare against the first module's observed checker output.
8–10 min: learner writes a mission for their own non-sensitive task.
Worksheet: purpose / source / desired output / excluded actions / valid case / invalid case / evidence / person who approves.
Assessment: can a second reader tell whether the mission succeeded? Pass only when both positive and negative cases are specified.

### 3 | Don't take the answer on faith
0–2 min: narration: "AI can write a convincing answer that is wrong. A test is how we separate the answer from the result."
2–5 min: inspect the existing checker line by line; identify input handling, required columns, permitted status and final count.
5–8 min: execute the valid file and the invalid status file, then an extra-column case. Compare actual exit status and output against a written expectation.
8–10 min: discuss what wasn't tested, including malformed quoting and file access errors. Learner writes one additional negative case.
Assessment: exact expected vs actual output, failure explanation and uncertainty. No claim of production readiness.

### 4 | Make it repeatable
0–2 min: narration: "If I have to remember the conversation to do it again, I haven't finished building the tool."
2–5 min: put the same checker, fictional input and instructions in one local practice folder. Make a backup before edits.
5–8 min: run the documented command again in that folder. If Git already exists, demonstrate git init, git add on named practice files, git commit using a configured local identity, and git log; otherwise use dated local copies. Do not alter global settings or push to a remote.
8–10 min: learner writes a README with prerequisites, command, expected output and recovery instructions.
Assessment: independent rerun using instructions, or peer review of them. Capture actual result, not just existence of files.

### 5 | Teach two systems to communicate
0–2 min: narration: "One tool can count the items. Another can make a report. Neither should have to guess what the other did."
2–5 min: on a whiteboard/text file define a fictional receipt: mission ID, input reference, result PASS/HOLD, counts only on PASS, timestamp and next action. No secret or personal data.
5–8 min: walk two examples through the handoff: valid result goes to review; invalid result stops. Repeat the same mission ID and demonstrate why a reviewer must not count it twice. This is a paper contract exercise, not a live integration.
8–10 min: show a sanitized, approved high-level explanation of the founder's actual Systemia/Kaidance architecture if evidence is available; otherwise keep it conceptual and label it as such.
Assessment: learner explains failure, duplicate protection and authority. No access to Evercraft systems.

### 6 | Ship a tiny useful system
0–2 min: narration: "Start with a problem you can actually finish, not the whole company you want to build."
2–5 min: choose a personal checklist, book list or fictional inventory; write scope and acceptance criteria.
5–8 min: run or manually simulate a useful workflow, compare expected versus observed results and document one failure.
8–10 min: prepare a handoff: artifact, instructions, limitations, cost categories, next improvement. Learner can keep their work privately; no submission required.
Assessment: independent usefulness, reproducibility, honest evidence, clear limitations. No commercial work or job entitlement.

## Shared completion record (private learner worksheet, not a credential)
Lesson ID / learner-owned artifact reference / expected result / observed result or clearly labelled simulation / error and correction / limitations / self-check. Do not require upload or identity. Reuse shared Infinite Classroom/University rubric only after owner review; never issue operator privileges from completion.

## Distribution and economic order
Read canonical systemia/payments/README.md: Evercraft Payments owns product identity, order, amount, customer confirmation, settlement receipt, entitlement, fulfillment and refund events; Raven Nexus is provider boundary; Stripe is settlement adapter. #2661 already has a digital-goods pilot. Route this course through that lane, not a new commerce implementation. Do not reuse a same-price link, create a live payment link, or infer readiness from configuration.
- Proposed offer reference (not registered): academy-build-with-what-you-have-v1; USD 2900 minor units, one-time; course edition v1; entitlement to six recorded lessons and accompanying practice materials. Canonical Payments must assign/verify exact identity.
- Fulfillment candidate: immutable versioned manifest of six real videos, caption/transcript files, worksheet and exercise sources; digests for all; access controlled using existing entitlement and delivery mechanism. No fake paths or hashes.
- Before sales: real approved videos exist; independent checkout preflight matches exact offer and amount; test settlement receipt binds entitlement; duplicate receipt cannot duplicate delivery; wrong SKU, amount or unpaid state denied; refund/access behavior follows disclosed approved terms; buyer can access on mobile and receive support. Test data separate from real buyers.
- Cost and pricing decision: record gross receipt minus payment fees, refunds, delivery and support costs. $29 is a price hypothesis only. Ten actual purchases would gross $290 before costs; no forecast or demand claim.
- Acquisition: one approved founder-native free preview with optional interest response via existing approved inbound channel. Harbor #2348 review and publication receipt required. No automated outreach, mailing, fake scarcity or unsolicited enrollment.
- Optional apprenticeship: #2695 owns practice missions, existing Mission Exchange owns separately agreed compensated adult work. Purchase never required for work; no unpaid customer tasks or device contribution. Compute opt-in stays separate with revocable consent and isolation. Minors excluded from commercial pilot.

## Ready-to-record sequence
Founder records the free preview and module 1 first in one sanitized session. Review actual recording, audio, captions and factual claims before publishing free preview. Use observed interest to decide whether to record modules 2–6; do not accept paid orders before complete delivery is verified. No discretionary spend. Existing FindMyPart P0 and paid fulfillment priorities remain intact.
