#!/usr/bin/env bash
# YTP preflight: read-only domain and local candidate verification.
# Requires curl, git, node; writes no secrets and performs no DNS or hosting changes.
set -Eeuo pipefail
umask 077
domain="${YTP_DOMAIN:-yakimataxpros.com}"
case "$domain" in yakimataxpros.com|www.yakimataxpros.com) ;; *) echo "HOLD: unexpected domain" >&2; exit 2;; esac
repo="${1:-$HOME/.local/share/evercraft/forge-operator}"
out="${2:-$HOME/.local/state/evercraft/ytp-preflight/$(date -u +%Y%m%dT%H%M%SZ)}"
mkdir -p "$out"; chmod 700 "$out"
report="$out/report.txt"
{
  echo "=== YTP RELEASE PREFLIGHT / READ ONLY ==="
  echo "UTC=$(date -u +%FT%TZ)"
  echo "DOMAIN=$domain"
  echo "REPO=$repo"
  if [ -d "$repo/.git" ]; then
    echo "GIT_HEAD=$(git -C "$repo" rev-parse HEAD)"
    echo "GIT_BRANCH=$(git -C "$repo" branch --show-current)"
    git -C "$repo" status --porcelain --untracked-files=no | sed -n '1,20p'
  else
    echo "REPO_UNAVAILABLE"
  fi
  echo
  echo "=== HTTPS RESPONSE / NO BODY ==="
  for host in "$domain" "www.yakimataxpros.com"; do
    echo "HOST=$host"
    curl --proto '=https' --max-redirs 0 --connect-timeout 7 --max-time 12 \
      --silent --show-error --output /dev/null \
      --write-out 'http_code=%{http_code} remote_ip=%{remote_ip} redirect=%{redirect_url} ssl_verify=%{ssl_verify_result}\n' \
      "https://$host/" || echo "FETCH_UNAVAILABLE"
  done
  echo
  echo "=== LOCAL STAGED ARTIFACTS ==="
  for f in public/ytp/index.html public/ytp-preview/index.html tests/ytp-referral-decision.test.mjs tests/ytp-static-pages.test.mjs; do
    if [ -f "$repo/$f" ]; then
      printf 'PRESENT %s ' "$f"; sha256sum "$repo/$f" | cut -d' ' -f1
    else
      echo "MISSING $f"
    fi
  done
  if command -v node >/dev/null 2>&1 && [ -f "$repo/tests/ytp-referral-decision.test.mjs" ]; then
    echo
    echo "=== NODE TESTS ==="
    (cd "$repo" && node --test tests/ytp-referral-decision.test.mjs tests/ytp-static-pages.test.mjs) || echo "TEST_FAILURE_HOLD"
  fi
  echo
  echo "=== NON-NEGOTIABLE GATES ==="
  echo "DOMAIN_OWNERSHIP=NOT_ESTABLISHED_BY_DNS_OR_HTTP"
  echo "DEPLOYMENT_AUTHORIZATION=NOT_GRANTED_BY_THIS_SCRIPT"
  echo "BACKUP_AND_ROLLBACK=NOT_VERIFIED"
  echo "BBSI_APPROVAL=NOT_GRANTED"
  echo "PUBLICATION_ALLOWED=FALSE"
} | tee "$report"
printf 'LOCAL_REPORT=%s\n' "$report"
