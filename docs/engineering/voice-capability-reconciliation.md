# Evercraft Voice: recovery and integration admission

Status: source reconciliation only; no deployment, spending, external contact, live data or provider changes.

## Canonical lineage
- Systemia Demand Organism draft PR [#1170](https://github.com/jgaethle10/forge-operator/pull/1170), immutable head `72738f655612519d64209370d4e0e437deeb18d5`, is open, unmerged and reported nonmergeable. Do not treat its source as active main or merge it wholesale.
- At that pin, `docs/raven-phone-demand-systemia-phase1.md` documents legacy VoiceCall, CallerIdentity, PhoneMessage, voice inbound/turn/status, SMS and the existing signed bridge.
- `systemia/autonomy/raven-phone-demand.mjs`: blob `a511189382feb5910173b677da27163013dc44fb`; verifies HMAC, bounded timestamp, inbound source/event schema, conservative portfolio classification. Existing vocabulary is not an insurance or bilingual intent oracle.
- `systemia/autonomy/raven-phone-ingress.mjs`: blob `341409d601009cdf9bb3c14c56fa3817fc65b7f6`; disabled-by-default owned HTTP ingress, private receipt storage, atomic provider-event deduplication, review candidates only. No execution authority.
- `systemia/autonomy/raven-twilio-readonly-inspect.mjs`: blob `fcc982a4e0e179b705e33f8a601ba6a446d5464f`; GET-only inspection of existing provider account/number, masked metadata; no provider authentication or live delivery claimed.
- Same draft includes dedicated tests for demand, ingress, provider inspection and Fabric HTTP. Historical Actions run [37722478889](https://github.com/jgaethle10/forge-operator/actions/runs/37722478889) succeeded for Systemia Demand Response Continuity. Other workflows on the same pin failed (local organism and RIVET change control). No current-main replay or merge readiness claimed.
- Main source includes the Raven private runtime (`systemia/raven/README.md`), Bella native audition (`systemia/media-studio/voice-foundry/bella_native_audition.py`), Interaction Ledger (`systemia/interaction-ledger/README.md`), and control-plane authority (`systemia/control-plane/README.md`). These are existing components, not evidence of live duplex speech or phone operation.

## Reuse contract
Systemia remains mission and authorization authority. Preserve existing Bella identity and voice quality requirements, Raven as the service/intelligence layer, the signed provider adapter and event identity contract, Interaction Ledger for contact decisions, Passport/Execution Gate for consequential actions, and existing heartbeat for supervision. Do not create another agent, CRM, phone event store, scheduler or paid runtime. Recover original pilot fixtures and results from private custody before adding replacements. Legacy hosted artifacts are recovery-only. No customer-specific information, raw audio, credentials or internal routing destinations in this public repository.

## Ordered integration acceptance (all live gates closed)
1. Recover and hash original pilot fixture bundle; map each prior case to current source and replay verbatim. A prior reported pass is not a current execution receipt.
2. Replay the pinned historical phone test suite in isolated existing compute; reconcile changes against main and select only compatible modules with provenance. No broad cherry-pick of the old draft.
3. Authenticate existing provider read-only inspection using approved private credential custody. Confirm routing, number availability, account scope and tenant isolation. Never reuse a business's inbound line for another tenant without explicit scoped routing and isolation.
4. Test synthetic duplex audio, EN/ES interpretation, interruptions, latency, numbers/dates/names/negations, uncertain speech, human takeover, loss of connectivity and no unintended audio retention. Bella voice identity requires listening and language-specific review. Interpreter availability must not imply voice identity equivalence.
5. Test signed event -> durable review candidate -> existing ledger/authorized owner acknowledgment, callback task, minimal internal notification draft, idempotency, replay rejection, malformed input, untrusted caller instructions and duplicate delivery. No external send or customer data in the test.
6. Obtain approved carrier plan/routing access and separate approved voice-data processing, recording/transcription consent, retention, access and licensing requirements. Test reversible routing on synthetic/staff traffic with human fallback before any customer traffic.
7. For regulated service requests, default to intake and licensed human review. Verified identity, exact scoped authority, approved system access, confirmation of intended change, execution receipt and independent read-back are required before an allowed consequential action can be marked complete. Deny unapproved binding, cancellation, payments and coverage advice.
8. Register the evidence and blockers in the existing Systemia mission and heartbeat only when their actual private write path is verified. No second supervisor.

This is a recovery checkpoint, not implementation or production acceptance. Missing original private artifacts, current runtime health, live provider evidence and integration approvals remain blockers.

## Voice Foundry recovery (second source lineage)

Draft [PR #1667](https://github.com/jgaethle10/forge-operator/pull/1667), pin `630dc02ab826c0539b5a1f5d64c78735b05b9d20`, contains the original multilingual stock-pack roster, original synthetic character recipes, workstation, local browser studio and offline launcher. All five modules and their five matching test files were recovered with exact blob equality; no substitute agents or new voice identity were created. Historical real Spanish script-to-speech CI [44461563246](https://github.com/jgaethle10/forge-operator/actions/runs/44461563246) and real browser-to-Spanish speech CI [44461563159](https://github.com/jgaethle10/forge-operator/actions/runs/44461563159) completed successfully. Historical offline local studio and launcher checks also passed. The historical model path uses Kokoro 0.9.4, Spanish stock voice ef_dora (es-ES; regional and human quality approval unverified); original af_bella is explicitly excluded from the workstation. Spanish stock synthesis is NOT Bella identity, translation, ASR, phone media, or a production license grant. The current recovery CI only replays offline safeguards and checks catalog identity, never installs neural models or runs provider synthesis.

Related draft [PR #1465](https://github.com/jgaethle10/forge-operator/pull/1465), pin `da11664c27f66411ab9b02f9e435f5b31b4a82e4`, includes a hash-pinned local Whisper CLI adapter and script-fidelity evidence. Its source is not yet restored or verified for real model inference; batch ASR is not streaming. Preserve this lineage and existing Bella identity, and benchmark the original adapters before extending them to duplex media. Do not expose the loopback-only studio remotely, feed it customer records, or assume its persistent review files are suitable for customer data. Restore the original December synthetic phone pilot separately if the actual archive becomes accessible. No release or live provider changes authorized by this checkpoint.

## Speech-recognition recovery and production-baseline gate

At current recovery checkpoint, the three original speech recognition/fidelity modules and two fixture suites from #1465 are restored byte-for-byte (Git blobs verified against the pinned source). The replay suite contains 14 original test cases, using existing local executable fixtures and FFmpeg/FFprobe, not a downloaded speech model or a real recognition claim. The original adapter is a bounded batch audit of known cues, not a live microphone or duplex interpreter.

Independent recovery CI [52375441710](https://github.com/jgaethle10/forge-operator/actions/runs/52375441710), commit `2041fb4e7d246cb11d054c106c3a11697f7a7882`: 24/24 original phone tests, 6/6 HTTP integration tests (including custom-host isolation), and 35/35 offline voice workstation tests passed. This supersedes the prior failed custom-host test at the earlier pin; new ASR recovery needs its own fresh validation. No live network, telephony or model inference is established by these counts.

Founder confirms complete Spanish commercial production predates this integration. Do not select a generic stock pack as the established commercial voice or replace the prior voice identity. Before real-time performance selection, recover the original dry narration takes, exact model/voice recipe, pronunciation edits, review evidence, measured audio QA and hashes from private production archives. Compare latency, fidelity, regional pronunciation and telephone-bandwidth intelligibility on synthetic bilingual scripts; keep the original voice master immutable. Client media and identifiers remain private; do not copy them into public GitHub. Commercial speech production is not equivalent to bilingual speech recognition, translation, interruption handling or customer-processing authorization. Original commercial binaries and exact Spanish voice provenance have not been read back in this recovery session.

## Original December 22 pilot recovered and replayed

The previously missing original private `bella-phone-pilot-review.zip` (4,961 bytes, SHA-256 `7a4c4ad00c8ff2e7f426c054b4c260f9f4bd13ce69f36f9c7d10e36952a96b9a`) was recovered from the existing artifact library. All three original SHA256SUMS entries verified. A fresh local replay using Node v22.16.0 yielded 23 passed, 0 failed, 0 skipped. The two synthetic-only original source files are restored at `systemia/autonomy/bella-phone-pilot/` with identical Git blobs: pilot.mjs `1dd7157abcee45b8b23b3a3e341021f939ef5b75`, pilot.test.mjs `45c358cbf0e7740f5f0eed6748c656944108052b`. CI independently checks the original SHA-256 values and replays the suite. The original archive, README and historical receipt remain preserved in private custody.

The recovered pilot is the original English/Spanish structured-intent fixture oracle, not another agent. It holds unverified office facts, licensed/sensitive requests, unapproved callbacks, and caller refusal; includes human escalation and immediate-danger instructions; rejects transcripts, raw contact information, tenant overrides and provider commands. Keep this oracle separate from general commercial Raven keyword triage. Use its expected decisions in future coaching scenarios instead of inventing replacement routing rules. Consent and intent in these fixtures are declared synthetic values, not authenticated real caller behavior. This replay does not establish live audio, NLP, telephone connection or training.

The current preceding CI checkpoint [52379417845](https://github.com/jgaethle10/forge-operator/actions/runs/52379417845) succeeded for recovered communications and coaching; prior [52378985736](https://github.com/jgaethle10/forge-operator/actions/runs/52378985736) independently verified the 79 phone, HTTP, workstation and ASR contract tests. No production release, provider changes or new runtime.

## First private browser coaching surface

Preceding combined CI [52380810277](https://github.com/jgaethle10/forge-operator/actions/runs/52380810277) at `5cf787b874fc3e5052c06e683ba37c597a9012e3` passed 24 original phone tests, 23 recovered pilot tests, 8 coaching tests, 6 Fabric HTTP tests, 35 workstation tests, and 14 ASR tests: 110/110. These are synthetic/protocol proofs, not live speech.

Extend the existing local Voice Foundry studio and its existing single-worker queue instead of opening a new service. Six fixed English caller scenarios use the original December pilot's actual Node oracle and its native English af_bella renderer (`voice-foundry/bella_native_audition.py`); the new adapter uses the existing native function and fails closed if the approved local model is unavailable. The normal stock catalog still excludes Bella. The pilot accepts scenario keys only, not arbitrary scripts, customer information or microphone recordings; retains private synthetic review artifacts, with the existing audio digest checks, playback, and human listening scorecard. This is controlled playback, not live conversational inference, speech recognition or training. New HTTP tests use mock audio, not neural inference, and fresh CI plus actual owned-node native audio listening are required. The offline launch path remains loopback only, not reachable from the office or another phone without separately approved existing authenticated access. Do not proxy publicly or expose private tokens. No live service, office install, spending or model acquisition.

## Owned host verification gate

At pin `238e2dd44980962ec1fe4b500dbe01ef2a27e535`, [CI 52383069611](https://github.com/jgaethle10/forge-operator/actions/runs/52383069611) passed all 118 tests: 61 phone, pilot, coaching and HTTP cases; 43 workstation and browser cases; 14 ASR cases. Browser wording comparisons use Raven's existing local-only inference request contract and fixed synthetic follow-ups. Test model replies and audio are fixtures; no genuine inference, telephone connection or audio rendering claim follows from these receipts.

The existing owned launcher now has two operator modes. From an independently reviewed checkout on the actual owned Linux inference host, using the already installed Python environment:

```sh
python3 systemia/media-studio/start-voice-foundry-owned.py --bella-check-only
```

This replays the original callback scenario, checks dependency presence, observes only existing Raven loopback health metadata and checks the existing token-file permission gate if explicitly enabled. No model download, inference, credential disclosure or install. A reported local provider is not independent model/process verification.

For a deliberate synthetic native audio test after preflight, use the existing owner-only Voice Foundry review directory (or another already authorized owner-only directory):

```sh
python3 systemia/media-studio/start-voice-foundry-owned.py --bella-native-proof --data-dir "$HOME/.local/share/evercraft/voice-foundry/reviews"
```

This invokes the original Bella native English renderer for one fixed callback response, enforces offline settings, validates the actual generated WAV/MP3 against the existing receipt verifier and retains a unique private proof folder with hashes and elapsed rendering time. A missing dependency, model or unsafe output directory holds. This tests native synthesis, not naturalness or streaming latency; operator listening and weight-digest verification remain separate. No new daemon, production activation, provider fallback, live call, training or office install. The new operator flags are staged and require fresh CI. ChatGPT's public Evercraft connector provides discovery, not terminal control or authenticated deployment; no owned-node execution is claimed.

## Microphone capture and local recognition canary

The owned launcher checkpoint `8eee924c51dd766a8074de7695a7aed6f733be2c` passed [CI 52383784350](https://github.com/jgaethle10/forge-operator/actions/runs/52383784350): 122/122 regressions (61 phone/pilot/coaching/HTTP, 47 workstation, 14 ASR). Actual hardware synthesis remains unverified.

The existing loopback browser studio now offers an explicitly consented, fixed English practice phrase, up to 12 seconds of mono PCM captured through browser microphone permission. The new local-only ASR endpoint requires the existing same-origin/CSRF checks, explicit synthetic consent, canonical WAV validation and operator opt-in. It uses the original recovered Whisper audit (no browser cloud speech service). Operator-only environment bindings: `BELLA_COACH_LOCAL_ASR=1`, absolute installed `BELLA_WHISPER_CLI` and `BELLA_WHISPER_MODEL`, with independently reviewed lowercase SHA-256 pins `BELLA_WHISPER_CLI_SHA256` and `BELLA_WHISPER_MODEL_SHA256`. These are never browser inputs. Do not acquire or install a model automatically. No actual customer calls, arbitrary uploaded media or other speakers. The server removes temporary sample and transcript files at normal trial completion; it returns the observed transcript and word error rate to the local browser for human review. This is a bounded batch check, not streaming ASR, automatic conversation, model retraining or a secure deletion guarantee. Browser microphone compatibility, actual model quality and fresh CI remain unverified. No remote exposure or office installation.

## Controlled microphone-to-reply turn

At `e4cad0bb3e8d4a4c9aec6a90b40a35a313005de9`, [targeted CI 52414301421](https://github.com/jgaethle10/forge-operator/actions/runs/52414301421) passed 126/126 tests: 61 phone/pilot/coaching/HTTP, 51 workstation/browser, 14 ASR. The independent [Forge checks run 52414301227](https://github.com/jgaethle10/forge-operator/actions/runs/52414301227) failed before application testing at the FFmpeg apt installation deadline (exit 124). Do not treat the overall release as cleared or bypass that gate.

The existing private studio now joins its fixed microphone recognition canary with the original callback pilot reply. Only an exact recognized practice phrase with zero reported word error, the original review disposition and well-formed source digests issues a short-lived single-use in-memory reply ticket. A new recognition attempt invalidates the previous ticket. The operator explicitly requests playback; the server consumes the ticket and queues the original reviewed fixture via the existing native af_bella render path. Browser-supplied transcripts, substitutions and candidate model wording cannot authorize a reply. No new service, scheduler, remote exposure or live carrier action. Three added regressions exercise the controlled reply, stale/mismatched evidence and origin/expiry constraints. Fresh CI and actual owned-model execution remain required; this is a fixed half-duplex practice turn, not unrestricted dialogue or streaming interruption handling.

## Human coaching preference and validated curriculum

Checkpoint `3f3f0f96266f4195a184b24c6a2451fd862c54ae`: [138/138 targeted tests](https://github.com/jgaethle10/forge-operator/actions/runs/52451385505), [Forge checks](https://github.com/jgaethle10/forge-operator/actions/runs/52451385624) and [local organism](https://github.com/jgaethle10/forge-operator/actions/runs/52451385614) succeeded. Six two-turn coaching scenarios replay the original pilot; no actual audio measurements or model training.

Coaching preference candidate, December 28 Pacific: the mobile synthetic frustrated-caller exercise presented B as the preferred example, using “I understand how frustrating it is to repeat yourself. I can ask a team member to review the billing issue with you.” over asking for a policy number first or promising to fix a payment. Explicit owner selection was not independently captured in a durable receipt; treat this as a candidate, not confirmed human feedback or blanket approval of all generated wording, not verified call handling, and not production authorization. Portable coaching principle: acknowledge the person's expressed concern before requesting information; preserve honesty about actual ability and avoid unauthorized promises. Apply only within each agent's separately admitted role and permissions. Counterexamples: immediate danger must not be delayed by empathy scripts; explicit human requests must not be obstructed. Preserve the original pilot and the owner's frozen hardware proof checkpoint. No change to voice weights, live service or resident releases.

### Multi-turn structured coaching extension

The existing curriculum now supports bounded synthetic dialogues of up to twenty explicitly labeled turns. Later intent replaces the earlier review, a known language persists until explicitly changed, a request for human help or refusal of AI remains latched, and immediate danger terminates the exercise. Every turn still passes through the original pilot. Prior review keys are history only, not execution authority. Five regression cases were added to the existing test file; fresh CI and native hardware testing are outstanding. No arbitrary transcripts, actual interruption detection, production actions, or new services. No modification of the previously frozen native audio checkpoint.

## December 29 native component checkpoint: reuse, not another runtime

The latest targeted checkpoint `581967387f9c62038f63ca618e7b8e0c0947df44` passed [155/155 tests](https://github.com/jgaethle10/forge-operator/actions/runs/52523351549) and [local organism](https://github.com/jgaethle10/forge-operator/actions/runs/52523352196). [Forge](https://github.com/jgaethle10/forge-operator/actions/runs/52523351593) held on the EverMaps owned HTTP smoke probe (static assets 200; subsequent fetch failed). No release authorization follows.

Native runtime reconciliation: the original November 30 terminal record identifies the existing NextGen environment `/home/coach/.local/share/evercraft/creator-network/motion-lab/kokoro-native-v05/bin/python`, Python 3.10.22, Kokoro 0.9.4, torch 2.9.1+cpu, misaki 0.9.4, phonemizer-fork 3.3.2 and espeakng-loader 0.2.4, with prior actual af_bella synthesis. That record included network model resolution, so it does not prove today's offline cache. December 29 owner inspection found the same environment and a Kokoro cache directory, but only module discovery, not successful imports or verified weights. The missing espeak-ng executable is a full-studio preflight blocker, not proof that the prior bundled phonemizer library cannot operate. No installed, pinned local Whisper executable/model pair has been established. No new install or acquisition authorized.

The next owned-host action is a **native component audition**, distinct from the stricter full-studio preflight. Reuse the original native audition CLI, not a new launcher or alternate voice. Run only on the owner's NextGen WSL account, when the previously staged frozen review directory still exists. The command checks the exact preserved native source blob, uses the historical Python executable, forces Hugging Face offline behavior, and creates a unique private result directory. It does not start a service or waive any release gate. Missing dependencies/weights fail closed.

```sh
(
set -Eeuo pipefail
umask 077
test "$(hostname -s | tr '[:upper:]' '[:lower:]')" = nextgen
STAGE="$HOME/bella-review.3Gwdn943"
PY="$HOME/.local/share/evercraft/creator-network/motion-lab/kokoro-native-v05/bin/python"
NATIVE="$STAGE/systemia/media-studio/voice-foundry/bella_native_audition.py"
test -x "$PY"
test "$(git hash-object "$NATIVE")" = aa16fc3aa8fe4229d09d7c53a086d9cba44c021b
RUN="$(mktemp -d "$HOME/bella-native-component.XXXXXXXX")"
printf '%s\n' 'I understand how frustrating it is to repeat yourself.' > "$RUN/script.txt"
HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_DATASETS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 \
  "${PY}" -I "$NATIVE" "$RUN/script.txt" "$RUN/auditions"
"$PY" -I - "$RUN/auditions" <<'PY'
import hashlib,json,sys
from pathlib import Path
import soundfile as sf
p=Path(sys.argv[1])
r=json.loads((p/'bella_audition_receipt.json').read_text())
assert r['nativeVoiceId']=='af_bella' and r['releaseAuthorized'] is False
assert len(r['auditions'])==3
for a in r['auditions']:
    w=p/a['name']
    assert w.parent==p and hashlib.sha256(w.read_bytes()).hexdigest()==a['sha256']
    info=sf.info(w)
    assert info.samplerate==24000 and info.channels==1 and info.frames>0
    print(a['name'],a['sha256'],info.duration)
print('NATIVE_COMPONENT_AUDIO_PRESENT_HUMAN_LISTENING_REQUIRED')
print('LIVE_CONVERSATION_VERIFIED=false')
PY
printf 'PRIVATE_REVIEW=%s\n' "$RUN"
)
```

This component path is staged guidance only; no current owned-host execution, complete cache verification, network isolation guarantee, voice naturalness approval, ASR proof, or two-way conversation is claimed. The exact frozen pilot launcher remains unchanged. If this succeeds, the owner listens to the actual native WAV files, then separately verifies the original pinned local Whisper audit and controlled microphone-to-reply canary. Do not label component success as full-studio admission. Remote execution remains dependent on the already existing authorized Systemia/NextGen access path, not a new carrier or exposed port.
