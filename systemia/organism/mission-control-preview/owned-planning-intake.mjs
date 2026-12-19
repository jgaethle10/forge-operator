// Owner-local bridge only. Never expose these arguments to a browser or model.
// Uses existing Passport and Intake Fabric. No admission, inference or dispatch.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {EvercraftPassport} from '../../passport/passport.mjs';
import {EvercraftIntakeFabric} from '../../intake-fabric/intake.mjs';
import {normalizePlanningReview,prepareIntakeCandidate} from './planning-intake-preflight.mjs';
const hash=v=>'sha256:'+createHash('sha256').update(v).digest('hex');
const MAX=128*1024;
const ACTOR=/^adapter:[a-z0-9][a-z0-9-]{1,90}$/;
function privateDir(dir){
 if(typeof dir!=='string'||!path.isAbsolute(dir)||path.resolve(dir)!==dir||fs.realpathSync(dir)!==dir)throw Error('private_dir_required');
 const s=fs.lstatSync(dir);
 if(!s.isDirectory()||s.isSymbolicLink()||typeof process.getuid!=='function'||s.uid!==process.getuid()||(s.mode&0o077))throw Error('private_dir_required');
 return dir;
}
function readPrivate(file){
 const dir=privateDir(path.dirname(file));
 if(path.join(dir,path.basename(file))!==file||fs.realpathSync(file)!==file)throw Error('private_file_required');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const s=fs.fstatSync(fd);
  if(!s.isFile()||s.uid!==process.getuid()||s.nlink!==1||(s.mode&0o077)||s.size>MAX)throw Error('private_file_required');
  const b=Buffer.alloc(MAX+1);let n=0;
  while(n<b.length){const k=fs.readSync(fd,b,n,b.length-n,null);if(!k)break;n+=k}
  if(n>MAX||n!==s.size)throw Error('private_file_changed');
  return b.subarray(0,n);
 }finally{fs.closeSync(fd)}
}
function syncDir(dir){const fd=fs.openSync(dir,fs.constants.O_RDONLY);try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
function storeExact(dir,digest,content){
 const bytes=Buffer.from(content,'utf8');
 if(bytes.length>MAX||hash(bytes)!==digest)throw Error('custody_binding_hold');
 const file=path.join(dir,digest.slice(7)+'.json'),temp=path.join(dir,'.pending-'+randomUUID());
 const fd=fs.openSync(temp,'wx',0o600);
 try{try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  try{fs.linkSync(temp,file)}catch(e){if(e.code!=='EEXIST')throw e}
 }finally{fs.unlinkSync(temp)}
 syncDir(dir);
 if(!readPrivate(file).equals(bytes))throw Error('custody_readback_mismatch');
}
const base={schema:'evercraft.one-body.owned-intake-receipt.v1',admission_granted:false,
 execution_authorized:false,inference_authorized:false,independent_verification:false};
const hold=reason=>({...base,status:'HOLD',reason});
export function stageOwnedPlanningReview({envelopeFile,custodyDir,intakeStateDir,passportStateDir,adapterActorRef,at=new Date().toISOString()}={}){
 let custody,intakeDir,passportDir,receivedAt;
 try{
  custody=privateDir(custodyDir);intakeDir=privateDir(intakeStateDir);passportDir=privateDir(passportStateDir);
  if(new Set([custody,intakeDir,passportDir]).size!==3||!ACTOR.test(adapterActorRef||''))throw Error('adapter_context');
  receivedAt=new Date(at).toISOString();
 }catch{return hold('owner_private_context_required')}
 const auth=()=>new EvercraftPassport({stateDir:passportDir}).authorize({subject_ref:adapterActorRef,product:'evercraft-intake',scope:'intake.write.form',at:receivedAt});
 try{if(auth().decision!=='allow')return hold('passport_write_denied')}catch{return hold('passport_unavailable')}
 let prepared;
 try{
  if(typeof envelopeFile!=='string'||!path.isAbsolute(envelopeFile)||path.resolve(envelopeFile)!==envelopeFile)throw Error('input_path');
  const envelope=JSON.parse(readPrivate(envelopeFile).toString('utf8'));
  const canonical=JSON.stringify(normalizePlanningReview(envelope)),digest=hash(canonical);
  prepared=prepareIntakeCandidate({envelope,adapterActorRef,privateContentRef:'one-body-private:'+digest,receivedAt});
  storeExact(custody,digest,prepared.canonicalContent);
 }catch{return hold('proposal_or_custody_hold')}
 try{
  if(auth().decision!=='allow')return hold('passport_write_denied');
  const result=new EvercraftIntakeFabric({stateDir:intakeDir,passportStateDir:passportDir}).ingest(prepared.candidate);
  const c=result.candidate,p=prepared.candidate;
  if(!['candidate_only','duplicate','deduplicated'].includes(result.state)||!c||
     ['idempotency_key','adapter_actor_ref','source_type','source_ref','external_event_id','content_ref','content_fingerprint','source_trust_state'].some(k=>c[k]!==p[k])||
     c.execution_authority_granted!==false||c.external_side_effects_authorized!==false||c.payload_authority_claims_ignored!==true||
     !/^candidate_[a-f0-9-]{36}$/i.test(c.candidate_id||'')||!/^sha256:[a-f0-9]{64}$/.test(result.receipt?.receipt_hash||''))return hold('intake_receipt_binding_hold');
  return {...base,status:result.state==='candidate_only'?'STAGED_FOR_REVIEW':'DUPLICATE_REVIEW_CANDIDATE',
   candidate_id:c.candidate_id,content_fingerprint:c.content_fingerprint,intake_receipt_hash:result.receipt.receipt_hash,
   private_custody_readback:true,next_action:'authorized_systemia_intake_read_and_canonical_mission_reconciliation'};
 }catch{return hold('existing_intake_rejected')}
}

// Separate read path: write permission does not grant read permission.
// Returns private untrusted claims to a trusted local reviewer, never a browser.
export function readOwnedPlanningReview({candidateId,expectedFingerprint,custodyDir,intakeStateDir,passportStateDir,readerActorRef,at=new Date().toISOString()}={}){
 const base={schema:'evercraft.one-body.owned-review-readback.v1',admission_granted:false,execution_authorized:false,inference_authorized:false,independent_verification:false};
 const deny=reason=>({...base,status:'HOLD',reason});
 let custody,intakeDir,passportDir,observedAt;
 try{
  custody=privateDir(custodyDir);intakeDir=privateDir(intakeStateDir);passportDir=privateDir(passportStateDir);
  if(new Set([custody,intakeDir,passportDir]).size!==3||!ACTOR.test(readerActorRef||'')||
   !/^candidate_[a-f0-9-]{36}$/i.test(candidateId||'')||!/^sha256:[a-f0-9]{64}$/.test(expectedFingerprint||''))throw Error('context');
  observedAt=new Date(at).toISOString();
 }catch{return deny('owner_private_read_context_required')}
 try{
  const passport=new EvercraftPassport({stateDir:passportDir});
  const auth=()=>passport.authorize({subject_ref:readerActorRef,product:'evercraft-intake',scope:'intake.read',resource_ref:candidateId,at:observedAt});
  if(auth().decision!=='allow')return deny('passport_read_denied');
  const intake=new EvercraftIntakeFabric({stateDir:intakeDir,passportStateDir:passportDir});
  const c=intake.getCandidate(candidateId,{actor_ref:readerActorRef,at:observedAt});
  if(!c)return deny('candidate_missing_or_denied');
  if(c.schema!=='evercraft.intake.mission-candidate.v1'||c.candidate_id!==candidateId||
   c.content_fingerprint!==expectedFingerprint||c.content_ref!=='one-body-private:'+expectedFingerprint||
   c.source_ref!=='systemia:one-body:planning-review'||c.source_type!=='form'||c.source_trust_state!=='untrusted_external'||
   c.execution_authority_granted!==false||c.external_side_effects_authorized!==false||c.payload_authority_claims_ignored!==true||
   c.admission_state!=='candidate_only'||c.quarantine_required!==false||c.quarantine_released!==false||
   c.latest_admission_decision!==null||!Array.isArray(c.attachments)||c.attachments.length!==0)
   return deny('candidate_identity_or_state_hold');
  const {receipt_hash,latest_admission_decision,...body}=c;
  if(hash(JSON.stringify(body))!==receipt_hash)return deny('candidate_receipt_integrity_hold');
  const bytes=readPrivate(path.join(custody,expectedFingerprint.slice(7)+'.json'));
  if(hash(bytes)!==expectedFingerprint)return deny('custody_digest_hold');
  const r=JSON.parse(bytes.toString('utf8'));
  // Reconstruct the original envelope using only normalized, retained fields.
  // This does not adopt requirements supplied by the original client.
  const envelope={schema:'evercraft.one-body.planning-review.v1',authority:'review_only',
   dispatch_authorized:false,inference_authorized:false,independent_verification:false,
   source:{initiative_id:r.initiative_id,github_ref:r.github_ref,proposal_key:r.proposal_key,proposal_created_at:r.proposal_created_at},
   unverified_claims:{contributor:r.contributor,proposed_owner:r.proposed_owner,proposed_status:r.proposed_status,requested_action:r.requested_action,blocker:r.blocker,evidence_candidate:r.evidence_candidate,claimed_outcome:r.claimed_outcome},
   review_requirements:[],next_step:'systemia_operator_reconciliation_required'};
  const prepared=prepareIntakeCandidate({envelope,adapterActorRef:c.adapter_actor_ref,privateContentRef:c.content_ref,receivedAt:c.received_at});
  if(!Buffer.from(prepared.canonicalContent,'utf8').equals(bytes)||
    Object.keys(prepared.candidate).some(k=>JSON.stringify(prepared.candidate[k])!==JSON.stringify(c[k])))return deny('proposal_candidate_binding_hold');
  if(auth().decision!=='allow')return deny('passport_read_denied');
  const current=intake.getCandidate(candidateId,{actor_ref:readerActorRef,at:observedAt});
  if(JSON.stringify(current)!==JSON.stringify(c))return deny('candidate_revision_changed');
  return {...base,status:'READY_FOR_CANONICAL_MISSION_RECONCILIATION',candidate_id:candidateId,
   content_fingerprint:expectedFingerprint,candidate_receipt_hash:receipt_hash,
   unverified_claims:r,private_custody_readback:true,canonical_mission_verified:false,
   next_action:'resolve_existing_systemia_mission_and_revision'};
 }catch{return deny('private_review_readback_hold')}
}
