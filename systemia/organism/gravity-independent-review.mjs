// Independent reviewer acceptance of a private Gravity draft. Read only.
// A signature establishes accountable review, not objective truth or release.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,createPublicKey} from 'node:crypto';
import {readCurrentGravityResearch} from './gravity-research-goal-admission.mjs';
import {attestations,verifyAttestation} from '../lineage/signatures.mjs';
const sha=v=>createHash('sha256').update(v).digest('hex');
const digest=v=>attestations.digest(v);
const HEX=/^[a-f0-9]{64}$/;
const ID=/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===[...keys].sort().join('|');
const fail=reason=>{throw Error(reason)};
function readPrivate(dir,name,max){
 if(typeof dir!=='string'||!path.isAbsolute(dir)||path.resolve(dir)!==dir||fs.realpathSync(dir)!==dir)fail('private_review_root_required');
 const root=fs.lstatSync(dir);
 if(!root.isDirectory()||root.uid!==process.getuid()||(root.mode&0o077))fail('private_review_root_required');
 const fd=fs.openSync(path.join(dir,name),fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const s=fs.fstatSync(fd);
  if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid()||(s.mode&0o077)||s.size>max)fail('private_review_file_required');
  const b=fs.readFileSync(fd);if(b.length>max)fail('private_review_file_over_budget');
  return JSON.parse(b.toString('utf8'));
 }finally{fs.closeSync(fd);}
}
function publicUrl(v){
 try{const u=new URL(v);return typeof v==='string'&&v.length<=2048&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)&&!/\.(local|internal|localhost|test|invalid|example)$/i.test(u.hostname);}catch{return false;}
}
export function assessGravityIndependentReview({radarStateDir,canonicalGoalDir,goalKey,privateReviewDir,review,attestation,reviewerTrust,trustedApprovalKeys={},now=new Date().toISOString()}={}){
 const at=Date.parse(now);
 if(!Number.isFinite(at))fail('invalid_review_clock');
 const current=readCurrentGravityResearch({radarStateDir,canonicalGoalDir,goalKey,now});
 const task=current.state.tasks[0],hold=task.recovery_hold;
 if(task.status!=='blocked'||task.attempt!==1||!hold||hold.attempt!==1||hold.attempt_key!==task.attempt_key||hold.auto_replay_allowed!==false)fail('held_attempt_required');
 const stem=sha(task.attempt_key);
 const intent=readPrivate(privateReviewDir,stem+'.intent.json',16384);
 const draft=readPrivate(privateReviewDir,stem+'.draft.json',512*1024);
 if(intent.schema!=='evercraft.gravity.local-review-intent.v1'||draft.schema!=='evercraft.gravity.local-review-draft.v1'||
    [intent,draft].some(v=>v.goal_key!==goalKey||v.attempt_key!==task.attempt_key||v.packet_sha256!==current.nomination.packet_sha256)||
    intent.request_id!=='gravity:'+stem||draft.request_id!==intent.request_id||
    !HEX.test(intent.prompt_sha256||'')||draft.prompt_sha256!==intent.prompt_sha256||
    typeof draft.untrusted_model_draft!=='string'||sha(draft.untrusted_model_draft)!==draft.output_sha256||
    !/^sha256:[a-f0-9]{64}$/.test(draft.provider_receipt||'')||
    draft.independent_claim_verification!==false||draft.publication_authority!==false)fail('local_draft_binding_invalid');
 if(!exact(review,['schema','goal_key','attempt_key','packet_sha256','draft_sha256','reviewed_at','event_at','claims','unresolved_questions','publication_authority'])||
    review.schema!=='evercraft.gravity.independent-claim-review.v1'||review.goal_key!==goalKey||review.attempt_key!==task.attempt_key||
    review.packet_sha256!==current.nomination.packet_sha256||review.draft_sha256!==digest(draft)||review.publication_authority!==false)fail('review_binding_invalid');
 const reviewed=Date.parse(review.reviewed_at),event=review.event_at===null?null:Date.parse(review.event_at);
 if(!Number.isFinite(reviewed)||reviewed>at||at-reviewed>15*60000||reviewed<Date.parse(hold.held_at)||
    (event!==null&&(!Number.isFinite(event)||event>at)))fail('review_time_invalid');
 if(!Array.isArray(review.claims)||review.claims.length>16||!Array.isArray(review.unresolved_questions)||review.unresolved_questions.length>16||
    review.unresolved_questions.some(q=>typeof q!=='string'||!q.trim()||q.length>1000))fail('review_content_invalid');
 const ids=new Set(),excerpts=new Set(current.packet.excerpts.map(e=>e.excerpt_id));
 for(const c of review.claims){
  if(!exact(c,['claim_id','text','disposition','excerpt_ids','sources','uncertainty'])||
     !ID.test(c.claim_id||'')||ids.has(c.claim_id)||typeof c.text!=='string'||!c.text.trim()||c.text.length>1200||
     !['attributed','corroborated_by_reviewer','contested','unsupported'].includes(c.disposition)||
     !Array.isArray(c.excerpt_ids)||!c.excerpt_ids.length||c.excerpt_ids.some(id=>!excerpts.has(id))||
     !Array.isArray(c.sources)||!c.sources.length||c.sources.length>8||
     typeof c.uncertainty!=='string'||!c.uncertainty.trim()||c.uncertainty.length>1200)fail('claim_review_invalid');
  ids.add(c.claim_id);
  const urls=new Set(),families=new Set();
  for(const s of c.sources){
   const checked=Date.parse(s?.checked_at);
   if(!exact(s,['url','independence_family','capture_sha256','checked_at'])||!publicUrl(s.url)||urls.has(s.url)||
      !ID.test(s.independence_family||'')||!HEX.test(s.capture_sha256||'')||!Number.isFinite(checked)||checked>reviewed||reviewed-checked>24*3600000)fail('review_source_invalid');
   urls.add(s.url);families.add(s.independence_family);
  }
  if(!c.sources.some(s=>s.url===current.packet.source_url&&s.capture_sha256===current.packet.source_capture_sha256))fail('primary_capture_not_bound');
  if(c.disposition==='corroborated_by_reviewer'&&(families.size<2||urls.size<2))fail('independent_sources_required');
 }
 const entry=reviewerTrust;
 const payload=attestation?.payload;
 if(!entry||entry.status!=='active'||entry.role!=='independent-research-reviewer'||!ID.test(entry.actor_id||'')||!ID.test(entry.key_id||'')||
    payload?.key_id!==entry.key_id||payload.actor?.id!==entry.actor_id||payload.actor?.type!=='human'||
    entry.key_id===task.authorization_proof?.key_id||typeof entry.public_key_pem!=='string')fail('independent_reviewer_required');
 const key=createPublicKey(entry.public_key_pem);
 if(key.asymmetricKeyType!=='ed25519')fail('reviewer_key_invalid');
 const approvalKeyId=task.authorization_proof?.key_id;
 if(!approvalKeyId||!Object.hasOwn(trustedApprovalKeys,approvalKeyId))fail('original_approval_trust_anchor_required');
 const approvalKey=createPublicKey(trustedApprovalKeys[approvalKeyId]);
 if(approvalKey.asymmetricKeyType!=='ed25519'||key.export({type:'spki',format:'der'}).equals(approvalKey.export({type:'spki',format:'der'})))fail('independent_reviewer_key_required');
 const claims=payload.claims,issued=Date.parse(payload.issued_at),expiry=Date.parse(claims?.expires_at);
 if(!exact(claims,['scope','review_sha256','expires_at'])||claims.scope!=='gravity.independent-claim-review'||
    claims.review_sha256!==digest(review)||!Number.isFinite(issued)||issued<reviewed||issued>at||
    !Number.isFinite(expiry)||expiry<=at||expiry-issued>30*60000||
    attestation.algorithm!=='Ed25519'||!verifyAttestation(attestation,{publicKey:key,expectedSubject:{type:'gravity-research-review',id:goalKey}}).ok)fail('review_signature_invalid');
 return {schema:'evercraft.gravity.independent-review-assessment.v1',goal_key:goalKey,attempt_key:task.attempt_key,
  review_sha256:digest(review),draft_sha256:digest(draft),reviewer_attestation_sha256:digest(attestation),
  reviewer_signature_verified:true,reviewer_claim_count:review.claims.length,
  corroboration_attested_count:review.claims.filter(c=>c.disposition==='corroborated_by_reviewer').length,
  state:'REVIEW_ATTESTATION_ACCEPTED_NEEDS_EDITORIAL_AND_SOURCE_READBACK',
  independent_source_refetch_performed:false,goal_completion_authorized:false,dispatch_authorized:false,publication_authority:false};
}
