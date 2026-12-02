// Source-only, read-only evidence classifier. Never authorizes a release.
export function classifyRecoveryReceipt(receipt, nowMs, maxAgeMs) {
  const hold = reason => ({status:'hold',reason,scoped_recovery:'unverified',application_semantics:'unverified',company_recovery:'unverified',release_authorized:false});
  if (!Number.isFinite(nowMs) || !Number.isFinite(maxAgeMs) || maxAgeMs <= 0) return hold('invalid_freshness_policy');
  if (!receipt || receipt.schema !== 'evercraft.systemia.recovery-observation.v1') return hold('missing_or_invalid_receipt');
  const observed = Date.parse(receipt.observed_at);
  if (!Number.isFinite(observed) || observed > nowMs || nowMs-observed > maxAgeMs) return hold('stale_or_invalid_observation');
  if (receipt.evidence_kind !== 'owner_verified_rehearsal' || receipt.production_connections !== 0 || receipt.production_cutover !== false) return hold('invalid_evidence_boundary');
  const s = receipt.scope;
  if (!s || !Number.isSafeInteger(s.discovered_sqlite) || !Number.isSafeInteger(s.restored_sqlite) ||
      s.discovered_sqlite < 1 || s.restored_sqlite < 1 || s.restored_sqlite > s.discovered_sqlite ||
      !Number.isSafeInteger(s.organism_files) || s.organism_files < 1 ||
      !Number.isSafeInteger(s.organism_directories) || s.organism_directories < 1) return hold('invalid_scope');
  if (receipt.local_integrity !== true || receipt.encrypted !== true || receipt.independent_device !== true ||
      receipt.destination_checksum !== true || receipt.independent_decryption !== true ||
      receipt.isolated_restore !== true) return hold('scoped_recovery_evidence_incomplete');
  const q = receipt.static_read_queries;
  if (!q || ![q.candidates,q.prepared,q.executed,q.compile_only,q.unresolved].every(n=>Number.isSafeInteger(n)&&n>=0) ||
      q.prepared > q.candidates || q.executed+q.compile_only > q.prepared ||
      q.unresolved !== 0 || q.prepared !== q.candidates || q.executed+q.compile_only !== q.prepared ||
      q.candidates === 0) return hold('static_query_evidence_incomplete');
  return {status:'scoped_recovery_observed',reason:'separate_release_gates_required',
    scoped_recovery:'owner_reported_verified',sqlite_restored:s.restored_sqlite,sqlite_discovered:s.discovered_sqlite,
    static_queries_prepared:q.prepared,static_queries_executed:q.executed,static_queries_compile_only:q.compile_only,
    application_semantics:'unverified',company_recovery:'unverified',release_authorized:false,
    receipt_authenticity:'not_independently_verified'};
}

export function selfTest() {
  const now = Date.parse('2026-01-01T00:00:00Z'), age=3600000;
  const r={schema:'evercraft.systemia.recovery-observation.v1', observed_at:new Date(now).toISOString(),
    evidence_kind:'owner_verified_rehearsal',production_connections:0,production_cutover:false,
    scope:{discovered_sqlite:9,restored_sqlite:2,organism_files:287,organism_directories:44},
    local_integrity:true,encrypted:true,independent_device:true,destination_checksum:true,independent_decryption:true,isolated_restore:true,
    static_read_queries:{candidates:9,prepared:9,executed:8,compile_only:1,unresolved:0}};
  const check=(value,reason)=>{if(!value)throw Error(reason);};
  const good=classifyRecoveryReceipt(r,now,age);
  check(good.status==='scoped_recovery_observed'&&good.release_authorized===false&&good.application_semantics==='unverified','positive scope');
  const cases=[
    [null,'missing_or_invalid_receipt'],[{...r,observed_at:'invalid'},'stale_or_invalid_observation'],
    [{...r,observed_at:new Date(now-age-1).toISOString()},'stale_or_invalid_observation'],
    [{...r,observed_at:new Date(now+1).toISOString()},'stale_or_invalid_observation'],
    [{...r,production_connections:1},'invalid_evidence_boundary'],
    [{...r,independent_device:false},'scoped_recovery_evidence_incomplete'],
    [{...r,independent_decryption:false},'scoped_recovery_evidence_incomplete'],
    [{...r,scope:{...r.scope,restored_sqlite:10}},'invalid_scope'],
    [{...r,static_read_queries:{...r.static_read_queries,executed:9}},'static_query_evidence_incomplete'],
    [{...r,static_read_queries:{...r.static_read_queries,unresolved:1}},'static_query_evidence_incomplete'],
    [{...r,static_read_queries:{candidates:0,prepared:0,executed:0,compile_only:0,unresolved:0}},'static_query_evidence_incomplete']
  ];
  for(const [v,reason] of cases){const result=classifyRecoveryReceipt(v,now,age);check(result.status==='hold'&&result.reason===reason&&result.release_authorized===false,reason);}
  check(classifyRecoveryReceipt(r,now,0).reason==='invalid_freshness_policy','freshness policy');
  return cases.length+2;
}
