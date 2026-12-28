// Academy -> existing private Context Fabric custody -> existing Intake Fabric.
// Operator-side only. The session and eligibility checks MUST be bound to the
// authenticated Identity service, never to learner-supplied request objects.
// No review, dispatch, grant, rights transfer, commercial use or payout occurs.
import fs from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";
import {EvercraftPassport} from "../passport/passport.mjs";
import {EvercraftContextFabric} from "../context-fabric/fabric.mjs";
import {EvercraftIntakeFabric} from "../intake-fabric/intake.mjs";

export const CONTRIBUTION_SCOPE="home.contribution.submit";
const NAMESPACE="academy-contribution-review";
const ADAPTER="adapter:academy-contribution-intake";
const hash=v=>"sha256:"+createHash("sha256").update(v).digest("hex");
const digestPattern=/^sha256:[a-f0-9]{64}$/;
const idPattern=/^[A-Za-z0-9:._-]{1,200}$/;
const authorityKeys=["accepted","work_authorized","compensation_agreed","commercial_attribution_verified","payout_authorized"];
const exact=(v,keys)=>!!v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const bounded=(v,n)=>typeof v==="string"&&v.length<=n;
const deny=reason=>({ok:false,state:"held",reason,work_authorized:false,commercial_use_authorized:false,payout_authorized:false});
function privateDir(dir){
 if(typeof dir!=="string"||!path.isAbsolute(dir))throw Error("private_directory_required");
 const resolved=path.resolve(dir),st=fs.lstatSync(resolved);
 if(fs.realpathSync(resolved)!==resolved||!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0||st.uid!==process.getuid())throw Error("private_directory_required");
 return resolved;
}
function normalize(request){
 if(!exact(request,["draft","consent"])||request.consent!==true)return null;
 const d=request.draft,p=d?.practice;
 if(!exact(d,["schema","status","practice","authority"])||d.schema!=="evercraft.builder.contribution-candidate.v1"||d.status!=="local_unsubmitted_candidate"||
 !exact(d.authority,authorityKeys)||!authorityKeys.every(k=>d.authority[k]===false)||
 !exact(p,["schema","device","lesson","direction","observation","evidence","created_at"])||
 p.schema!=="evercraft.builder.practice.v1"||
 !["phone","tablet","windows","mac","linux","browser"].includes(p.device)||
 !bounded(p.lesson,200)||!p.lesson.trim()||
 !exact(p.direction,["key","idea"])||!["foundation","software","science","business","sports","music","custom","parts","lab","weather","safety","infrastructure","space"].includes(p.direction.key)||!bounded(p.direction.idea,600)||
 !bounded(p.observation,6000)||!p.observation.trim()||!bounded(p.evidence,2000)||!bounded(p.created_at,30)||!Number.isFinite(Date.parse(p.created_at)))return null;
 // Preserve exactly the chosen strings; no source notebook or other records.
 return {schema:d.schema,status:d.status,practice:{schema:p.schema,device:p.device,lesson:p.lesson,direction:{key:p.direction.key,idea:p.direction.idea},observation:p.observation,evidence:p.evidence,created_at:p.created_at},authority:Object.fromEntries(authorityKeys.map(k=>[k,false]))};
}
export function createAcademyContributionIntake({contextStateDir,intakeStateDir,passportStateDir,assertSessionActive,checkReviewEligibility}={}){
 if(typeof assertSessionActive!=="function"||typeof checkReviewEligibility!=="function")throw Error("trusted_session_and_eligibility_required");
 const c=privateDir(contextStateDir),i=privateDir(intakeStateDir),p=privateDir(passportStateDir);
 const passport=new EvercraftPassport({stateDir:p});
 const context=new EvercraftContextFabric({stateDir:c,passportStateDir:p});
 const intake=new EvercraftIntakeFabric({stateDir:i,passportStateDir:p});
 const allowed=(subject,product,scope)=>passport.authorize({subject_ref:subject,product,scope});
 const writerAllowed=()=>allowed(ADAPTER,"evercraft-context","context.write."+NAMESPACE).decision==="allow"&&allowed(ADAPTER,"evercraft-intake","intake.write.form").decision==="allow";
 return async function submit({session,request}={}){
  if(session?.ok!==true||session.mode!=="passport"||session.scope!==CONTRIBUTION_SCOPE||!idPattern.test(session.subject||"")||!idPattern.test(session.grant_id||"")||!idPattern.test(session.session_id||"")||!(Date.parse(session.expires_at)>Date.now()))return deny("contribution_session_required");
  const draft=normalize(request);if(!draft)return deny("invalid_draft_or_consent");
  const active=async()=>{
   const a=allowed(session.subject,"evercraft-home",CONTRIBUTION_SCOPE);
   return a.decision==="allow"&&a.grant_id===session.grant_id&&Date.parse(session.expires_at)>Date.now()&&await assertSessionActive(session)===true;
  };
  try{
   if(!await active()||!writerAllowed())return deny("contribution_scope_denied");
   const draftHash=hash(JSON.stringify(draft));
   // Eligibility comes from a trusted operator-side check, not a client flag.
   // It permits review of the exact offered material only, not productive work.
   const e=await checkReviewEligibility({subject:session.subject,grant_id:session.grant_id,draft_hash:draftHash});
   if(e?.eligible!==true||e.subject!==session.subject||e.grant_id!==session.grant_id||e.draft_hash!==draftHash||!digestPattern.test(e.receipt_ref||""))return deny("review_eligibility_unverified");
   if(!await active()||!writerAllowed())return deny("contribution_scope_denied");
   const key="academy-contribution:"+hash(JSON.stringify([session.subject,draftHash])).slice(7);
   const recordId="ctx_"+hash(key).slice(7);
   const payload=JSON.stringify({contributor_ref:session.subject,review_eligibility_receipt:e.receipt_ref,consent_scope:"private_review_only",draft});
   const contentHash=hash(payload);
   // Context checks current write authority even on replay. Omit an explicit
   // observation timestamp so its first observation is preserved on retries;
   // every other immutable field must still match. Fresh session and writer
   // checks above remain mandatory; verify exact readback.
   const saved=context.ingestRecord({record_id:recordId,idempotency_key:key,namespace:NAMESPACE,actor_ref:ADAPTER,kind:"unreviewed_contribution",title:"Learner contribution awaiting review",text:payload,source_ref:key,source_sha256:draftHash,evidence_state:"user_supplied",content_trust_state:"untrusted_external",visibility:"restricted",required_scope:"context.read."+NAMESPACE});
   const r=saved.record;
   if(r?.record_id!==recordId||r.namespace!==NAMESPACE||r.required_scope!=="context.read."+NAMESPACE||r.visibility!=="restricted"||r.text!==payload||r.content_sha256!==contentHash||r.source_sha256!==draftHash||r.content_is_instruction!==false||r.source_authority_inherited!==false)return deny("context_binding_conflict");
   if(!await active()||!writerAllowed())return deny("contribution_scope_denied");
   const candidate={idempotency_key:key,external_event_id:key,adapter_actor_ref:ADAPTER,source_type:"form",source_ref:"systemia:academy:contribution",source_trust_state:"untrusted_external",content_ref:"context:"+recordId,content_fingerprint:contentHash,intent_excerpt:"Voluntarily offered learner material; private human review, rights and evidence verification required.",requested_capability_hints:["evercraft-academy","contribution-review"],claimed_priority:"normal",attachments:[],received_at:new Date().toISOString()};
   const result=intake.ingest(candidate),x=result.candidate;
   if(x?.idempotency_key!==key||x.content_ref!==candidate.content_ref||x.content_fingerprint!==contentHash||x.source_ref!==candidate.source_ref||x.adapter_actor_ref!==ADAPTER||x.execution_authority_granted!==false||x.external_side_effects_authorized!==false||!digestPattern.test(result.receipt?.receipt_hash||""))return deny("intake_binding_conflict");
   return {ok:true,state:"received_for_private_review",candidate_id:x.candidate_id,receipt_ref:result.receipt.receipt_hash,duplicate:result.state==="duplicate"||result.state==="deduplicated",admitted:false,accepted:false,work_authorized:false,commercial_use_authorized:false,payout_authorized:false};
  }catch{return deny("contribution_intake_unavailable")}
 };
}
