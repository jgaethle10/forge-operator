# Yakima Tax Pros independent web release

## Evidence and scope
- Canonical source: `public/ytp/index.html` on `main`.
- Prior GitHub Pages public project: `https://jgaethle10.github.io/forge-operator/ytp/` (path-scoped preview, **not** a valid custom-domain root for YTP).
- Existing YTP prelaunch page is static and does **not** accept tax information, enroll providers, create client referrals, or represent BBSI as an active partner.
- Source-of-truth Systemia mission: [#2672](https://github.com/jgaethle10/forge-operator/issues/2672). Private/unfinished referral code remains in draft PR #2674.
- Connected Base44 read-only evidence: the former Distler app has the YTP domain attached, with subscription-disabled status. Base44 must remain **read-only recovery**.

## Build the portable release (Node 22; no dependencies)
```bash
node --test tests/ytp-standalone-release.test.mjs
node systemia/ytp/package-static-release.mjs _ytp_release
```

The resulting directory contains `index.html` **at its root** plus `release-manifest.json` containing its source SHA-256. `.github/workflows/ytp-standalone-artifact.yml` also produces the downloadable `ytp-standalone-root-site` GitHub Actions artifact after tests pass. The artifact does **not** deploy itself. Do not rerun the local package command into an existing directory; it fails closed rather than overwriting.

## Controlled independent-host release gate
1. Establish a YTP-only hosting destination and verify that the owner controls its account and deployment target. Do **not** attach `yakimataxpros.com` to the existing `forge-operator` Pages project: that Pages root is Evercraft Headquarters.
2. Upload **only** `index.html` and `release-manifest.json` from this artifact to the destination's document root. Do not introduce a runtime, a new subscription, a form, or external integrations without founder approval.
3. Verify the provider-issued temporary HTTPS URL: status 200, expected title, explicit no-intake wording, absent legacy branding, no partner endorsement, responsive layout. Record provider, service ID, deployment receipt, content hash and the rollback path in Systemia.
4. Obtain authorized access to IONOS **for the exact domain**. Before changing DNS, export/snapshot the complete zone (A, AAAA, CNAME, MX, TXT, SPF, DKIM, DMARC, CAA, TTL). Check who owns the domain registration; IONOS nameservers alone do not prove it.
5. Obtain hosting-provider-exact DNS targets and an owner-approved change. Replace only the required **web** apex/www records. **Never** blanket-switch nameservers, change MX, TXT/email records, or infer an A address from another service. Establish HTTPS certificate and canonical redirect for both hostnames.
6. Verify public apex and www HTTPS and identical YTP page, test mail records stayed unchanged, and retain original web record values for rollback.
7. Release the domain migration gate only once both domain and rollback evidence exist. Keep BBSI outreach and marketplace intake disabled pending independent approval.

## Known prior DNS (historical readback; verify again before change)
- Authoritative nameserver pattern: IONOS `ui-dns` family.
- Apex A: `216.24.57.1` (Base44).
- `www` CNAME: `base44.onrender.com` (Base44).
- MX: `mx00.ionos.com` / `mx01.ionos.com`. These must not be disturbed.

**Do not treat the GitHub Actions artifact as a deployed production website or a verified provider directory.**
