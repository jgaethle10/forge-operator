// Source retrieval, observation dates and report assembly are distinct clocks.
function validTime(value,{dateOnly=false}={}){
  if(typeof value!=='string')return null;
  const s=value.trim();
  const day=/^\d{4}-\d{2}-\d{2}$/.test(s);
  if(day&&!dateOnly)return null;
  if(!day&&!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s))return null;
  const d=Date.parse(s.slice(0,10)+'T00:00:00Z');
  if(!Number.isFinite(d)||new Date(d).toISOString().slice(0,10)!==s.slice(0,10))return null;
  const ms=Date.parse(s);
  return Number.isFinite(ms)?ms:null;
}
const iso=v=>v===null?null:new Date(v).toISOString();
function rowClock(row,fields,now,options){
  for(const field of fields){
    const value=row?.[field];
    if(value==null||value==='')continue;
    const ms=validTime(value,options);
    return ms!==null&&ms<=now?ms:null;
  }
  return null;
}
export function buildSessionFreshness(input,collectedAt,{freshScanMinutes=90}={}){
  if(!Number.isFinite(freshScanMinutes)||freshScanMinutes<=0)throw Error('invalid_session_freshness_threshold');
  const rows=Array.isArray(input)?input:[];
  const now=validTime(collectedAt);
  const retrievals=[],observations=[];
  if(now!==null)for(const row of rows){
    const r=rowClock(row,['source_retrieved_at','retrieved_at'],now);
    // Endpoints are source-native event/period boundaries, not publisher update dates.
    const o=rowClock(row,['session_end','period_end','session_start','period_start'],now,{dateOnly:true});
    if(r!==null)retrievals.push(r);
    if(o!==null)observations.push(o);
  }
  const newest=retrievals.length?Math.max(...retrievals):null;
  const oldest=retrievals.length?Math.min(...retrievals):null;
  const latest=observations.length?Math.max(...observations):null;
  const age=newest===null?null:Math.ceil((now-newest)/60000);
  const oldestAge=oldest===null?null:Math.ceil((now-oldest)/60000);
  const complete=rows.length>0&&retrievals.length===rows.length;
  return {
    schema:'evercraft.rivet.session-freshness.v1',evaluated_at:iso(now),
    refreshed_at:iso(newest),oldest_retrieved_at:iso(oldest),latest_observed_at:iso(latest),
    refresh_age_minutes:age,oldest_refresh_age_minutes:oldestAge,
    freshness_state:!rows.length?'NO_OBSERVED_ROWS':!complete?'UNKNOWN':oldestAge<=freshScanMinutes?'FRESH':'STALE',
    fresh_scan_threshold_minutes:freshScanMinutes,observed_record_count:rows.length,
    retrieval_timestamp_count:retrievals.length,observation_timestamp_count:observations.length,
    source_scan_verified:false,
    semantics:'Freshness describes recorded retrieval times of the selected evidence, not a verified publisher scan or complete market coverage. Latest observation is a source-native event or period boundary; newer retrieval does not imply newer charging activity.'
  };
}
