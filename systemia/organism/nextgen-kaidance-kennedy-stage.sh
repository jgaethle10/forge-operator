#!/usr/bin/env bash
# NextGen WSL2: isolated, Git-pinned Kaidance + Kennedy + AliEV staging.
# No production mutations, new scheduler, service restart, customer data or outreach.
set -Eeuo pipefail
umask 077

REPO="https://github.com/jgaethle10/forge-operator.git"
KAIDANCE_PIN="6452aee40d39f51f6f33664e93552b26af528ab2"
KENNEDY_PIN="b1a287cf7f6420a0b9bb3547eacba2e41e6df675"
ROOT="$HOME/.local/share/evercraft/storage/engineering"
for c in git node python3 pdfinfo pdftoppm; do
  command -v "$c" >/dev/null || { echo "HOLD_MISSING_COMMAND=$c"; exit 2; }
done
mkdir -p "$ROOT"
RUN="$(mktemp -d "$ROOT/kaidance-kennedy-stage.XXXXXXXX")"
BRIDGE="$RUN/kaidance"
KSS="$RUN/kennedy"
OUT="$RUN/evidence"
mkdir -p "$OUT/kennedy" "$OUT/heartbeat" "$OUT/opportunities"

fetch_pinned(){
  local dir="$1" pin="$2"
  mkdir -p "$dir"
  git -C "$dir" init -q
  timeout 240s git -C "$dir" fetch --depth=1 --no-tags "$REPO" "$pin"
  git -C "$dir" checkout -q --detach FETCH_HEAD
  test "$(git -C "$dir" rev-parse HEAD)" = "$pin"
  test -z "$(git -C "$dir" status --porcelain)"
}

echo "=== NEXTGEN HARDWARE READBACK ==="
uname -srm
node --version
python3 --version
df -h "$HOME" | tail -1
if command -v systemctl >/dev/null; then
  systemctl --user show evercraft-systemia-core.service \
    -p ActiveState -p SubState --no-pager 2>/dev/null || true
fi
echo "=== ISOLATED PINNED SOURCE ==="
fetch_pinned "$BRIDGE" "$KAIDANCE_PIN"
fetch_pinned "$KSS" "$KENNEDY_PIN"

echo "=== KAIDANCE REVIEW-ONLY REGRESSION TESTS ==="
(
 cd "$BRIDGE"
 node --test \
  tests/kaidance-kennedy-quality-review.test.mjs \
  tests/kaidance-global-opportunity-scout.test.mjs \
  tests/kaidance-company-heartbeat.test.mjs \
  tests/kaidance-next-action.test.mjs
)

echo "=== KENNEDY SYNTHETIC SOURCE AND RENDER TESTS ==="
(
 cd "$KSS"
 python3 -m unittest discover -s products/kennedy-space-station -p 'test_*.py'
 python3 products/kennedy-space-station/generate_private_review_proof.py \
   --output-dir "$OUT/kennedy"
 pdftoppm -f 1 -l 2 -r 72 \
   "$OUT/kennedy/kennedy-private-review-synthetic.pdf" \
   "$OUT/kennedy/qa"
 python3 products/kennedy-space-station/verify_rendered_sheets.py \
   "$OUT/kennedy"
 mv "$OUT/kennedy/render-qa-receipt.json" \
    "$OUT/kennedy/private-review-render-qa-receipt.json"
 python3 products/kennedy-space-station/emit_kaidance_quality_receipt.py \
   --input-dir "$OUT/kennedy" \
   --out-file "$OUT/kennedy/kaidance-kennedy-quality.json"
 pdftoppm -f 1 -l 2 -r 72 -png \
   "$OUT/kennedy/kennedy-private-review-synthetic.pdf" \
   "$OUT/kennedy/page" >/dev/null 2>&1
 # Remove only the two temporary PPMs generated inside this run's private evidence directory.
 rm "$OUT/kennedy/qa-1.ppm" "$OUT/kennedy/qa-2.ppm"
)

echo "=== VERIFY REAL PRODUCER RECEIPT IN KAIDANCE COMPANY QUEUE ==="
export KAIDANCE_STAGE_REPO="$BRIDGE"
export KAIDANCE_STAGE_DIR="$OUT/heartbeat"
export KENNEDY_STAGE_RECEIPT="$OUT/kennedy/kaidance-kennedy-quality.json"
node --input-type=module <<'NODE'
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.env.KAIDANCE_STAGE_REPO;
const {runCompanyHeartbeat}=await import(
 pathToFileURL(path.join(root,'systemia/organism/kaidance-company-heartbeat-runner.mjs')).href);
const receipt=JSON.parse(fs.readFileSync(process.env.KENNEDY_STAGE_RECEIPT,'utf8'));
const output=runCompanyHeartbeat({root,outDir:process.env.KAIDANCE_STAGE_DIR,
 now:new Date(),kennedyQualityReceipt:receipt});
if(output.duplicate)throw Error('unexpected_stage_duplicate');
const k=output.report?.kennedy_quality;
const candidate=output.queue?.candidates?.find(x=>x.work_key==='kennedy:visual-quality-readback');
if(k?.status!=='verified_review_receipt'||!candidate||
   candidate.execution_authorized!==false||
   candidate.production_release_authorized!==false||
   output.report.advancement.autonomous_development_workers_launched!==0)
 throw Error('kennedy_heartbeat_review_contract_failed');
console.log(JSON.stringify({kennnedy_quality_status:k.status,
 next_review_action:candidate.action,source_commit:k.source_commit,
 qa_receipt_verified:true,real_site_ready:false,
 autonomous_engineering_launched:false,production_changed:false}));
NODE

echo "=== PUBLIC GLOBAL OPPORTUNITY SCOUT (REVIEW ONLY) ==="
# This is the existing World Bank official-source adapter, NOT universal coverage.
(
 cd "$BRIDGE"
 node systemia/organism/kaidance-global-opportunity-scout.mjs \
   --out "$OUT/opportunities" ||
   echo "HOLD_GLOBAL_SOURCE: Source unavailable; existing service untouched."
)

printf '\n=== STAGED, NOT DEPLOYED ===\n'
echo "EVIDENCE_DIR=$OUT"
echo "KAIDANCE_SOURCE_PIN=$KAIDANCE_PIN"
echo "KENNEDY_SOURCE_PIN=$KENNEDY_PIN"
echo "PRODUCTION_CHANGED=FALSE"
echo "SERVICES_RESTARTED=FALSE"
echo "SECOND_SCHEDULER_CREATED=FALSE"
echo "EXTERNAL_CONTACTS=0"
echo "RELEASE_STATUS=HOLD_UNMERGED_PR_AND_PRIVATE_RESIDENT_ACK"
