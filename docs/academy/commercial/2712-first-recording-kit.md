# Build with What You Have | first recording kit
Systemia intake #2712. Source-only candidate pending canonical admission. No modification to #2695, #1873, runtime, learner accounts, commerce, or scheduler. Adult introductory course; no commercial contribution required. Price hypothesis $29 for six modules, not an active sale.

## Free preview (5 minutes)
Record one clean local window, not your live company terminal or private dashboards. Disable notifications and hide account names, paths, keys, customer data and private mission details. Use the fictional CSV exercise below. The actual recording is not yet produced.

| Time | Screen | Narration cue |
|---|---|---|
| 0:00–0:30 | Founder on camera or voice over a clean desktop | "People keep asking how I build with AI. The interesting part isn't what it tells me. It's what I can actually make work with the equipment I already have." |
| 0:30–1:15 | Blank practice folder, three fictional items | "Here's a tiny problem: I want to know which items are ready without reading the whole list every time." |
| 1:15–2:15 | Prompt and generated validator; review it | "I ask for a local script, no network, and a clear failure if the data doesn't make sense. Then I check what it wrote." |
| 2:15–3:20 | Run invalid fixture, then correct the fictional status and rerun | "It stopped. Good. We don't want a confident answer from broken information. Now we correct the input and run it again." |
| 3:20–4:20 | Show actual terminal output | "The AI helped me make the tool. My computer is running it. That's an important difference. I can keep the file and run it again." |
| 4:20–5:00 | One blank mission worksheet | "Pick one repetitive problem you have. Write what goes in, what comes out, and how you know it worked. That's where we start." |

Use own voice and accurate cost disclosures: existing hardware and internet, any subscription, electricity, time, optional paid services; no promise of equivalent results or income. Do not invent footage, testimonials or customer outcomes.

## Paid module 1 | 10-minute recording
Outcome: learner writes a resource budget and runs or reviews one bounded workflow. Phone viewers can complete the planning worksheet without installing anything; desktop execution requires an existing Python 3 installation. No sign-up, purchase, external connection, or production credentials needed for practice.

- 0:00–1:00: what a system is (input, decision, output, evidence).
- 1:00–2:30: inventory device, operating system, available storage, connectivity and time. Do not buy equipment for the exercise.
- 2:30–4:00: write a small mission and set boundaries.
- 4:00–6:30: inspect and run the script on fictional input.
- 6:30–8:00: show invalid and corrected input; review expected results.
- 8:00–9:00: note cost categories and limitations; save files locally.
- 9:00–10:00: learner worksheet and self-check.

### Copyable AI request
Write a Python 3 standard-library-only CSV validator. The file has exactly item,status headers, a nonempty item, and status ready or review. Reject empty or malformed data with a nonzero exit; print the total, ready and review counts only on valid input. Do not access the network, modify input, install packages or read unrelated files. Explain each section and provide a negative test.

### Exercise
Make a new empty practice folder. Save the following as check.py. Review all lines before running. Do not use company or customer data.

~~~python
import csv
import sys
from pathlib import Path

p = Path(sys.argv[1])
with p.open(newline='', encoding='utf-8') as f:
    reader = csv.DictReader(f)
    if reader.fieldnames != ['item', 'status']:
        raise SystemExit('HOLD: expected item,status headers')
    rows = list(reader)
if not rows or any(set(row) != {'item', 'status'} or not isinstance(row['item'], str) or not row['item'].strip() or row['status'] not in {'ready', 'review'} for row in rows):
    raise SystemExit('HOLD: invalid or empty rows')
ready = sum(row['status'] == 'ready' for row in rows)
print(f'PASS: {len(rows)} items; {ready} ready; {len(rows)-ready} review')
~~~

Save as practice.csv:

~~~csv
item,status
Demo A,ready
Demo B,review
Demo C,typo
~~~

Run python3 check.py practice.csv (Windows installations may use py instead). Expected HOLD and exit 1. Change typo to ready and rerun. Expected PASS: 3 items; 2 ready; 1 review. Empty data or extra columns must HOLD. This small example intentionally does not cover all possible CSV parsing/IO errors; it is not a production validator.

Local isolated authoring test, Dec 1 Pacific: invalid status HOLD; corrected input PASS 3/2/1; empty file HOLD; extra column HOLD. Four cases observed in authoring sandbox, not NextGen, CI, learner device, or production evidence.

### Learner worksheet
- Device and available time:
- Existing recurring costs vs additional costs:
- One problem and fictional or own non-sensitive input:
- Desired output:
- Things the tool must never do:
- A valid test:
- An invalid test:
- Actual observation and correction:
- Next independent practice idea:

Self-check: learner can explain where the tool runs, why invalid data stops, what costs are excluded, and show a test receipt or describe the expected result. Completion is not an operator credential or proof of work readiness.

## Curriculum-to-mission boundary
Future approved adult paid missions may reuse the same input/decision/output/evidence pattern, starting with bounded public-source verification or mobile QA through existing Mission Exchange and #2695. Separate explicit opt-in and lawful compensation, defined scope, mentor review, no purchase prerequisite; never treat learning exercises as unpaid customer fulfillment. Any compute contribution requires existing device authorization and separate informed, revocable consent, isolated workloads, resource/energy limits and no access to personal data. No enrollment or dispatch here.

## Release checklist
Canonical Systemia admission and dedup receipt; founder recording approval; real audio/captions/transcript; sanitized evidence; device playback; shared curriculum alignment; verified existing payment/fulfillment and refund terms; founder-approved public preview with opt-in demand measurement. No outbound contact under standing suspension. No new app or scheduler. Keep FindMyPart P0.
