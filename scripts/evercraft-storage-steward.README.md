# Evercraft Storage Steward | protected inventory v0.2

**Status:** Source-only proof. No Penguin deployment, archiving, deletion, vacuum, rotation, restarts, filesystem balancing, or service changes. This tool is a metadata scout, not a disk-space fix.

## Conservative rules

- Preserve all unknown files by default. Databases, keys, credentials, live runtime, journals, research, evidence, receipts, backups, Git internals, and releases are never disposable.
- Only three explicitly scoped cache trees may be labeled REVIEW_REBUILDABLE_CACHE: npm _cacache, pip cache and uv cache. This label is NOT permission to delete.
- Engineering and archive locations are REVIEW_NOT_APPROVED, never automatically deleted.
- By default, candidate, group, and root names are masked by short SHA256-derived IDs. Protected and unknown file paths NEVER enter the largest-review-candidate shortlist, even with the --show-paths option. Do not paste proprietary filename output into GitHub.
- Refuses whole-root and HOME scans; rejects symlink root or ancestors, skips symlinks, separate filesystems, and sensitive .git/.ssh/.gnupg trees.
- Applies best-effort entry, depth, and time limits. A blocked filesystem syscall can exceed the internal timer: wrap commands with shell timeout.
- Reports apparent bytes, not actual Btrfs space that would be reclaimed. Compression, reflinks and hardlinks make those different.

## Isolated verification

