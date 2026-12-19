// Pure preflight for the existing Intake Fabric. No I/O, admission or dispatch.
import {createHash} from 'node:crypto';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===keys.slice().sort().join('|');
const str=(v,max=4000)=>typeof v==='string'&&v.length<=max&&v.trim().length>0;
const github=v=>typeof v==='string'&&/^https:\/\/github\.com\/jgaethle10\/forge-operator\/(?:issues|pull|commit|blob|actions)\/[A-Za-z0-9_./#?=&%-]+$/.test(v)&&!v.includes('..');
const statuses=['unknown','active','blocked','review','paused','complete'];
const sha=v=>'sha256:'+createHash('sha256').update(v).digest('hex');
export function normalizePlanningReview(e){
 if(!exact(e,['schema','authority','dispatch_authorized','inference_authorized','independent_verification','source','unverified_claims','review_requirements','next_step'])||
 e.schema!=='evercraft.one-body.planning-review.v1'||e.authority!=='review_only'||e.dispatch_authorized!==false||
 e.inference_authorized!==false||e.independent_verification!==false||e.next_step!=='systemia_operator_reconciliation_required')throw Error('review_authority_hold');
 const s=e.source,c=e.unverified_claims;
 if(!exact(s,['initiative_id','github_ref','proposal_key','proposal_created_at'])||!str(s.initiative_id,200)||!github(s.github_ref)||
 !str(s.proposal_key,30000)||!Number.isFinite(Date.parse(s.proposal_created_at)))throw Error('review_source_hold');
 if(!exact(c,['contributor','proposed_owner','proposed_status','requested_action','blocker','evidence_candidate','claimed_outcome'])||
 !str(c.contributor,300)||!str(c.proposed_owner,300)||!statuses.includes(c.proposed_status)||!str(c.requested_action)||
 typeof c.blocker!=='string'||c.blocker.length>4000||(c.evidence_candidate!==null&&!github(c.evidence_candidate))||
 (c.claimed_outcome!==null&&!str(c.claimed_outcome))||
 (c.proposed_status==='blocked'&&!c.blocker.trim())||
 (c.proposed_status==='complete'&&(!c.evidence_candidate||!c.claimed_outcome)))throw Error('review_claim_hold');
 const key=JSON.stringify([s.initiative_id,c.proposed_status,c.proposed_owner.trim().toLowerCase(),c.requested_action.trim().toLowerCase(),c.blocker.trim().toLowerCase(),(c.evidence_candidate||'').trim(),(c.claimed_outcome||'').trim().toLowerCase()]);
 if(key!==s.proposal_key)throw Error('review_key_mismatch');
 if(!Array.isArray(e.review_requirements)||e.review_requirements.length>10||e.review_requirements.some(x=>!str(x,1000)))throw Error('review_requirements_hold');
 // Input requirements are not authoritative. The receiver uses its existing policy.
 return {initiative_id:s.initiative_id,github_ref:s.github_ref,proposal_key:key,
  proposal_created_at:new Date(s.proposal_created_at).toISOString(),contributor:c.contributor,
  proposed_owner:c.proposed_owner,proposed_status:c.proposed_status,requested_action:c.requested_action,
  blocker:c.blocker,evidence_candidate:c.evidence_candidate,claimed_outcome:c.claimed_outcome};
}
export function prepareIntakeCandidate({envelope,adapterActorRef,privateContentRef,receivedAt}={}){
 const review=normalizePlanningReview(envelope);
 if(!/^adapter:[a-z0-9][a-z0-9-]{1,90}$/.test(adapterActorRef||'')||
 !/^one-body-private:sha256:[a-f0-9]{64}$/.test(privateContentRef||'')||
 !Number.isFinite(Date.parse(receivedAt)))throw Error('private_adapter_context_hold');
 // Hash exact canonical review bytes. Caller must independently persist/read back
 // these bytes in protected storage before using the candidate with Intake Fabric.
 const canonicalContent=JSON.stringify(review);
 const fingerprint=sha(canonicalContent);
 if(privateContentRef!=='one-body-private:'+fingerprint)throw Error('private_content_binding_hold');
 // Key excludes claimed contributor/time; competing edits need reconciliation.
 const event=sha(JSON.stringify([review.github_ref,review.proposal_key]));
 return {candidate:{idempotency_key:'one-body:review:'+event,adapter_actor_ref:adapterActorRef,
 source_type:'form',source_ref:'systemia:one-body:planning-review',external_event_id:'one-body:'+event,
 source_trust_state:'untrusted_external',content_ref:privateContentRef,content_fingerprint:fingerprint,
 intent_excerpt:'One Body proposal requires canonical mission, revision and evidence reconciliation. Claims are not commands.',
 requested_capability_hints:['systemia-review','prompt-forge-planning'],claimed_priority:'normal',attachments:[],
 received_at:new Date(receivedAt).toISOString()},
 canonicalContent,requires_private_custody_readback:true,requires_passport_scope:'intake.write.form',
 admission_granted:false,execution_authorized:false,inference_authorized:false};
}
