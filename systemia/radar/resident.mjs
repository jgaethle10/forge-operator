import fs from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import { runOfficialCollectors } from './collectors.mjs';
import { collectEditorialLeads, captureEditorialSources, prepareEditorialResearch, nominateEditorialReview } from './editorial-discovery.mjs';
import { deliverApprovedHarborPackage } from '../distribution/harbor/native-public-package-delivery.mjs';
import {
  compileRadarEdition,
  emptyRadarState,
  ingestRadarObservation,
  publicRadarProjection
} from './core.mjs';
import { buildRadarSocialDraft, radarEditionToEditorialPacket } from './journal-bridge.mjs';
import { emptySourceHealthState, publicSourceHealthProjection, updateSourceHealth } from './source-health.mjs';
import {
  buildRadarRelease,
  listRadarCorrections,
  listRadarReleases,
  persistRadarRelease,
  readRadarRelease,
  reconcileRadarCorrections
} from './release-controller.mjs';
import {
  compileRadarVisualStory,
  rankRadarVisualCandidates
} from '../visual-desk/radar-adapter.mjs';
import {
  transportVisualOutbox,
  visualStoryTransportDigest
} from '../visual-desk/transporter.mjs';

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

function readJson(file, fallback) {
  if (!fs.existsSync(file)) return structuredClone(fallback);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return structuredClone(fallback);
  }
}

function atomicWrite(file, value) {
  ensureDir(path.dirname(file));
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(temp, file);
}

function appendJsonl(file, value) {
  ensureDir(path.dirname(file));
  fs.appendFileSync(file, JSON.stringify(value) + '\n', { mode: 0o600 });
}

function emptyVisualOutboxIndex() {
  return {
    schema: 'evercraft.visual-desk.radar-outbox-index.v1',
    source_edition_id: null,
    generated_at: null,
    story_count: 0,
    stories: [],
    publicationAuthority: false
  };
}

