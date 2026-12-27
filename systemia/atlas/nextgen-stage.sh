#!/usr/bin/env bash
# Atlas NextGen pinned engineering handoff. NO production service modifications.
# Usage: bash systemia/atlas/nextgen-stage.sh --stage <full-40-char-git-sha>
# CI:    bash systemia/atlas/nextgen-stage.sh --verify-source <repository-directory>
set -Eeuo pipefail
umask 077

REPO="https://github.com/jgaethle10/forge-operator.git"
MODE="${1:-}"
INPUT="${2:-}"
TESTS=(
  "systemia/atlas/private-freight-ledger.test.mjs"
  "systemia/evercraft-home/atlas-private-http.test.mjs"
  "tests/systemia-atlas-rebuild.test.mjs"
  "tests/atlas-route-twin.test.mjs"
)

die() { printf 'ATLAS_NEXTGEN_HOLD=%s\n' "$*" >&2; exit 1; }

verify_source() {
  local source="$1" evidence="$2"
  test -f "$source/systemia/atlas/private-freight-ledger.mjs" || die "ledger_missing"
  test -f "$source/systemia/atlas/home-bridge.mjs" || die "home_bridge_missing"
  test -f "$source/public/apps/systemia-atlas/atlas-core.mjs" || die "cockpit_missing"
  test -f "$source/public/apps/route-twin/route-core.mjs" || die "route_twin_missing"
  test -f "$source/systemia/evercraft-home/server.mjs" || die "home_server_missing"

  command -v node >/dev/null || die "node_required"
  command -v git >/dev/null || die "git_required"
  local version
  version="$(node -p 'Number(process.versions.node.split(".")[0])')"
  [ "$version" -ge 20 ] || die "node_20_or_later_required"
  for file in \
    "systemia/atlas/private-freight-ledger.mjs" \
    "systemia/atlas/home-bridge.mjs" \
    "systemia/evercraft-home/server.mjs" \
    "systemia/evercraft-home/atlas-private-http.test.mjs"; do
    node --check "$source/$file"
  done

  mkdir -p "$evidence"
  # Synthetic test files and sessions only. No daemon or dispatch by this script.
  (
    cd "$source"
    node --test "${TESTS[@]}"
  ) > "$evidence/atlas-node-tests.log" 2>&1 || {
    tail -n 60 "$evidence/atlas-node-tests.log" >&2
    die "atlas_tests_failed"
  }

  node - "$source" "$evidence/atlas-contract-check.json" <<'NODE'
const fs=require('node:fs');
const path=require('node:path');
const source=process.argv[2], output=process.argv[3];
const home=fs.readFileSync(path.join(source,'systemia/evercraft-home/server.mjs'),'utf8');
const bridge=fs.readFileSync(path.join(source,'systemia/atlas/home-bridge.mjs'),'utf8');
const ledger=fs.readFileSync(path.join(source,'systemia/atlas/private-freight-ledger.mjs'),'utf8');
const assert=require('node:assert/strict');
assert.match(home,/EVERCRAFT_ATLAS_PRIVATE_ENABLED\s*\|\|\s*"false"/);
assert.match(home,/atlasPrivateEnabled\s*=\s*String/);
assert.match(home,/handleAtlasHomeRequest/);
assert.match(bridge,/atlasHomeOriginAllowed/);
assert.match(bridge,/atlas_session_required/);
assert.match(ledger,/atlas_explicit_tenant_grant_required/);
assert.match(ledger,/dispatch_authorized:false/);
fs.writeFileSync(output,JSON.stringify({
 schema:'evercraft.atlas.nextgen.source-contract-check.v1',
 atlas_enabled_by_default:false,
 carrier_verification_claimed:false,
 external_dispatch_authorized:false,
 private_api_requires_identity_and_passport:true,
 synthetic_regressions_included:true,
 new_scheduler_created:false,
 service_restarted:false,
 verified:true
},null,2)+'\n',{mode:0o600});
NODE
}

