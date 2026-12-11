# Owned executive chamber (restoration candidate)

This is a private, single-operator, manual-evidence restoration lane under existing Systemia Boardroom issue #1339. It is not the full historical application or a live multi-model service. It does not alter the existing public comparator or provider engine, make network model requests, authorize work, schedule jobs, or use Base44 at runtime.

## Run on an owned Linux / WSL machine

Node 22+ (no package install). From the repository root, run:

```sh
umask 077
export BOARDROOM_OWNED_STATE_DIR="$HOME/.local/share/evercraft/boardroom-owned"
mkdir -p "$BOARDROOM_OWNED_STATE_DIR"
chmod 700 "$BOARDROOM_OWNED_STATE_DIR"
node --test tests/boardroom-owned-state.test.mjs tests/boardroom-runtime.test.mjs
```

Export the two private Boardroom data recovery Google Docs as plain text into a private directory outside any Git working tree. Do not commit them or their contents. Import both with:

```sh
node systemia/boardroom/owned-chamber.mjs import /absolute/private/boardroom-records-a.txt /absolute/private/boardroom-records-b.txt
```

Expected total for the two initial archives: 124 distinct entity/id records. Held records are not imported. Import is idempotent; conflicting records fail closed. Historical records remain read-only. Imported model labels and messages are historical evidence, not current independent execution proof.

```sh
export BOARDROOM_OWNED_ACCESS_TOKEN="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))")"
printf '%s\n' "$BOARDROOM_OWNED_ACCESS_TOKEN"
node systemia/boardroom/owned-chamber.mjs serve
```

Open http://127.0.0.1:8767 in a local browser and enter the token privately. No public proxy, port forwarding, external model provider, or shared browser session. Stop the process before another import. The single-writer lock fails closed; after an abrupt termination, verify the prior process is dead before removing its stale lock. State must remain on a private local filesystem. Back it up while stopped. No secrets, private archives or state files belong in GitHub.

## Implemented scope

- Read-only history by entity type, original executive seat roster and configurable manual sessions.
- Explicit independent / critique / dissent phases, manual-unverified response provenance.
- Decision drafts with evidence IDs, dissent and a next test, sealed pending approval; proposed tasks never execute.
- Atomic local state replacement and idempotent command IDs; authenticated loopback API with same-origin write gate.

## Next acceptance gates

Run the committed integration tests on owned hardware. Verify private archive import, restart durability and browser walkthrough. Recover missing settings and sensitive records separately, map historical session relationships, and port remaining executive dashboard functionality. Bind the existing Systemia mission authority before adding non-interactive commands; no second scheduler. Integrate the existing provider engine only behind budget and approval controls, record actual provider identity and receipts separately, enforce three independent valid perspectives for the founder-directed canary and preserve dissent. No public activation or payment changes from this candidate.

## Recovered agent dossiers

With the chamber stopped, export the complete set of Superagent identity, working-artifact and memory archives as private text files outside Git. Use `chmod 600` on these files, then run:

```sh
node systemia/boardroom/owned-chamber.mjs index-agents /absolute/private/agent-archives/*.txt
```

Supply the full corpus each time, not an incremental subset. The importer deduplicates exact records within the supplied corpus, rejects conflicts within that corpus and refuses reductions in previously indexed coverage. It stores only identity and count metadata, not raw archive contents. This is a coverage snapshot, not a proof of unchanged source across separate imports. Historical agent definitions do not authorize live dispatch, model selection, credentials, or tools. Check the private chamber's recovered agent dossiers after restart.

## University development review

With the chamber stopped, export the full University data-capture corpus into private local text files (mode 0600, outside Git). Run `node systemia/boardroom/owned-chamber.mjs index-university /absolute/private/university-archives/*.txt`. This regenerates aggregate evidence and proposed training focus by matching archived application and principal identities, not display names. Unresolved records remain separate. Historical retest requests may already have been acted on; counts do not imply a current queue. Plans are proposals only and require fresh comparable missions, independently reviewed evidence and authenticated current runtime identity. The existing benchmark engine is reused; strict synthetic review is not current competency certification or permission to dispatch. No model invocation or new scheduler occurs.
