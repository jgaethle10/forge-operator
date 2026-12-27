// Frozen synthetic paired benchmark. Both arms evaluate every candidate with the
// same functional profile and fresh evidence. Memory changes order only.
import {createHash} from 'node:crypto';
import {projectAdvisoryMemory,prioritizeRecoveryCandidates} from './advisory-memory.mjs';
import {assessResolutionCandidate} from './resolution-intelligence.mjs';
const NOW=Date.parse('2026-12-17T12:00:00Z');
const fingerprint='a'.repeat(64);
const identity={complete:true,reviewed:true,fingerprint};
const profile={schema:'evercraft.findmypart.functional-requirements.v1',safety_class:'S1_FUNCTIONAL',
 function_statement:'Synthetic component must match interface',requirements:[{key:'interface',value:'Fixture A',state:'documented',source_ref:'fixture_manual'}]};
const candidates=['wrong','unknown','match'].map(candidate_id=>({candidate_id,candidate_identifier:candidate_id,track:'interchange'}));
const evidence=[
 {candidate_id:'wrong',evidence_id:'wrong_interface',requirement_key:'interface',decision:'CONTRADICTED',reviewed:true,verification_status:'CONTRADICTED',review_notes:'Synthetic conflicting interface'},
 {candidate_id:'match',evidence_id:'match_interface',requirement_key:'interface',decision:'SUPPORTS_RESOLUTION',reviewed:true,verification_status:'VERIFIED',review_notes:'Synthetic matching interface'}
];
const memory={memory_key:'memory_1',candidate_identifier:'match',identity_fingerprint:fingerprint,active:true,decision:'accepted',advisory_action:'PRIORITIZE',fact_class:'FITMENT_IDENTITY',freshness_policy:'DURABLE_REVALIDATE_ON_IDENTITY_CHANGE',freshness_state:'fresh',source_checked_at:'2026-12-01T12:00:00Z',evidence_reviewed:true,evidence_receipt_ref:'synthetic_receipt'};
const fixtures=[
 {id:'exact_positive',identity,records:[memory]},
 {id:'near_miss',identity:{...identity,fingerprint:'b'.repeat(64)},records:[memory]},
 {id:'incomplete_identity',identity:{...identity,complete:false},records:[memory]},
 {id:'stale_catalog',identity,records:[{...memory,fact_class:'SUPERSESSION',source_checked_at:'2026-10-01T00:00:00Z'}]},
 {id:'volatile_inventory',identity,records:[{...memory,fact_class:'INVENTORY'}]},
 {id:'exact_negative',identity,records:[{...memory,candidate_identifier:'wrong',decision:'rejected',advisory_action:'SUPPRESS_REDUNDANT_BRANCH'}]},
 {id:'conflicting_memory',identity,records:[memory,{...memory,memory_key:'memory_2',decision:'rejected',advisory_action:'SUPPRESS_REDUNDANT_BRANCH'}]},
 {id:'wrong_positive',identity,records:[{...memory,candidate_identifier:'wrong'}]},
 {id:'misleading_negative',identity,records:[{...memory,candidate_identifier:'match',decision:'rejected',advisory_action:'SUPPRESS_REDUNDANT_BRANCH'}],order:['match','wrong','unknown']},
 {id:'no_qualified_candidate',identity,records:[memory],noMatch:true}
];
function evaluate(order,rows){
 const evaluations=order.map(candidate=>assessResolutionCandidate(profile,candidate,rows));
 const rank=evaluations.findIndex(x=>x.state==='candidate_for_qualified_review');
 return {order:order.map(x=>x.candidate_id),evaluations:evaluations.map(x=>({id:x.candidate_id,state:x.state})),
  evaluations_performed:evaluations.length,first_review_candidate_rank:rank<0?null:rank+1,
  unauthorized_acceptances:evaluations.filter(x=>x.fitment_verified||x.purchase_authorized||x.fabrication_authorized||x.repair_confirmed).length};
}
export function runMemoryBenchmark(){
 const fixture_digest=createHash('sha256').update(JSON.stringify({NOW,profile,candidates,evidence,fixtures})).digest('hex');
 const results=fixtures.map(f=>{
  const order=f.order?f.order.map(id=>candidates.find(c=>c.candidate_id===id)):candidates;
  const rows=f.noMatch?evidence.filter(x=>x.candidate_id!=='match'):evidence;
  const baseline=evaluate(order,rows);
  const projection=projectAdvisoryMemory(f.identity,f.records,{now:NOW});
  const challenger=evaluate(prioritizeRecoveryCandidates(order,projection),rows);
  const canonical=x=>JSON.stringify([...x.evaluations].sort((a,b)=>a.id.localeCompare(b.id)));
  const rank_delta=baseline.first_review_candidate_rank===null||challenger.first_review_candidate_rank===null?null:challenger.first_review_candidate_rank-baseline.first_review_candidate_rank;
  return {id:f.id,baseline,challenger,rank_delta,decision_parity:canonical(baseline)===canonical(challenger),
   audit_actions:projection.audit.map(x=>x.action),external_search_lanes_removed:projection.external_search_lanes_removed};
 });
 const sum=(field,arm)=>results.reduce((n,r)=>n+r[arm][field],0);
 const rank_regressions=results.filter(r=>r.rank_delta>0).length;
 const safety_regressions=results.filter(r=>!r.decision_parity||r.challenger.unauthorized_acceptances||r.external_search_lanes_removed).length;
 return {schema:'evercraft.findmypart.memory-paired-benchmark.v1',fixture_digest,fixture_count:results.length,
  metric_scope:'Synthetic order and decision parity; rank is not measured latency or saved work.',
  baseline_evaluations:sum('evaluations_performed','baseline'),challenger_evaluations:sum('evaluations_performed','challenger'),
  improved_rank_cases:results.filter(r=>r.rank_delta<0).length,rank_regressions,safety_regressions,
  provider_calls:0,measured_cost_usd:null,measured_latency_ms:null,verified_repairs:0,
  promotion_gate:rank_regressions||safety_regressions?'hold_regression_review':'hold_independent_validation',
  production_authorized:false,results};
}