if [ "$MODE" = "--verify-source" ]; then
  test -d "$INPUT/.git" || die "source_not_git_checkout"
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  verify_source "$INPUT" "$TMP/evidence"
  printf 'ATLAS_NEXTGEN_SOURCE_TESTS=PASS\nATLAS_PRIVATE_ENABLED=FALSE\nNEW_SCHEDULERS=0\nPRODUCTION_MODIFIED=FALSE\n'
  exit 0
fi

[ "$MODE" = "--stage" ] || die "usage_--stage_full_SHA_or_--verify-source_path"
[[ "$INPUT" =~ ^[0-9a-f]{40}$ ]] || die "full_40_character_lowercase_sha_required"
PIN="$INPUT"
ROOT="${ATLAS_NEXTGEN_ENGINEERING_ROOT:-$HOME/.local/share/evercraft/storage/engineering}"
test -n "${HOME:-}" || die "home_missing"
command -v git >/dev/null || die "git_required"
command -v node >/dev/null || die "node_required"
test ! -L "$ROOT" || die "engineering_root_symlink_denied"
# The existing engineering root is not deleted, chmodded, moved or overwritten.
mkdir -p "$ROOT"
test -d "$ROOT" || die "engineering_root_not_directory"
test -w "$ROOT" || die "engineering_root_not_writable"

STAGE="$(mktemp -d "$ROOT/atlas-nextgen.XXXXXXXX")"
SOURCE="$STAGE/source"
EVIDENCE="$STAGE/evidence"
mkdir -m 0700 "$SOURCE" "$EVIDENCE"

# Never execute an unpinned branch head or modify an existing checkout.
git -C "$SOURCE" init -q
git -C "$SOURCE" fetch -q --depth=1 --filter=blob:none --no-tags "$REPO" "$PIN"
git -C "$SOURCE" checkout -q --detach FETCH_HEAD
ACTUAL="$(git -C "$SOURCE" rev-parse HEAD)"
[ "$ACTUAL" = "$PIN" ] || die "revision_mismatch"

verify_source "$SOURCE" "$EVIDENCE"

# Persist proof outside Git working tree. No token, password, freight data
# or environment values are written to this receipt.
ATLAS_STAGE_DIR="$STAGE" ATLAS_SOURCE_DIR="$SOURCE" ATLAS_PIN="$PIN" \
ATLAS_EVIDENCE_DIR="$EVIDENCE" node <<'NODE'
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const dir=process.env.ATLAS_EVIDENCE_DIR;
const hash=file=>'sha256:'+createHash('sha256').update(fs.readFileSync(path.join(dir,file))).digest('hex');
const receipt={
 schema:'evercraft.atlas.nextgen.stage-receipt.v1',
 created_at:new Date().toISOString(),
 git_commit:process.env.ATLAS_PIN,
 source_directory:process.env.ATLAS_SOURCE_DIR,
 stage_directory:process.env.ATLAS_STAGE_DIR,
 evidence:{
  node_tests:'atlas-node-tests.log',
  node_tests_sha256:hash('atlas-node-tests.log'),
  source_contract:'atlas-contract-check.json',
  source_contract_sha256:hash('atlas-contract-check.json')
 },
 synthetic_validation:'passed',
 private_api_enabled:false,
 production_modified:false,
 customer_data_imported:false,
 outbound_messages_sent:false,
 services_started:false,
 services_restarted:false,
 new_schedulers:0,
 kaidance_heartbeat_changed:false,
 environment:'nextgen_candidate_unverified_hostname'
};
fs.writeFileSync(path.join(dir,'stage-receipt.json'),JSON.stringify(receipt,null,2)+'\n',{mode:0o600});
NODE

printf 'ATLAS_NEXTGEN_STAGE=PASS\n'
printf 'STAGED_SOURCE=%s\n' "$SOURCE"
printf 'ATLAS_RECEIPT=%s\n' "$EVIDENCE/stage-receipt.json"
printf 'PINNED_COMMIT=%s\n' "$PIN"
printf 'ATLAS_PRIVATE_ENABLED=FALSE\n'
printf 'PRODUCTION_MODIFIED=FALSE\n'
printf 'SERVICES_STARTED=FALSE\n'
printf 'NEW_SCHEDULERS=0\n'
