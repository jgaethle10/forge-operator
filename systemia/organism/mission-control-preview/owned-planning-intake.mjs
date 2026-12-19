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
