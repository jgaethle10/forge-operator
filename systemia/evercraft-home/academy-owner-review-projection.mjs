// Read-only Academy reviewer projection over the existing Intake and Context Fabric.
// Operator-side only: bind actor and assertReviewer to a trusted authenticated
// session. Never expose this function directly to client-provided identity.
import {createHash} from "node:crypto";
const candidateId=v=>typeof v==="string"&&/^candidate_[A-Za-z0-9_-]{1,160}$/.test(v);
const hash=v=>"sha256:"+createHash("sha256").update(v).digest("hex");
const digest=v=>typeof v==="string"&&/^sha256:[a-f0-9]{64}$/.test(v);
const safeText=(v,n)=>typeof v==="string"&&v.length<=n;
const denied=()=>({ok:false,state:"review_projection_unavailable",rows:[],verified_work:null,commercial_results:null,paid:null,authority:{admit:false,dispatch:false,verify:false,commercial_use:false,pay:false}});
const authorityKeys=["accepted","work_authorized","compensation_agreed","commercial_attribution_verified","payout_authorized"];
export function createAcademyOwnerReviewProjection({intake,context,assertReviewer}={}){
 if(typeof intake?.getCandidate!=="function"||typeof context?.getRecord!=="function"||typeof assertReviewer!=="function")throw Error("trusted_reviewer_and_canonical_readers_required");
 return async function read({session,candidateIds}={}){
  if(!session||typeof session.subject!=="string"||!Array.isArray(candidateIds)||candidateIds.length>100||!candidateIds.every(candidateId))return denied();
  const actor=session.subject,ids=[...new Set(candidateIds)];
  const active=async()=>session.subject===actor&&await assertReviewer(session)===true;
  try{
   if(!await active())return denied();
   const rows=[];
   for(const id of ids){
    if(!await active())return denied();
    const c=intake.getCandidate(id,{actor_ref:actor});
    if(!c||c.candidate_id!==id||c.source_ref!=="systemia:academy:contribution"||c.adapter_actor_ref!=="adapter:academy-contribution-intake"||c.source_type!=="form"||c.source_trust_state!=="untrusted_external"||c.execution_authority_granted!==false||c.external_side_effects_authorized!==false||c.content_is_instruction!==false||!digest(c.content_fingerprint)||typeof c.content_ref!=="string"||!/^context:ctx_[a-f0-9]{64}$/.test(c.content_ref))continue;
    const ref=c.content_ref.slice(8),r=context.getRecord(ref,{actor_ref:actor});
    if(!r||r.record_id!==ref||r.namespace!=="academy-contribution-review"||r.kind!=="unreviewed_contribution"||r.visibility!=="restricted"||r.required_scope!=="context.read.academy-contribution-review"||r.content_is_instruction!==false||r.source_authority_inherited!==false||r.retraction||r.content_sha256!==c.content_fingerprint||!safeText(r.text,18000)||hash(r.text)!==c.content_fingerprint)continue;
    let payload;
    try{payload=JSON.parse(r.text)}catch{continue}
    const d=payload?.draft,p=d?.practice;
    if(payload?.consent_scope!=="private_review_only"||!digest(payload.review_eligibility_receipt)||!safeText(payload.contributor_ref,200)||!payload.contributor_ref||d?.schema!=="evercraft.builder.contribution-candidate.v1"||d.status!=="local_unsubmitted_candidate"||hash(JSON.stringify(d))!==r.source_sha256||!authorityKeys.every(k=>d.authority?.[k]===false)||p?.schema!=="evercraft.builder.practice.v1"||!safeText(p.lesson,200)||!safeText(p.device,20)||!safeText(p.direction?.key,30)||!safeText(p.created_at,30))continue;
    // Minimal metadata only. The existing restricted Context reader remains
    // the authority for retrieving the actual learner-authored material.
    rows.push({candidate_id:id,context_ref:c.content_ref,content_fingerprint:c.content_fingerprint,lesson:p.lesson,device:p.device,direction:p.direction.key,submitted_at:c.received_at,review_state:"private_review_candidate_only",intake_state:c.latest_admission_decision?"admission_decision_recorded":c.admission_state==="quarantined_candidate"?"quarantined_candidate":"candidate_only",content_is_instruction:false,verified:false,commercial_attribution_verified:false,payout_authorized:false});
   }
   if(!await active())return denied();
   return {...denied(),ok:true,state:"authorized_review_projection",rows,scope:"explicit_candidate_ids_only_not_complete_queue"};
  }catch{return denied()}
 };
}
