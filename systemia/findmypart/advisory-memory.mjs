// Pure advisory-memory projection; caller must supply privately authorized reviewed records.
// A remembered candidate is not fitment evidence, current stock, a repair outcome or purchasing authority.
const FACTS=Object.freeze({FITMENT_IDENTITY:365,GEOMETRY:365,SUPERSESSION:30,CATALOG_MAPPING:90,SOURCE_EXISTENCE:7,PRICE:0,INVENTORY:0,VENDOR_AVAILABILITY:0,OTHER:0});
const POLICIES=Object.freeze({DURABLE_REVALIDATE_ON_IDENTITY_CHANGE:365,REVALIDATE_365D:365,REVALIDATE_90D:90,REVALIDATE_30D:30,REVALIDATE_7D:7,ALWAYS_REVALIDATE:0});
const DAY=86400000;
const token=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function time(v){return typeof v==='string'&&v.trim()?Date.parse(v):NaN}
export function projectAdvisoryMemory(identity,records,{now=Date.now()}={}){
 if(!Number.isFinite(now)||!Array.isArray(records)||records.length>500)throw Error('bounded_memory_input_required');
 const validIdentity=identity?.complete===true&&identity?.reviewed===true&&hash(identity.fingerprint);
 const suggestions=[],audit=[],seen=new Set();
 for(const row of records){
  if(!token(row?.memory_key)||!token(row?.candidate_identifier)||seen.has(row.memory_key))throw Error('invalid_or_duplicate_memory_reference');
  seen.add(row.memory_key);
  let action='IGNORED_IDENTITY_MISMATCH',reason='Incomplete or different exact identity';
  if(row.active!==true){action='IGNORED_INACTIVE';reason='Memory not active'}
  else if(validIdentity&&row.identity_fingerprint===identity.fingerprint){
   const checked=time(row.source_checked_at),due=time(row.revalidate_after);
   const fact=Object.hasOwn(FACTS,row.fact_class)?FACTS[row.fact_class]:0;
   const policy=Object.hasOwn(POLICIES,row.freshness_policy)?POLICIES[row.freshness_policy]:0;
   const horizon=Math.min(fact,policy)*DAY;
   const needsRecheck=row.freshness_state!=='fresh'||!Number.isFinite(checked)||checked>now||horizon===0||now-checked>=horizon||
    (row.revalidate_after!==undefined&&(!Number.isFinite(due)||due<=now))||row.evidence_reviewed!==true||!token(row.evidence_receipt_ref);
   if(needsRecheck){action='FORCED_REVALIDATION';reason='Evidence stale, volatile, unreviewed or missing receipt'}
   else if(row.decision==='accepted'&&row.advisory_action==='PRIORITIZE'){action='PRIORITIZED';reason='Exact identity and fresh reviewed evidence'}
   else if(row.decision==='rejected'&&row.advisory_action==='SUPPRESS_REDUNDANT_BRANCH'&&['FITMENT_IDENTITY','GEOMETRY'].includes(row.fact_class)){
    action='DEPRIORITIZED';reason='Exact identity with reviewed incompatibility; branch retained'
   }else{action='KEPT_CONDITIONAL';reason='Uncertain or non-durable decision'}
   suggestions.push({memory_key:row.memory_key,candidate_identifier:row.candidate_identifier,action,requires_revalidation:action==='FORCED_REVALIDATION',
    fresh_compatibility_check_required:true,source_revalidated:false});
  }
  audit.push({memory_key:row.memory_key,candidate_identifier:row.candidate_identifier,action,reason});
 }
 return {schema:'evercraft.findmypart.advisory-memory-projection.v1',identity_eligible:validIdentity,suggestions,audit,
  external_search_lanes_removed:0,fitment_verified:false,inventory_verified:false,repair_confirmed:false,memory_written:false,purchase_authorized:false};
}
// Reorder existing candidates only; never omit a candidate or introduce one from memory.
export function prioritizeRecoveryCandidates(candidates,projection){
 if(!Array.isArray(candidates)||candidates.length>500||projection?.schema!=='evercraft.findmypart.advisory-memory-projection.v1')throw Error('bounded_candidates_required');
 const ids=new Set();
 for(const c of candidates){if(!token(c?.candidate_identifier)||ids.has(c.candidate_identifier))throw Error('invalid_or_duplicate_candidate');ids.add(c.candidate_identifier)}
 const scores=new Map();
 for(const s of projection.suggestions){
  const rank=s.action==='DEPRIORITIZED'?2:s.action==='PRIORITIZED'?0:1;
  // Contradictory memory cannot promote a candidate.
  scores.set(s.candidate_identifier,Math.max(scores.get(s.candidate_identifier)??rank,rank));
 }
 return candidates.map((candidate,index)=>({candidate,index})).sort((a,b)=>(scores.get(a.candidate.candidate_identifier)??1)-(scores.get(b.candidate.candidate_identifier)??1)||a.index-b.index).map(x=>x.candidate);
}
