// Aggregate-only evidence for the existing independent historical release gate.
// Do not copy raw upstream receipts, URLs, private queries, filesystem paths or errors.
const count = v => Number.isSafeInteger(v) && v >= 0 ? v : null;
const bool = v => typeof v === 'boolean' ? v : null;
const oneOf = (v, choices) => choices.includes(v) ? v : null;

export function projectLandHistoryHealth(health) {
  const h = health?.land_history_archive;
  const c = health?.official_collectors;
  const cycle = health?.last_cycle;
  const evidence = {
    archive_status: oneOf(h?.status, ['active','degraded','unavailable']),
    archived_records: count(h?.archived_records),
    public_regions: count(h?.public_regions),
    backfilled_records: count(h?.backfilled_existing_public_records),
    archive_warning: oneOf(h?.warning, [
      'some_prior_source_records_not_eligible_for_archival',
      'land_history_database_unavailable'
    ]),
    collectors_enabled: bool(c?.enabled),
    configured_sources: count(c?.configured_source_count),
    healthy_sources: count(c?.healthy_source_count),
    degraded_sources: count(c?.degraded_source_count),
    cycle_status: oneOf(cycle?.status, ['ok','partial','failed']),
    official_observations_seen: count(cycle?.official_observations_seen),
    historical_records_archived: count(cycle?.historical_records_archived),
    historical_records_deduped: count(cycle?.historical_records_deduped)
  };
  // These are observed conditions, not a determination of root cause.
  const conditions = [];
  if(evidence.archive_status !== 'active') conditions.push('archive_active_not_verified');
  if(evidence.archived_records === null) conditions.push('archive_count_unreported_or_invalid');
  if(evidence.archived_records === 0) conditions.push('archive_empty');
  if(evidence.collectors_enabled === false) conditions.push('collectors_reported_disabled');
  if(evidence.cycle_status === null) conditions.push('cycle_receipt_not_observed');
  if(evidence.degraded_sources > 0) conditions.push('collector_degradation_reported');
  if(evidence.official_observations_seen === 0) conditions.push('cycle_reported_zero_official_observations');
  if(evidence.official_observations_seen > 0 &&
     evidence.historical_records_archived === 0 &&
     evidence.historical_records_deduped === 0)
    conditions.push('cycle_observations_without_recorded_archive_actions');
  if(evidence.archived_records === 0 &&
     (evidence.historical_records_archived > 0 || evidence.historical_records_deduped > 0))
    conditions.push('archive_count_and_cycle_actions_disagree');
  return { ...evidence, observed_conditions:conditions, root_cause_verified:false };
}
