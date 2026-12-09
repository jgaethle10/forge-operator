#!/usr/bin/env bash
# Source-only proof: the real Lineage capability matches the exact same
# jq gate used by the existing public canary, and malformed/unsafe variants
# fail without quietly accepting boolean or missing authority contracts.
set -Eeuo pipefail
cd "$(dirname "$0")/../.."

SOURCE="public/chum/capabilities/lineage-founding-pilot-v1/capability.json"
FILTER="systemia/lineage/public-fabric-capability-gate.jq"
URL="https://fabric.systemiacommandcenters.com/capabilities/lineage-founding-pilot-v1"

jq -e --arg url "$URL" -f "$FILTER" "$SOURCE" >/dev/null

while IFS= read -r invalid; do
  if jq -c "$invalid" "$SOURCE" |
     jq -e --arg url "$URL" -f "$FILTER" >/dev/null 2>&1; then
    echo "PROOF=FAILED_UNSAFE_VARIANT_ACCEPTED" >&2
    exit 1
  fi
done <<'INVALID'
.authority_rule = true
.authority_rule = false
.authority_rule = null
del(.authority_rule)
.authority_rule = ["Checkout creation is not proof of payment"]
.authority_rule = "We accept payments automatically"
.entry_paid_offer.price_usd = 0
.commercial_state = "production_verified"
.machine_state = "autonomous_checkout"
.public_url = "https://example.com/"
INVALID

echo "LINEAGE_PUBLIC_CAPABILITY_JQ_GATE=PASS"
echo "BOOLEAN_AND_MISSING_AUTHORITY=REJECTED"
echo "SOURCE_CONTRACT_REGRESSION=PASS"
echo "EXTERNAL_RELEASE_PROBE=NOT_PERFORMED"
echo "PRODUCTION_CHANGED=FALSE"
