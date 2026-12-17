import fs from 'node:fs';
import path from 'node:path';
import {
  buildFaieComparison,
  buildFaieInvestigation,
  emptyFaieState,
  ingestFaieObservation,
  publicFaieSnapshot,
  reconcileFaieSourceDimensions
} from './core.mjs';
import { collectFaieOfficialSources, faieCollectorConfigFromEnv } from './collectors.mjs';
import { openFaieLandHistory } from './land-history-ledger.mjs';

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return structuredClone(fallback);
  }
}

function writeJson(file, value) {
  ensureDir(path.dirname(file));
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

function appendJsonl(file, value) {
  ensureDir(path.dirname(file));
  fs.appendFileSync(file, JSON.stringify(value) + '\n');
}

function truthToEvidence(signal = {}) {
  const truth = String(signal.truth_state || '').toUpperCase();
  if (truth === 'CORROBORATED') return 'verified';
  if (truth === 'OBSERVED' || truth === 'CLOSED') return 'observed';
  if (truth === 'INFERRED') return 'modeled';
  return 'reported';
}

function radarSignalToObservation(signal = {}) {
  return {
    observation_id: signal.observation_id || ('radar:' + signal.signal_id),
    source_system: 'systemia_radar',
    source_family: signal.source_family || 'Systemia Radar',
    observed_at: signal.observed_at || signal.last_verified_at || new Date().toISOString(),
    region_keys: Array.isArray(signal.region_keys) && signal.region_keys.length ? signal.region_keys : ['global'],
    domains: Array.isArray(signal.domains) && signal.domains.length ? signal.domains : ['general'],
    kind: signal.kind || 'radar_signal',
    evidence_state: truthToEvidence(signal),
    reliability: Number.isFinite(Number(signal.reliability)) ? Number(signal.reliability) : 0.6,
    anomaly_score: Number.isFinite(Number(signal.materiality_score))
      ? Number(signal.materiality_score)
      : Number(signal.anomaly_score || 0),
    summary: signal.summary || '',
    provenance_refs: Array.isArray(signal.provenance_refs) ? signal.provenance_refs : [],
    correlation_keys: Array.isArray(signal.correlation_keys) ? signal.correlation_keys : [],
    facts: {
      radar_signal_id: signal.signal_id,
      radar_truth_state: signal.truth_state,
      radar_change_state: signal.change_state,
      radar_materiality_score: signal.materiality_score
    },
    metadata: {
      bridge: 'faie_radar_bridge'
    }
  };
}

export function investigationToMarkdown(investigation) {
  if (!investigation) return '';
  const lines = [
    '# FAIE Investigation',
    '',
    '**Question:** ' + investigation.scope.question,
    '',
    '**Status:** ' + investigation.status,
    '',
    '**Confidence:** ' + investigation.confidence,
    '',
    investigation.summary,
    '',
    '## Findings',
    ''
  ];

  if (!investigation.findings.length) {
    lines.push('No matching evidence cleared the investigation gate.', '');
  } else {
    investigation.findings.forEach((finding, index) => {
      lines.push(
        '### ' + (index + 1) + '. ' + finding.summary,
        '',
        '- Evidence state: ' + finding.evidence_state,
        '- Source family: ' + finding.source_family,
        '- Observed: ' + finding.observed_at,
        '- Dimensions: ' + finding.dimensions.join(', '),
        '- Regions: ' + finding.region_keys.join(', '),
        '- Signal score: ' + finding.signal_score,
        '- Relevance score: ' + finding.relevance_score,
        ''
      );
      if (finding.provenance_refs.length) {
        lines.push('Provenance:', '');
        finding.provenance_refs.forEach((ref) => lines.push('- ' + ref));
        lines.push('');
      }
    });
  }

  lines.push('## Unknowns', '');
  investigation.unknowns.forEach((item) => lines.push('- ' + item));
  lines.push('', '## Evidence needed', '');
  investigation.evidence_needed.forEach((item) => lines.push('- ' + item));
  lines.push('', '## Boundaries', '');
  investigation.boundaries.forEach((item) => lines.push('- ' + item));
  lines.push('');
  return lines.join('\n');
}

export function createFaieRuntime({
  stateDir = path.resolve('.runtime', 'faie'),
  intervalMs = Number(process.env.FAIE_INTERVAL_MS || 5 * 60 * 1000),
  radarResident = null,
  fetchImpl = globalThis.fetch,
  collectorConfig = faieCollectorConfigFromEnv()
} = {}) {
  ensureDir(stateDir);
  const stateFile = path.join(stateDir, 'state.json');
  const publicFile = path.join(stateDir, 'public-latest.json');
  const receiptsFile = path.join(stateDir, 'receipts.jsonl');
  const investigationsDir = path.join(stateDir, 'investigations');
  const comparisonsDir = path.join(stateDir, 'comparisons');

  // Previously ingested USDM rows used keyword matching on their cautionary
  // summaries. Reconcile only those rows on startup, before serving previews.
  const reconciliation = reconcileFaieSourceDimensions(readJson(stateFile, emptyFaieState()));
  let state = reconciliation.state;
  if (reconciliation.corrected) {
    appendJsonl(receiptsFile, {
      schema:'evercraft.faie.source-scope-repair.v1',
      corrected_signal_count:reconciliation.corrected,
      source_family:'us-drought-monitor-ndmc',
      reason:'drought_caveat_text_was_not_soil_evidence',
      created_at:new Date().toISOString(),
      decision_authority:false,
      publication_authority:false
    });
  }
  // Public official collector data are preserved as regional history only.
  // Never store coordinates submitted to public site/soil/forecast preview APIs.
  // The SQLite database lives in the same owner-managed state root as FAIE.
  let historyStore=null;
  let historyArchiveError=null;
  let historyBackfilled=0;
  try{
    historyStore=openFaieLandHistory({
      databasePath:path.join(stateDir,'history','faie-land-history.sqlite')
    });
    // Backfill previously admitted OFFICIAL observations on a restart.
    // The ledger's source/version keys make repeated restarts idempotent.
    for(const record of Object.values(state.observations||{})){
      try{
        const result=historyStore.archiveOfficialObservation(record);
        if(result.action==='archived')historyBackfilled++;
      }catch{
        // A damaged historical row is NOT promoted to source-backed history.
        historyArchiveError='some_prior_source_records_not_eligible_for_archival';
      }
    }
  }catch{
    historyArchiveError='land_history_database_unavailable';
  }
  let timer = null;
  let running = false;
  let collectorsQuiesced = false;
  let activeCycleDone = null;

  function persist() {
    writeJson(stateFile, state);
    writeJson(publicFile, publicFaieSnapshot(state));
  }

  function ingest(observation, options = {}) {
    const result = ingestFaieObservation(state, observation, options);
    state = result.state;
    if (result.decision?.receipt) appendJsonl(receiptsFile, result.decision.receipt);
    if (result.decision?.action === 'admitted') persist();
    return result.decision;
  }

  function preview(input, options = {}) {
    return buildFaieInvestigation(state, input, options).investigation;
  }
  function investigate(input, options = {}) {
    const result = buildFaieInvestigation(state, input, options);
    state = result.state;
    persist();
    appendJsonl(receiptsFile, result.receipt);
    ensureDir(investigationsDir);
    const safeId = result.investigation.investigation_id.replace(/[^a-zA-Z0-9._-]/g, '_');
    writeJson(path.join(investigationsDir, safeId + '.json'), result.investigation);
    fs.writeFileSync(
      path.join(investigationsDir, safeId + '.md'),
      investigationToMarkdown(result.investigation)
    );
    return result.investigation;
  }

  function previewComparison(input, options = {}) {
    return buildFaieComparison(state, input, options).comparison;
  }

  function compare(input, options = {}) {
    const result = buildFaieComparison(state, input, options);
    state = result.state;
    persist();
    appendJsonl(receiptsFile, result.receipt);
    ensureDir(comparisonsDir);
    const safeId = result.comparison.comparison_id.replace(/[^a-zA-Z0-9._-]/g, '_');
    writeJson(path.join(comparisonsDir, safeId + '.json'), result.comparison);
    return result.comparison;
  }

  function latestInvestigations(limit = 20) {
    return Object.values(state.investigations || {})
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, Math.max(1, Math.min(100, Number(limit) || 20)));
  }

  function getInvestigation(id) {
    return state.investigations?.[String(id || '')] || null;
  }

  function latestComparisons(limit = 20) {
    return Object.values(state.comparisons || {})
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, Math.max(1, Math.min(100, Number(limit) || 20)));
  }

  function getComparison(id) {
    return state.comparisons?.[String(id || '')] || null;
  }

  function snapshot(limit = 50) {
    return publicFaieSnapshot(state, { limit });
  }
  function historyForRegion(region,{limit=200}={}){
    if(!historyStore)throw new Error('land_history_database_unavailable');
    return {
      schema:'evercraft.faie.public-land-timeline.v1',
      geography_scope:'public named region, never an individual parcel or visitor site',
      land_id:'region:'+String(region),
      records:historyStore.listLand('region:'+String(region),{limit}),
      exhaustive_history:false,
      archival_content_rights:'public source metadata only; no scanned images reproduced',
      site_suitability_verdict:null,
      publication_authority:false,
      decision_authority:false
    };
  }
  function historyArchiveIntegrity(){
    return historyStore?historyStore.verifyChain():{ok:false,reason:'database_unavailable'};
  }
  function historyPublicRegions({limit=50}={}){
    if(!historyStore)throw new Error('land_history_database_unavailable');
    return {
      schema:'evercraft.faie.public-history-region-index.v1',
      regions:historyStore.listPublicRegions(limit),
      public_only:true,
      exhaustive_history:false,
      visitor_site_locations_persisted:false
    };
  }

  function health() {
    const collectorReceipts = Array.isArray(state.last_cycle?.official_collector_receipts)
      ? state.last_cycle.official_collector_receipts
      : [];
    const configuredCollectors = collectorReceipts.filter((row) => row.status !== 'disabled');
    const healthyCollectors = configuredCollectors.filter((row) => row.status === 'ok');
    const degradedCollectors = configuredCollectors.filter((row) => ['error', 'partial'].includes(row.status));
    return {
      schema: 'evercraft.faie.health.v1',
      ok: state.last_cycle?.status !== 'failed',
      degraded: state.last_cycle?.status === 'partial' || degradedCollectors.length > 0,
      resident: Boolean(timer),
      running,
      interval_ms: Math.max(60_000, Number(intervalMs) || 5 * 60 * 1000),
      signal_count: Object.keys(state.signals || {}).length,
      observation_count: Object.keys(state.observations || {}).length,
      investigation_count: Object.keys(state.investigations || {}).length,
      comparison_count: Object.keys(state.comparisons || {}).length,
      radar_bridge: Boolean(radarResident),
      official_collectors: {
        enabled: Boolean(collectorConfig?.enabled),
        nws_enabled: Boolean(collectorConfig?.nws_enabled),
        region_profile_id: collectorConfig?.region_profile?.profile_id || null,
        usgs_water_site_count: Array.isArray(collectorConfig?.usgs_water_sites) ? collectorConfig.usgs_water_sites.length : 0,
        nwps_gauge_count: Array.isArray(collectorConfig?.nwps_gauges) ? collectorConfig.nwps_gauges.length : 0,
        configured_source_count: configuredCollectors.length,
        healthy_source_count: healthyCollectors.length,
        degraded_source_count: degradedCollectors.length
      },
      last_cycle: state.last_cycle || null,
      decision_authority: false,
      publication_authority: false,
      land_history_archive:{
        status:historyStore?(historyArchiveError?'degraded':'active'):'unavailable',
        ...(historyStore?historyStore.stats():{}),
        backfilled_existing_public_records:historyBackfilled,
        warning:historyArchiveError,
        public_region_history_only:true,
        visitor_point_queries_persisted:false,
        owner_managed_storage_required_for_durable_retention:true
      }
    };
  }

  async function runOnce({ externalObservations = [] } = {}) {
    if (collectorsQuiesced) return {
      schema: 'evercraft.faie.cycle-receipt.v1', status:'skipped',
      reason:'collector_authority_quiesced', created_at:new Date().toISOString()
    };
    if (running) {
      return {
        schema: 'evercraft.faie.cycle-receipt.v1',
        status: 'skipped',
        reason: 'cycle_already_running',
        created_at: new Date().toISOString()
      };
    }

    running = true;
    let resolveCycle;
    activeCycleDone = new Promise(resolve=>{resolveCycle=resolve});
    const startedAt = new Date().toISOString();
    let admitted = 0;
    let deduped = 0;
    let ignored = 0;
    let radarSignalsSeen = 0;
    let historicalRecordsArchived = 0;
    let historicalRecordsDeduped = 0;
    const errors = [];

    try {
      let officialCollectorRun = { observations: [], receipts: [] };
      try {
        officialCollectorRun = await collectFaieOfficialSources({
          fetchImpl,
          checkedAt: startedAt,
          config: collectorConfig
        });
      } catch (error) {
        errors.push('official_collectors: ' + (error instanceof Error ? error.message : String(error)));
      }

      const observations = [
        ...(officialCollectorRun.observations || []),
        ...externalObservations
      ];

      if (radarResident && typeof radarResident.latest === 'function') {
        try {
          const latest = radarResident.latest();
          const radarSignals = Array.isArray(latest?.signals) ? latest.signals : [];
          radarSignalsSeen = radarSignals.length;
          observations.push(...radarSignals.map(radarSignalToObservation));
        } catch (error) {
          errors.push('radar_bridge: ' + (error instanceof Error ? error.message : String(error)));
        }
      }

      const officialObservations=new Set(officialCollectorRun.observations||[]);
      for (const observation of observations) {
        try {
          const decision = ingest(observation);
          if (decision.action === 'admitted') admitted += 1;
          else if (decision.action === 'deduped') deduped += 1;
          else ignored += 1;
          // The source comes from our official poller, NOT public visitor
          // payloads, Radar, unreviewed external intake, or a private scan.
          if(officialObservations.has(observation) &&
             ['admitted','deduped'].includes(decision.action)){
            if(!historyStore){
              errors.push('history_archive: unavailable');
            }else{
              try{
                const archived=historyStore.archiveOfficialObservation(observation,{collectedAt:startedAt});
                if(archived.action==='archived')historicalRecordsArchived++;
                if(archived.action==='deduped')historicalRecordsDeduped++;
              }catch{
                errors.push('history_archive: official_record_not_archived');
              }
            }
          }
        } catch (error) {
          errors.push(error instanceof Error ? error.message : String(error));
        }
      }

      const finishedAt = new Date().toISOString();
      const receipt = {
        schema: 'evercraft.faie.cycle-receipt.v1',
        status: errors.length || (officialCollectorRun.receipts || []).some((row) => ['error', 'partial'].includes(row.status)) ? 'partial' : 'ok',
        started_at: startedAt,
        finished_at: finishedAt,
        radar_signals_seen: radarSignalsSeen,
        official_observations_seen: officialCollectorRun.observations?.length || 0,
        official_collector_receipts: officialCollectorRun.receipts || [],
        external_observations_seen: externalObservations.length,
        admitted,
        deduped,
        ignored,
        historical_records_archived:historicalRecordsArchived,
        historical_records_deduped:historicalRecordsDeduped,
        errors,
        publication_authority: false,
        decision_authority: false
      };
      state.last_cycle = receipt;
      appendJsonl(receiptsFile, receipt);
      persist();
      return receipt;
    } finally {
      running = false;
      activeCycleDone = null;
      resolveCycle();
    }
  }

  function start() {
    if (timer || collectorsQuiesced) return;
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

  // One-way collector fence for shutdown/handoff. Does not transfer filesystem
  // ownership or fence other runtime writers; caller must separately do that.
  async function quiesceCollectors() {
    collectorsQuiesced = true;
    stop();
    await activeCycleDone;
    return {collector_cycles_drained:true,collector_restart_allowed:false};
  }

  persist();

  return {
    ingest,
    preview,
    investigate,
    previewComparison,
    compare,
    latestInvestigations,
    getInvestigation,
    latestComparisons,
    getComparison,
    snapshot,
    health,
    runOnce,
    start,
    stop,
    quiesceCollectors,
    historyForRegion,
    historyPublicRegions,
    historyArchiveIntegrity,
    close(){stop();historyStore?.close()},
    markdown: investigationToMarkdown
  };
}
