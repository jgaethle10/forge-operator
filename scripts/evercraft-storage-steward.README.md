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