On NextGen, within an isolated checkout of the proposed source (not Penguin's live Fabric checkout), run:

    python3 -m py_compile scripts/evercraft_storage_steward.py
    python3 -m unittest discover -s scripts -p test_evercraft_storage_steward.py -v

When Penguin or NextGen is I/O-stable, run a single narrow directory scan, without updating the live checkout:

    timeout 12s python3 scripts/evercraft_storage_steward.py --root "$HOME/.local/share/evercraft/storage/engineering" --seconds 5 --entries 1000 --depth 2

If that root does not exist, the command fails safely. Use --show-paths only for local, private candidate selection, and never upload it to a public repo. Stop scanning if I/O pressure increases.

## Safe archival and reclamation milestones (not implemented)

1. Establish an exact, bounded allowlist of independently proven reproducible build/cache paths, with evidence that no live service or installed release uses them. No age-only deletion.
2. Archive any proprietary/evidence materials to physically independent encrypted storage controlled by Evercraft (NextGen or external), verify each original SHA256 and exact membership, and perform a restoration-read test. ChromeOS Downloads is the same physical disk, not an independent backup.
3. Prepare a signed or hashed exact-path removal manifest with original metadata, operator review, expiry, and expected reclaimed bytes as a tentative estimate. Obtain explicit founder approval for that manifest. Revalidate symlinks, ownership, device, file hashes, and open handles before acting. Never execute arbitrary recursive deletes based on a model's name guesses.
4. Confirm ChromeOS physical capacity, storage/metadata reserve, repeated nested state write+fsync+rename checks, IO PSI, and single-owner heartbeat configuration before one controlled Core recovery.
5. Reconcile with the existing Systemia/Kaidance release admission. No extra scheduler, duplicate supervisor, production restart, or deployment from this draft.

Do not remove six archived journals (~458 MiB as previously measured), root untracked .kaidance-resident.WilygRlK.json, active/rollback releases, live databases, or proprietary research without exact preservation evidence. FindMyPart PR #2633 remains release-held.


## Stage 2: exact-path review manifest (source verified only)

The operator can select up to 32 **explicit, root-relative, unique regular files** for an identity manifest. It never copies, archives, or deletes. It refuses symlink ancestors, symlink leaves, hardlinks, device crossings, HOME/root-wide target, and relative traversal. The output retains device/inode, apparent size, mtime, ctime, and hardlink count to detect stale proposals. Such fingerprints are snapshots only, never deletion authority. Filenames are masked unless the operator opts into a private local display.

On NextGen in an isolated checkout and a known safe sandbox directory:

    python3 scripts/evercraft_storage_manifest.py --root /path/to/sandbox \
      --candidate 'engineering/run01/tmp.bin'

Optional, only for small selected files and a healthy disk:

    python3 scripts/evercraft_storage_manifest.py --root /path/to/sandbox \
      --candidate 'engineering/run01/tmp.bin' --hash-max-mib 4

File content is never read in the default mode. When opt-in hashing is used, the candidate must be at most 16 MiB; it is opened with no-follow/nonblocking flags, double-checked against its original inode and timestamps, and hashed only if stable throughout that one read. **Hashing is not backup.** The review manifest emits `authorization: NONE` and every candidate remains either PRESERVE or review-only. Do not upload a local `--show-paths` manifest to public GitHub. Do not use this to select production state or to remove an updater blocker.

Safety tests for both modules are run by the `Storage Steward source proof` GitHub Action. No authoritative delete executor or independent encrypted backup transport has been implemented.


## Stage 3: independent-copy custody readback (source-only)

After an operator has manually transported one exact file to a controlled destination, `scripts/evercraft_storage_custody_verify.py` can compare content SHA256 digests from the original and copied roots **without writing, copying, or deleting**. The tool opens each directory component with a directory file descriptor, no-follow flags and same-filesystem checks; refuses symlinks, hardlinks, traversal, oversized files, and a source/destination that resolve to the same root. It checks each file's stat identity before and after streaming reads.

Private, isolated example (not Penguin's live source tree):

    timeout 20s python3 scripts/evercraft_storage_custody_verify.py \
      --source-root /private/source-extract \
      --destination-root /private/verified-external-copy \
      --relative-file 'evidence/example.bin' \
      --max-mib 32

Optional `--expected-sha256` makes the comparison match an independently recorded original digest. The result prints an opaque filename ID, exact SHA256s, byte count, and `same_content`. It **always** prints `physical_independence: NOT_VERIFIED`, `encryption: NOT_VERIFIED`, `safe_to_delete_source: false`, even if content matches or filesystem device numbers differ. It cannot establish true separate physical media, access controls, an encrypted archive, or a full restore by itself. Do not feed credential contents or raw private filenames into public issues. Leave originals untouched pending actual independent archive custody and founder approval.

**Important:** This module is proof of a read-back primitive only, not a backup pipeline or a completed archive. A future encrypted streaming transfer, independent disk trust evidence, complete manifest membership verification, and explicit allowlisted deletion executor are separate gates.


## Stage 4: first physical transfer readiness

Before scanning or modifying a failing Penguin Btrfs container, identify a real independent destination. A USB/external drive attached to the Chromebook and shared to Linux may appear under `/mnt/chromeos/removable`. The presence of a directory there is **not** proof that it is a separate drive; the owner must inspect the ChromeOS Files app to confirm the device identity, that it is not 'My files', and that it has sufficient available capacity. An owned NextGen transfer also requires a separately authorized, authenticated route. Do not reuse the Demand relay's restricted SSH principal.

The new bounded read-only preflight:

    timeout 8s python3 scripts/evercraft_storage_external_preflight.py

It reads directory metadata, not journal contents; counts archive-form journal entries named with `@` and `.journal` (not active `system.journal`), masks directory and file names, checks whether removable-share subdirectories exist, and always returns `safe_to_delete_any_source: false`, `physical_independence: OWNER_CONFIRMATION_REQUIRED`, `verified_backup: false`. Run this only after confirming the source script and from an isolated verified checkout, not by fast-forwarding Penguin's live Fabric checkout. No blanket filesystem scan.

**Next operator step after a verified external destination exists:** design a one-shot, bandwidth-bounded, streamed encrypted archive of the six exact previously counted archived journals to the physically distinct drive (or separately authorized NextGen), with complete original membership, checksums, accessible restore, verified safe custody, and separately approved, precise removal. No such export or deletion has been implemented or run. If the Chromebook still has active I/O stalls, even reading journal contents can hang. Stop instead of repeated attempts.