export function createRadarResident({
  stateDir = path.resolve('.runtime', 'radar'),
  fetchImpl = globalThis.fetch,
  intervalMs = 5 * 60 * 1000,
  materialityThreshold = 0.58,
  maxSignals = 8,
  visualMinScore = 0.58,
  visualMaxCandidates = 5,
  visualTransportUrl = '',
  visualTransportTokenFile = '',
  visualTransportFetch = globalThis.fetch,
  journalUrl = '',
  autoReleaseOwned = false,
  editorialDiscoveryEnabled = false,
  harborDelivery = null,
  harborDeliveryFetch = globalThis.fetch,
  clock = () => new Date()
} = {}) {
  const stateFile = path.join(stateDir, 'state.json');
  const latestFile = path.join(stateDir, 'latest-edition.json');
  const publicFile = path.join(stateDir, 'public-latest.json');
  const journalPacketFile = path.join(stateDir, 'journal-editorial-packet.json');
  const linkedinDraftFile = path.join(stateDir, 'linkedin-draft.json');
  const facebookDraftFile = path.join(stateDir, 'facebook-draft.json');
  const receiptsFile = path.join(stateDir, 'receipts.jsonl');
  const editorialFile = path.join(stateDir, 'editorial-discovery.json');
  const editorialCaptureFile = path.join(stateDir, 'editorial-source-capture.json');
  const editorialResearchFile = path.join(stateDir, 'editorial-research-packets.json');
  const editorialNominationFile = path.join(stateDir, 'editorial-review-nominations.json');
  const sourceHealthFile = path.join(stateDir, 'source-health.json');
  const publicSourceHealthFile = path.join(stateDir, 'public-source-health.json');
  const releaseCandidateFile = path.join(stateDir, 'release-candidate.json');
  const visualAdmissionFile = path.join(stateDir, 'visual-admission.json');
  const visualOutboxDir = path.join(stateDir, 'visual-desk-outbox');
  const visualOutboxIndexFile = path.join(visualOutboxDir, 'index.json');
  const visualTransportReceiptFile = path.join(stateDir, 'visual-transport-receipt.json');

  let state = readJson(stateFile, emptyRadarState());
  let sourceHealthState = readJson(sourceHealthFile, emptySourceHealthState());
  let timer = null;
  let running = false;
  let lastRun = null;
  let lastError = null;
  let lastReleaseDecision = readJson(releaseCandidateFile, null);
  let lastVisualAdmission = readJson(visualAdmissionFile, null);
  let visualOutboxIndex = readJson(visualOutboxIndexFile, emptyVisualOutboxIndex());
  let lastVisualTransport = readJson(visualTransportReceiptFile, null);

  async function runOnce({ externalObservations = [] } = {}) {
    if (running) {
      return {
        schema: 'evercraft.systemia-radar.run-receipt.v1',
        status: 'skipped',
        reason: 'cycle_already_running',
        at: clock().toISOString()
      };
    }

    running = true;
    const startedAt = clock().toISOString();
    try {
      const collectorRun = await runOfficialCollectors({
        fetchImpl,
        now: startedAt
      });
      const sourceHealthUpdate = updateSourceHealth(sourceHealthState, collectorRun.receipts, {
        at: startedAt
      });
      sourceHealthState = sourceHealthUpdate.state;

      // Separate from the world-state edition: headlines are discovery leads only.
      let editorialSummary = { status: 'disabled', new_leads: null };
      let editorialCaptureSummary = {status:'disabled',publication_authority:false};
      let editorialResearchSummary = {status:'disabled',publication_authority:false};
      let editorialNominationSummary = {status:'disabled',publication_authority:false};
      if (editorialDiscoveryEnabled === true) {
        try {
          const batch = await collectEditorialLeads({fetchImpl,now:startedAt});
          const prior = readJson(editorialFile, {leads:[]});
          const cutoff=Date.parse(startedAt)-72*3600000;
          const known=new Map((Array.isArray(prior.leads)?prior.leads:[]).filter(x=>Date.parse(x.source_published_at)>=cutoff).map(x=>[x.source_url,{...x,current_cycle:false}]));
          let added=0, revised=0;
          for(const lead of batch.leads){
            const old=known.get(lead.source_url);
            if(!old)added++;else if(old.headline!==lead.headline||old.source_published_at!==lead.source_published_at)revised++;
            known.set(lead.source_url,{...lead,current_cycle:true,first_seen_at:old?.first_seen_at||startedAt,last_seen_at:startedAt});
          }
          if(known.size>1800)throw Error('editorial_discovery_capacity_hold');
          atomicWrite(editorialFile,{...batch,leads:[...known.values()]});
          try {
            // Do not silently reset damaged capture state or expose raw HTML via health.
            const previous=fs.existsSync(editorialCaptureFile)?JSON.parse(fs.readFileSync(editorialCaptureFile,'utf8')):null;
            const capture=await captureEditorialSources({leads:[...known.values()],previous,fetchImpl,now:startedAt});
            atomicWrite(editorialCaptureFile,capture);
            editorialCaptureSummary={status:'evaluated',...capture.summary};
            try {
              const research=prepareEditorialResearch({capture,leads:[...known.values()],now:startedAt});
              atomicWrite(editorialResearchFile,research);
              editorialResearchSummary={status:'evaluated',...research.summary};
              try {
                const nominations=nominateEditorialReview({research,now:startedAt});
                atomicWrite(editorialNominationFile,nominations);
                editorialNominationSummary={status:'evaluated',nominated:nominations.nominated,nomination_sha256:createHash('sha256').update(JSON.stringify(nominations)).digest('hex'),admitted:0,dispatched:0,publication_authority:false};
              } catch { editorialNominationSummary={status:'held',publication_authority:false}; }
            } catch { editorialResearchSummary={status:'held',publication_authority:false}; }
          } catch { editorialCaptureSummary={status:'held',publication_authority:false}; editorialResearchSummary={status:'held',publication_authority:false}; }
          editorialSummary={status:batch.receipts.every(r=>r.status==='pass')?'pass':batch.receipts.some(r=>r.status==='pass')?'partial':'failed',new_leads:batch.receipts.some(r=>r.status==='pass')?added:null,revised_leads:batch.receipts.some(r=>r.status==='pass')?revised:null,source_receipts:batch.receipts,publication_authority:false};
        } catch { editorialSummary={status:'held',new_leads:null,publication_authority:false}; }
      }

      // Use the already running cycle, only for an owner-approved immutable public package.
      // Discovery leads cannot enter this adapter directly.
      let harborDeliverySummary={state:'disabled',publication_authority:false};
      if(harborDelivery?.enabled===true){
        try {
          const delivered=await deliverApprovedHarborPackage({approvalFile:harborDelivery.approvalFile,tokenFile:harborDelivery.tokenFile,stateDir:harborDelivery.stateDir,now:startedAt,fetchImpl:harborDeliveryFetch});
          harborDeliverySummary={state:delivered.state,package_id:delivered.package_id,comment_id:delivered.comment_id??null,replayed:delivered.replayed===true,publication_authority:false};
        } catch { harborDeliverySummary={state:'held_binding_or_preflight',publication_authority:false}; }
      }
      const observations = [
        ...(collectorRun.observations || []),
        ...(Array.isArray(externalObservations) ? externalObservations : [])
      ];

      const ingestReceipts = [];
      for (const observation of observations) {
        const result = ingestRadarObservation(state, observation, { now: startedAt });
        state = result.state;
        if (result.decision?.receipt) ingestReceipts.push(result.decision.receipt);
      }

      const compiled = compileRadarEdition(state, {
        now: startedAt,
        materiality_threshold: materialityThreshold,
        max_signals: maxSignals
      });
      state = compiled.state;

      const edition = compiled.edition;
      const visualAdmission = rankRadarVisualCandidates(edition, {
        minScore: visualMinScore,
        maxCandidates: visualMaxCandidates
      });
      const visualStories = [];
      for (const candidate of visualAdmission.admitted || []) {
        const compiledVisual = compileRadarVisualStory(candidate, { publishedAt: startedAt });
        const story = compiledVisual.story;
        const storyFile = path.join(visualOutboxDir, story.slug + '.json');
        atomicWrite(storyFile, story);
        visualStories.push({
          slug: story.slug,
          title: story.title,
          file: path.basename(storyFile),
          candidate_id: candidate.candidate_id,
          source_edition_id: candidate.source_edition_id,
          source_signal_id: candidate.source_signal_id,
          source_observation_id: candidate.source_observation_id,
          visual_priority_score: candidate.visual_priority_score,
          score_factors: candidate.score_factors,
          story_sha256: visualStoryTransportDigest(story),
          source_refs: story.sourceRefs,
          publicationAuthority: false
        });
      }
      lastVisualAdmission = visualAdmission;
      visualOutboxIndex = {
        schema: 'evercraft.visual-desk.radar-outbox-index.v1',
        source_edition_id: edition.edition_id,
        generated_at: startedAt,
        story_count: visualStories.length,
        stories: visualStories,
        publicationAuthority: false
      };

      const publicEdition = publicRadarProjection(edition);
      const journalPacket = radarEditionToEditorialPacket(edition);
      const linkedinDraft = buildRadarSocialDraft(edition, {
        platform: 'linkedin',
        journal_url: journalUrl
      });
      const facebookDraft = buildRadarSocialDraft(edition, {
        platform: 'facebook',
        journal_url: journalUrl
      });

      const correctionRun = reconcileRadarCorrections({
        stateDir,
        radarState: state,
        currentEdition: edition,
        at: startedAt
      });
      const releaseDecision = buildRadarRelease({
        edition,
        editorialPacket: journalPacket,
        socialDrafts: [linkedinDraft, facebookDraft]
      });
      lastReleaseDecision = releaseDecision;
      let ownedReleaseReceipt = null;
      if (releaseDecision.status === 'ready' && autoReleaseOwned) {
        ownedReleaseReceipt = persistRadarRelease({
          stateDir,
          release: releaseDecision.release,
          at: startedAt
        });
      }

      atomicWrite(stateFile, state);
      atomicWrite(latestFile, edition);
      atomicWrite(publicFile, publicEdition);
      atomicWrite(journalPacketFile, journalPacket);
      atomicWrite(linkedinDraftFile, linkedinDraft);
      atomicWrite(facebookDraftFile, facebookDraft);
      atomicWrite(sourceHealthFile, sourceHealthState);
      atomicWrite(publicSourceHealthFile, publicSourceHealthProjection(sourceHealthState));
      atomicWrite(releaseCandidateFile, releaseDecision);
      atomicWrite(visualAdmissionFile, visualAdmission);
      atomicWrite(visualOutboxIndexFile, visualOutboxIndex);

      const transportUrl = String(visualTransportUrl || '').trim();
      const transportTokenFile = String(visualTransportTokenFile || '').trim();
      let visualTransport = {
        schema: 'evercraft.visual-desk.transport-receipt.v1',
        status: visualOutboxIndex.story_count ? 'held' : 'quiet',
        reason: visualOutboxIndex.story_count ? 'transport_not_configured' : 'outbox_empty',
        attempted: 0,
        delivered: 0,
        failed: 0,
        publicationAuthority: false,
        external_social_publish_performed: false,
        observed_at: startedAt
      };
      if (visualOutboxIndex.story_count && transportUrl && transportTokenFile) {
        if (!fs.existsSync(transportTokenFile)) {
          visualTransport = {
            ...visualTransport,
            reason: 'transport_token_file_missing'
          };
        } else {
          try {
            const transportToken = fs.readFileSync(transportTokenFile, 'utf8').trim();
            visualTransport = await transportVisualOutbox({
              indexPath: visualOutboxIndexFile,
              endpoint: transportUrl,
              token: transportToken,
              fetchImpl: visualTransportFetch
            });
          } catch (error) {
            visualTransport = {
              schema: 'evercraft.visual-desk.transport-receipt.v1',
              status: 'failed',
              reason: 'transport_exception',
              error: error instanceof Error ? error.message : String(error),
              attempted: visualOutboxIndex.story_count,
              delivered: 0,
              failed: visualOutboxIndex.story_count,
              publicationAuthority: false,
              external_social_publish_performed: false,
              observed_at: clock().toISOString()
            };
          }
        }
      }
      lastVisualTransport = visualTransport;
      atomicWrite(visualTransportReceiptFile, visualTransport);

      const receipt = {
        schema: 'evercraft.systemia-radar.run-receipt.v1',
        status: 'pass',
        started_at: startedAt,
        finished_at: clock().toISOString(),
        collected_observations: collectorRun.observations?.length || 0,
        external_observations: Array.isArray(externalObservations) ? externalObservations.length : 0,
        admitted_observations: ingestReceipts.length,
        collector_receipts: collectorRun.receipts,
        editorial_discovery: editorialSummary,
        editorial_source_capture: editorialCaptureSummary,
        editorial_research: editorialResearchSummary,
        editorial_review_nominations: editorialNominationSummary,
        harbor_delivery: harborDeliverySummary,
        edition_id: edition.edition_id,
        edition_status: edition.status,
        signal_count: edition.signal_count,
        propagation_candidate_count: edition.propagation_candidates?.length || 0,
        rolled_off_count: edition.rolled_off_count || 0,
        source_health: sourceHealthUpdate.summary,
        visual_admission_evaluated: visualAdmission.evaluated,
        visual_candidate_count: visualAdmission.admitted?.length || 0,
        visual_held_count: visualAdmission.held?.length || 0,
        visual_background_count: visualAdmission.background?.length || 0,
        visual_outbox_story_count: visualOutboxIndex.story_count,
        visual_outbox_index: 'visual-desk-outbox/index.json',
        visual_transport_status: visualTransport.status,
        visual_transport_delivered: visualTransport.delivered || 0,
        visual_transport_failed: visualTransport.failed || 0,
        release_gate_status: releaseDecision.status,
        owned_release: ownedReleaseReceipt,
        correction_run: correctionRun,
        publication_authority: false
      };
      appendJsonl(receiptsFile, receipt);
      lastRun = receipt;
      lastError = null;
      return receipt;
    } catch (error) {
      const receipt = {
        schema: 'evercraft.systemia-radar.run-receipt.v1',
        status: 'failed',
        started_at: startedAt,
        finished_at: clock().toISOString(),
        error: error instanceof Error ? error.message : String(error),
        publication_authority: false
      };
      appendJsonl(receiptsFile, receipt);
      lastRun = receipt;
      lastError = receipt.error;
      return receipt;
    } finally {
      running = false;
    }
  }

  function ingest(observation) {
    const now = clock().toISOString();
    const result = ingestRadarObservation(state, observation, { now });
    state = result.state;
    atomicWrite(stateFile, state);
    if (result.decision?.receipt) appendJsonl(receiptsFile, result.decision.receipt);
    return result.decision;
  }

  function start() {
    if (timer) return;
    runOnce().catch(() => {});
    timer = setInterval(() => {
      runOnce().catch(() => {});
    }, Math.max(60_000, Number(intervalMs) || 5 * 60 * 1000));
    timer.unref?.();
  }

  function stop() {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
  }

  function health() {
    return {
      schema: 'evercraft.systemia-radar.health.v1',
      ok: !lastError,
      running,
      resident: Boolean(timer),
      interval_ms: intervalMs,
      state_dir: stateDir,
      observation_count: Object.keys(state.observations || {}).length,
      stream_count: Object.keys(state.streams || {}).length,
      latest_edition_id: state.last_edition?.edition_id || null,
      latest_signal_count: state.last_edition?.signal_count || 0,
      propagation_candidate_count: state.last_edition?.propagation_candidates?.length || 0,
      source_health: publicSourceHealthProjection(sourceHealthState),
      release_gate_status: lastReleaseDecision?.status || 'not_evaluated',
      owned_release_count: listRadarReleases(stateDir).releases?.length || 0,
      correction_count: listRadarCorrections(stateDir).corrections?.length || 0,
      latest_visual_candidate_count: lastVisualAdmission?.admitted?.length || 0,
      visual_outbox_story_count: visualOutboxIndex?.story_count || 0,
      visual_outbox_ready: Boolean(visualOutboxIndex && visualOutboxIndex.schema === 'evercraft.visual-desk.radar-outbox-index.v1'),
      visual_transport_configured: Boolean(String(visualTransportUrl||'').trim() && String(visualTransportTokenFile||'').trim()),
      visual_transport_status: lastVisualTransport?.status || 'not_evaluated',
      visual_transport_delivered: lastVisualTransport?.delivered || 0,
      last_run: lastRun,
      last_error: lastError,
      publication_authority: false
    };
  }

  function latest() {
    return publicRadarProjection(state.last_edition);
  }

  function internalLatest() {
    return state.last_edition ? structuredClone(state.last_edition) : null;
  }

  function sourceHealth() {
    return publicSourceHealthProjection(sourceHealthState);
  }

  function releaseLatestOwned() {
    if (!lastReleaseDecision || lastReleaseDecision.status !== 'ready' || !lastReleaseDecision.release) {
      return {
        schema: 'evercraft.systemia-radar.release-write.v1',
        status: 'hold',
        reason: 'latest_release_candidate_not_ready',
        gate: lastReleaseDecision?.gate || null
      };
    }
    return persistRadarRelease({
      stateDir,
      release: lastReleaseDecision.release,
      at: clock().toISOString()
    });
  }

  function visualState() {
    return {
      schema: 'evercraft.visual-desk.radar-outbox-state.v1',
      admission: lastVisualAdmission ? structuredClone(lastVisualAdmission) : null,
      outbox: structuredClone(visualOutboxIndex || emptyVisualOutboxIndex()),
      transport: lastVisualTransport ? structuredClone(lastVisualTransport) : null,
      publicationAuthority: false
    };
  }

  function releaseState() {
    const index = listRadarReleases(stateDir);
    const latestRow = index.releases?.[0] || null;
    return {
      schema: 'evercraft.systemia-radar.release-state.v1',
      auto_release_owned: Boolean(autoReleaseOwned),
      latest_candidate: lastReleaseDecision,
      index,
      latest_release: latestRow ? readRadarRelease(stateDir, latestRow.slug) : null,
      corrections: listRadarCorrections(stateDir)
    };
  }

  return {
    runOnce,
    ingest,
    start,
    stop,
    health,
    latest,
    internalLatest,
    sourceHealth,
    visualState,
    releaseLatestOwned,
    releaseState
  };
}
