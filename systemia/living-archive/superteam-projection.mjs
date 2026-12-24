// Adapter for SUPERTEAM historical-work-review output (PR #2802).
// No archive reads, persistent writes, runtime admission or network access.
// The authorized custody resolver must supply source positions and redaction;
// the crosswalk's row ordering and serialized-object hash are not original byte proof.
const TOKEN=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const HASH=/^[a-f0-9]{64}$/;
const tok=x=>typeof x==='string'&&TOKEN.test(x);
const digest=x=>typeof x==='string'&&HASH.test(x);
const text=x=>typeof x==='string'&&x.length<=240&&!/[\x00-\x1f]/.test(x);
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
const issue=x=>typeof x==='string'&&(!x||/^https:\/\/github\.com\/jgaethle10\/[A-Za-z0-9_.-]+\/issues\/[1-9]\d*$/.test(x));
const kinds=new Map([['AgentWorkTrace','AgentWorkTrace'],['AgentMemoryExecutionReceipt','ExecutionReceipt']]);
const projectionFields=['record_id','source_stream','source_sequence','archive_ref','record_sha256','record_date','project','system','capability','decision_ref','github_issue','workflow_ref','privacy','source_order_receipt'];
function valid(p){return p&&Object.keys(p).length===projectionFields.length&&projectionFields.every(k=>Object.hasOwn(p,k))&&
 [p.record_id,p.source_stream,p.archive_ref,p.source_order_receipt].every(tok)&&digest(p.record_sha256)&&Number.isSafeInteger(p.source_sequence)&&p.source_sequence>=0&&date(p.record_date)&&
 [p.project,p.system,p.capability].every(text)&&[p.decision_ref,p.workflow_ref].every(x=>x===''||tok(x))&&issue(p.github_issue)&&p.privacy==='approved_internal_metadata';}
export async function projectHistoricalWork(review,{resolveApprovedPosition}={}){
 if(!review||review.schema!=='evercraft.superteam.historical-work-review.v1'||review.execution_authorized!==false||
 !Array.isArray(review.rows)||review.rows.length>10000||typeof resolveApprovedPosition!=='function')throw Error('invalid_crosswalk_or_resolver');
 const sourceIds=new Set();
 for(const r of review.rows){
  if(!r||!kinds.has(r.source_entity)||typeof r.record_id!=='string'||!r.record_id||r.record_id.length>240||!Array.isArray(r.versions)||!r.versions.length||r.versions.length>32||r.execution_authorized!==false)throw Error('invalid_crosswalk_row');
  const k=JSON.stringify([r.source_entity,r.record_id]);if(sourceIds.has(k))throw Error('duplicate_crosswalk_identity');sourceIds.add(k);
  for(const v of r.versions)if(!digest(v?.record_sha256)||!Array.isArray(v.snapshot_sha256_refs)||!v.snapshot_sha256_refs.length||v.snapshot_sha256_refs.length>32||!v.snapshot_sha256_refs.every(digest))throw Error('invalid_crosswalk_version');
 }
 const candidates=[],custody=new Map(),holds={conflicting_versions:0,sample_record:0,position_or_privacy_unverified:0,resolver_unavailable:0,identity_or_position_collision:0};
 for(const r of review.rows){
  if(r.versions.length!==1||r.state!=='historical_record_review_required'){holds.conflicting_versions++;continue}
  const v=r.versions[0];if(v.source_is_sample!==false){holds.sample_record++;continue}
  let p;try{p=await resolveApprovedPosition({source_entity:r.source_entity,source_record_id:r.record_id,serialized_record_sha256:v.record_sha256,snapshot_sha256_refs:[...v.snapshot_sha256_refs]})}catch{holds.resolver_unavailable++;continue}
  // Resolver returns a custody-bound projection, not raw original fields.
  // Its digest must be the archive owner's verified record representation;
  // it need not be the crosswalk's serialized-object digest.
  if(!valid(p)){holds.position_or_privacy_unverified++;continue}
  const projected={record_id:p.record_id,source_stream:p.source_stream,source_sequence:p.source_sequence,
   record_type:kinds.get(r.source_entity),record_date:p.record_date,archive_ref:p.archive_ref,record_sha256:p.record_sha256,
   privacy:p.privacy,project:p.project,system:p.system,capability:p.capability,decision_ref:p.decision_ref,
   category:r.source_entity==='AgentMemoryExecutionReceipt'?'receipt':'other',verification_ref:'',
   verification_status:'unverified',state:'raw_history',decision_status:'not_applicable',
   next_action:'Review original evidence and reconcile existing work',github_issue:p.github_issue,workflow_ref:p.workflow_ref,receipt_refs:[]};
  candidates.push(projected);custody.set(projected,p.source_order_receipt);
 }
 const keys=new Map(),positions=new Map();
 for(const r of candidates){const k=JSON.stringify([r.source_stream,r.record_id]),p=JSON.stringify([r.source_stream,r.source_sequence]);keys.set(k,(keys.get(k)||0)+1);positions.set(p,(positions.get(p)||0)+1)}
 const records=candidates.filter(r=>{const ok=keys.get(JSON.stringify([r.source_stream,r.record_id]))===1&&positions.get(JSON.stringify([r.source_stream,r.source_sequence]))===1;if(!ok)holds.identity_or_position_collision++;return ok});
 // Sort only by custody-supplied source sequence; no cross-stream chronology claimed.
 records.sort((a,b)=>(a.source_stream<b.source_stream?-1:a.source_stream>b.source_stream?1:0)||a.source_sequence-b.source_sequence);
 return {projection:{schema:'evercraft.archive.projection.v1',records},report:{schema:'evercraft.archive.crosswalk-projection-report.v1',input_rows:review.rows.length,projected_rows:records.length,holds,custody_refs:records.map(r=>({source_stream:r.source_stream,record_id:r.record_id,source_sequence:r.source_sequence,source_order_receipt:custody.get(r)})),authority:'historical_read_only',coverage_verified:false,execution_verified:false,admitted_count:0}};
}
