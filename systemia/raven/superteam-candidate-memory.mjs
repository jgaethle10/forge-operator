// Candidate-only public context binding. No private grants, model inference, memory writes, or mission execution.
import {createHash} from 'node:crypto';
import {EvercraftContextFabric} from '../context-fabric/fabric.mjs';
import {compileCandidateProfile} from './superteam-candidate-compiler.mjs';
const sha=s=>'sha256:'+createHash('sha256').update(s).digest('hex');
export function projectPacket(packet,{query,namespaces,at}){
 const instant=Date.parse(at);
 if(!Number.isFinite(instant)||!packet||!Array.isArray(packet.results)||packet.query_persisted!==false||packet.evidence_states!==null)throw Error('context_packet_binding_failure');
 const {receipt_hash,...body}=packet;
 if(receipt_hash!==sha(JSON.stringify(body))||packet.schema!=="evercraft.context.packet.v1"||packet.actor_ref!==null||packet.query!==query||packet.queried_at!==at||JSON.stringify(packet.namespaces)!==JSON.stringify([...namespaces].sort())||packet.include_history!==false||packet.authority_filter_applied!==true||packet.result_count!==packet.results?.length||packet.results.length>6||packet.max_results!==6||packet.max_chars!==6000)throw Error("context_packet_binding_failure");
 // Match the existing Fabric retrieval contract and its serialized-result accounting.
 if(packet.retrieval_mode!=='deterministic_lexical_metadata_v1'||packet.semantic_embedding_used!==false||!Number.isSafeInteger(packet.context_chars)||packet.context_chars<0||packet.context_chars>packet.max_chars||packet.context_chars!==packet.results.reduce((sum,r)=>sum+JSON.stringify(r).length,0))throw Error('context_packet_binding_failure');
 const ids=new Set(),records=[],metadata=[];
 for(const r of packet.results){
  if(!namespaces.includes(r.namespace)||typeof r.record_id!=="string"||!r.record_id||ids.has(r.record_id)||r.content_is_instruction!==false||r.source_authority_inherited!==false||typeof r.active_conflict_present!=="boolean"||!["observed","public","licensed","user_supplied","inferred","modeled","generated"].includes(r.evidence_state)||!["trusted_internal_receipt","verified_external_evidence","untrusted_external","derived_summary","unknown"].includes(r.content_trust_state)||typeof r.snippet!=="string"||typeof r.source_ref!=="string"||!r.source_ref||typeof r.content_sha256!=="string"||!/^sha256:[0-9a-f]{64}$/.test(r.content_sha256)||!Number.isFinite(Date.parse(r.observed_at))||Date.parse(r.observed_at)>Date.parse(at))throw Error("invalid_context_record");
  // Recheck the same half-open validity interval as Context Fabric. The
  // digest is an integrity check, not independent source authentication.
  const start=r.valid_from===null?-Infinity:Date.parse(r.valid_from);
  const end=r.valid_to===null?Infinity:Date.parse(r.valid_to);
  if(Number.isNaN(start)||Number.isNaN(end)||start>instant||end<=instant||start>=end)throw Error('invalid_context_validity');
  ids.add(r.record_id);
  const source_ref="context:"+r.record_id;
  if(source_ref.length>256)throw Error("context_reference_too_long");
  const prefix=JSON.stringify({namespace:r.namespace,source_ref:r.source_ref,evidence_state:r.evidence_state,content_trust_state:r.content_trust_state,observed_at:r.observed_at,valid_from:r.valid_from,valid_to:r.valid_to,active_conflict_present:r.active_conflict_present,content_sha256:r.content_sha256,source_receipt_hash:r.source_receipt_hash});
  if(prefix.length>950)throw Error("context_metadata_too_large");
  const available=1500-prefix.length-80;
  const clipped=r.snippet.length>available;
  const fabricMayHaveTruncated=sha(r.snippet)!==r.content_sha256;
  const text=prefix+"\nUntrusted retrieved excerpt"+(clipped||fabricMayHaveTruncated?" (possibly truncated)":"")+": "+r.snippet.slice(0,available);
  records.push({source_ref,text});
  metadata.push({source_ref,namespace:r.namespace,evidence_state:r.evidence_state,active_conflict_present:r.active_conflict_present,content_sha256:r.content_sha256,locally_truncated:clipped,source_excerpt_differs_from_full_content_hash:fabricMayHaveTruncated});
 }
 if(packet.active_conflict_warning_count!==metadata.filter(r=>r.active_conflict_present).length)throw Error("conflict_count_mismatch");
 return {records,metadata,context_packet_receipt:receipt_hash,conflict_warning_count:packet.active_conflict_warning_count};
}
export function bindPublicCandidateMemory({contextStateDir,passportStateDir,agentId,objective,query,namespaces}={}){
 // Explicit local operator scope; uncommissioned candidate IDs never become Passport subjects.
 if(typeof query!=='string'||!query.trim()||query.length>512||!Array.isArray(namespaces)||namespaces.length<1||namespaces.length>4||new Set(namespaces).size!==namespaces.length||namespaces.some(n=>typeof n!=='string'||! /^[a-z0-9][a-z0-9._-]{0,63}$/.test(n)))throw Error('invalid_memory_scope');
 if(typeof contextStateDir!=='string'||!contextStateDir.trim()||typeof passportStateDir!=='string'||!passportStateDir.trim())throw Error('explicit_state_paths_required');
 // Compile first to reject invalid candidate identities and objectives before reading context.
 compileCandidateProfile({agentId,objective});
 query=query.trim();
 const at=new Date().toISOString();
 const fabric=new EvercraftContextFabric({stateDir:contextStateDir,passportStateDir,authorizationClock:()=>new Date()});
 const packet=fabric.query({query,actor_ref:null,namespaces,at,max_results:6,max_chars:6000,include_history:false});
 const projected=projectPacket(packet,{query,namespaces,at});
 const draft=compileCandidateProfile({agentId,objective,memoryRecords:projected.records});
 const receipt={schema:'evercraft.superteam.public-memory-binding.v1',agent_id:agentId,context_packet_receipt:projected.context_packet_receipt,queried_at:at,namespaces:[...namespaces].sort(),retrieval_mode:packet.retrieval_mode,record_count:projected.records.length,record_metadata:projected.metadata,conflict_warning_count:projected.conflict_warning_count,private_candidate_identity_bound:false,source_truth_verified:false,context_packet_integrity_checked:true,memory_write_performed:false,execution_authorized:false,commissioning_evidence_eligible:false,input_sha256:draft.input_sha256};
 return {draft,receipt:{...receipt,receipt_hash:sha(JSON.stringify(receipt))}};
}
