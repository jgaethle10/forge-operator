// Bridge independently reviewed Gravity evidence into canonical Journal claim
// preflight. Private editorial writing/production seed, never approved copy.
import {createHash} from 'node:crypto';
import {readBackGravitySources} from './gravity-source-readback.mjs';
import {runEditorialClaimPreflight} from '../newsroom/editorial-claim-preflight.mjs';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export async function prepareGravityEditorialProduction({reviewInput,approvedSources,maxRequests=0,fetchImpl=globalThis.fetch,clock=()=>new Date()}={}){
 const readback=await readBackGravitySources({reviewInput,approvedSources,maxRequests,fetchImpl,clock});
 const hold=reason=>({schema:'evercraft.gravity.editorial-production-candidate.v1',state:'HOLD',reason,
  source_readback:readback,claim_preflight:null,writing_brief:null,fallen_brief_seed:null,publication_authority:false,production_authority:false});
 if(readback.source_bytes_match!==true)return hold('fresh_source_readback_required');
 const review=reviewInput.review;
 if(!review.claims.length||review.claims.some(c=>['contested','unsupported'].includes(c.disposition)))return hold('unresolved_claim_disposition');
 if(review.event_at===null)return hold('event_date_requires_independent_review');
 if(new Set(readback.rows.map(r=>r.independence_family)).size<2)return hold('independent_source_families_required');
 const sourceMap=new Map(readback.rows.map(r=>[r.source_url,'s:'+hash(r.source_url).slice(0,24)]));
 const storyId='gravity:'+hash([review.goal_key,review.packet_sha256,readback.review_sha256]);
 const sources=readback.rows.map(r=>({source_id:sourceMap.get(r.source_url),url:r.source_url,
  publisher:new URL(r.source_url).hostname,title:'Source record at '+new URL(r.source_url).hostname,
  authority:'reviewer_attested_source_bytes_matched',primary:false,retrieved_at:readback.observed_at,
  notes:'Source identity, semantic independence and media rights require editorial review.'}));
 // Do not label a paraphrased reviewer assertion as measured or causal evidence.
 const evidence=review.claims.map(c=>({evidence_id:'e:'+c.claim_id,summary:c.text,evidence_state:'reported',
  source_refs:c.sources.map(s=>sourceMap.get(s.url)),supports:true,method:'reviewer_attestation_and_exact_source_byte_readback'}));
 const claims=review.claims.map(c=>({claim_id:c.claim_id,claim:c.text,supporting_evidence_refs:['e:'+c.claim_id],
  open_questions:[c.uncertainty,...review.unresolved_questions]}));
 const input={schema:'evercraft.journal.claim-evidence-input.v1',story_id:storyId,release_state:'candidate_only_not_approved',
  artifact:{artifact_id:storyId,kind:'gravity_reviewer_attested_candidate',captured_at:readback.observed_at},
  sources,evidence,claims,unresolved:review.unresolved_questions,
  required_next_gates:['independent_editorial_10_of_10','semantic_claim_and_source_independence_review','source_link_freshness_recheck','fallen_visual_rights_and_production_qa','systemia_signed_publication_release']};
 const report=runEditorialClaimPreflight(input);
 if(!report.evidence_preflight_ready)return {...hold('canonical_claim_preflight_blocked'),claim_preflight:report};
 const claimRefs=review.claims.map(c=>({claim_id:c.claim_id,exact_reviewed_text:c.text,evidence_state:'reported',source_ids:c.sources.map(s=>sourceMap.get(s.url)),uncertainty:c.uncertainty}));
 return {schema:'evercraft.gravity.editorial-production-candidate.v1',state:'PRIVATE_WRITING_AND_VISUAL_BRIEF_REVIEW_REQUIRED',story_id:storyId,
  source_readback:readback,claim_input:input,claim_preflight:report,
  writing_brief:{desk:'Evercraft Journal Curiosity Desk',event_at_reviewer_attested:review.event_at,claims:claimRefs,
   required_sections:['What happened','How it works','Why it matters','What it does not mean','What comes next'],
   unresolved_questions:review.unresolved_questions,rule:'Write original copy using only the reviewed claims; attribute reported evidence, preserve uncertainty, and independently review every new assertion.',copy_approved:false},
  fallen_brief_seed:{schema:'evercraft.fallen.towi-production-seed.v1',story_type:'REPORT',source_ids:sources.map(s=>s.source_id),claim_ids:claimRefs.map(c=>c.claim_id),
   preferred_visuals:['verified_capture','licensed_media','data_visualization'],generated_cinematic_allowed_only_when_labeled:true,
   map_or_data_visual_requested:false,rule:'Use original meaningful visuals or rights-cleared footage. No invented map points, measurements, documentary scenes, public metrics, or internal receipts.',
   production_authority:false,rights_state:'UNKNOWN'},
  editorial_gate_accepted:false,production_authority:false,publication_authority:false,provider_posted:false};
}
