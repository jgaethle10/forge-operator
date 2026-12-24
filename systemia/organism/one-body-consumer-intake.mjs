// Explicit owner-selected consumer review through EXISTING Passport and Intake.
// No automatic admission, grant creation, dispatch, or new state ledger.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {EvercraftIntakeFabric} from '../intake-fabric/intake.mjs';
import {EvercraftPassport} from '../passport/passport.mjs';
import {mapAdvancementConsumers} from './one-body-consumer-impact.mjs';
const HEX=/^sha256:[a-f0-9]{64}$/;
const ACTOR=/^adapter:[a-z0-9][a-z0-9-]{2,71}$/;
const REVIEW=/^impact-[a-f0-9]{32}$/;
const digest=x=>'sha256:'+createHash('sha256').update(JSON.stringify(x)).digest('hex');
function existingPrivateDir(dir){
 if(typeof dir!=='string'||!path.isAbsolute(dir)||fs.realpathSync(dir)!==path.resolve(dir))
  throw Error('consumer_review_private_state_required');
 const s=fs.lstatSync(dir);
 if(!s.isDirectory()||s.isSymbolicLink()||(s.mode&0o077)!==0||
    typeof process.getuid!=='function'||s.uid!==process.getuid())
  throw Error('consumer_review_private_state_required');
 return path.resolve(dir);
}
// Recompute the mapping from the supplied source review and existing registry
// observations rather than accepting a free-form candidate. Caller must supply
// owner-reviewed observations from its existing authorized composition root.
// This adapter binds those observations; it does not attest their custody.
export function prepareConsumerReview({review,mesh,registry,reviewKey,adapterActorRef}={}){
 if(!ACTOR.test(adapterActorRef||'')||!REVIEW.test(reviewKey||''))
  throw Error('consumer_review_identity_invalid');
 const impact=mapAdvancementConsumers({review,mesh,registry});
 if(impact.status!=='explicit_reference_review_ready')throw Error('consumer_impact_held');
 const selected=impact.recipients.find(r=>r.review_key===reviewKey);
 if(!selected)throw Error('consumer_review_not_found');
 // Installed checkout can advance without creating another candidate for the
 // same contribution/recipient. Changed recipient evidence requires review.
 const fingerprint=digest([review.contribution_key,review.base,review.head,
   selected.kind,selected.key,selected.reasons,selected.matched_paths]);
 const key='one-body-consumer:'+reviewKey;
 const candidate={
   idempotency_key:key,external_event_id:key,adapter_actor_ref:adapterActorRef,
   source_type:'agent',source_ref:'systemia:one-body-consumer-review',
   source_trust_state:'untrusted_external',
   content_ref:'private:one-body-consumer:'+fingerprint.slice(7),
   content_fingerprint:fingerprint,
   intent_excerpt:'Review a source-bound engineering advancement for reuse or not-applicable disposition. No execution or external action authorized.',
   requested_capability_hints:['one-body-consumer-review',selected.key],
   claimed_priority:'normal',attachments:[]
 };
 return {schema:'evercraft.one-body.consumer-review-plan.v1',review_key:reviewKey,
  recipient:{kind:selected.kind,key:selected.key},fingerprint,candidate,
  source_custody_verified:false,admission_granted:false,execution_granted:false};
}
export function stageConsumerReview({intakeStateDir,passportStateDir,expectedFingerprint,...options}={}){
 const plan=prepareConsumerReview(options);
 if(!HEX.test(expectedFingerprint||'')||expectedFingerprint!==plan.fingerprint)
  throw Error('consumer_review_fingerprint_mismatch');
 const intakeDir=existingPrivateDir(intakeStateDir),passportDir=existingPrivateDir(passportStateDir);
 if(intakeDir===passportDir)throw Error('consumer_review_state_overlap');
 const at=new Date().toISOString();
 const candidate={...plan.candidate,received_at:at};
 const passport=new EvercraftPassport({stateDir:passportDir});
 if(passport.authorize({subject_ref:candidate.adapter_actor_ref,product:'evercraft-intake',
   scope:'intake.write.agent',at}).decision!=='allow')
   throw Error('consumer_review_adapter_not_authorized');
 const intake=new EvercraftIntakeFabric({stateDir:intakeDir,passportStateDir:passportDir});
 const result=intake.ingest(candidate),stored=result.candidate;
 if(stored?.content_fingerprint!==candidate.content_fingerprint||
    stored?.idempotency_key!==candidate.idempotency_key||
    stored?.external_event_id!==candidate.external_event_id||
    stored?.source_ref!==candidate.source_ref||
    stored?.adapter_actor_ref!==candidate.adapter_actor_ref||
    stored?.execution_authority_granted!==false||
    stored?.external_side_effects_authorized!==false||
    !HEX.test(result.receipt?.receipt_hash||''))
   throw Error('consumer_review_intake_binding_conflict');
 return {schema:'evercraft.one-body.consumer-intake-receipt.v1',
  review_key:plan.review_key,recipient:plan.recipient,state:result.state,
  candidate_id:stored.candidate_id,receipt_hash:result.receipt.receipt_hash,
  fingerprint:plan.fingerprint,source_custody_verified:false,
  admission_granted:false,execution_granted:false,live_adoption_verified:false,
  heartbeat_connected:false};
}
