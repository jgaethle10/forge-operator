// Bounded diagnostics for the existing FAIE public acceptance gate.
// Never log source URLs, full findings, questions, coordinates or arbitrary provider text.
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const token=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9_-]{0,79}$/.test(v)?v:null;
const tokens=v=>Array.isArray(v)?[...new Set(v.slice(0,100).map(token).filter(Boolean))].slice(0,30):[];
const rows=v=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)):[];
const linked=row=>Array.isArray(row.provenance_refs)&&row.provenance_refs.some(ref=>typeof ref==='string'&&/^https?:\/\//.test(ref));
export function summarizeWaterGate(health,investigation){
 const c=health?.official_collectors??{};
 const findings=rows(investigation?.findings);
 const water=findings.filter(row=>Array.isArray(row.dimensions)&&row.dimensions.includes('water'));
 const waterLinked=water.filter(linked);
 const coverage=investigation?.coverage??{};
 const horizon=coverage.horizon_days;
 const configKnown=count(c.usgs_water_site_count)!==null&&count(c.nwps_gauge_count)!==null;
 const missingWater=water.length===0;
 return {
  schema:'evercraft.faie.water-gate-diagnostic.v1',
  collectors:{
   enabled:typeof c.enabled==='boolean'?c.enabled:null,
   region_profile_id:token(c.region_profile_id),
   configured:count(c.configured_source_count),
   healthy:count(c.healthy_source_count),
   degraded:count(c.degraded_source_count),
   usgs_sites:count(c.usgs_water_site_count),
   nwps_gauges:count(c.nwps_gauge_count)
  },
  investigation:{
   findings:findings.length,water_findings:water.length,water_source_linked:waterLinked.length,
   source_families:tokens(findings.map(x=>x.source_family)),
   covered_dimensions:tokens(coverage.covered_dimensions),
   missing_dimensions:tokens(coverage.missing_dimensions),
   horizon_days:Number.isInteger(horizon)&&horizon>=1&&horizon<=3650?horizon:null,
   returned_result_cap_reached:findings.length===20,
   water_acquisition_requested:rows(investigation?.evidence_acquisition_queue).some(x=>x.dimension==='water')
  },
  observed_condition:missingWater?'no_returned_water_findings':waterLinked.length===0?'returned_water_missing_source_link':'water_findings_with_source_link',
  review_hint:missingWater?(c.enabled===false?'check_disabled_collectors':configKnown&&c.usgs_water_site_count===0&&c.nwps_gauge_count===0?'check_unconfigured_gauges_and_other_water_sources':'inspect_private_collector_receipts_freshness_region_relevance_and_rank_cutoff'):waterLinked.length===0?'inspect_source_lineage':'retain_existing_acceptance_checks',
  root_cause_verified:false,release_authority:false
 };
}
