// Pure consumer-side monotonic observation gate; no scheduler, file or key writes.
import {createHash,createPublicKey} from 'node:crypto';
import {classifySignedRecoveryReceipt} from './recovery-signed-receipt.mjs';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const positive=x=>Number.isSafeInteger(x)&&x>0;
const validWatermark=w=>w&&positive(w.sequence)&&Number.isSafeInteger(w.observed_ms)&&
 hex(w.payload_sha256)&&hex(w.signer_sha256);
export function reconcileRecoveryObservation(evidence,previous=null,nowMs){
 const hold=(reason,auth='not_verified')=>({summary:{status:'hold',reason,
  receipt_authenticity:auth,scoped_recovery:'unverified',application_semantics:'unverified',
  company_recovery:'unverified',new_observation:false,release_authorized:false},watermark:previous});
 if(previous!==null&&!validWatermark(previous))return hold('invalid_recovery_watermark');
 if(evidence===null)return {summary:{status:'not_connected',new_observation:false,release_authorized:false},watermark:previous};
 const result=classifySignedRecoveryReceipt({payload:evidence?.payload,signature:evidence?.signature,
  trustedPublicKey:evidence?.trustedPublicKey,maxAgeMs:evidence?.maxAgeMs,nowMs});
 if(result.status!=='scoped_recovery_observed')return {summary:{...result,new_observation:false},watermark:previous};
 const auth=result.receipt_authenticity;
 try{
  const envelope=JSON.parse(evidence.payload.toString('utf8'));
  if(!positive(envelope.sequence))return hold('invalid_signed_sequence',auth);
  const key=evidence.trustedPublicKey.type==='public'?evidence.trustedPublicKey:createPublicKey(evidence.trustedPublicKey);
  const next={sequence:envelope.sequence,observed_ms:Date.parse(envelope.receipt.observed_at),
   payload_sha256:hash(evidence.payload),signer_sha256:hash(key.export({type:'spki',format:'der'}))};
  if(!validWatermark(next))return hold('invalid_recovery_watermark_candidate',auth);
  if(previous){
   if(next.signer_sha256!==previous.signer_sha256)return hold('signer_rotation_requires_review',auth);
   if(next.sequence<previous.sequence)return hold('recovery_sequence_rollback',auth);
   if(next.sequence===previous.sequence){
    if(next.payload_sha256!==previous.payload_sha256)return hold('recovery_sequence_conflict',auth);
    return {summary:{...result,new_observation:false},watermark:previous};
   }
   if(next.observed_ms<=previous.observed_ms)return hold('recovery_observation_time_rollback',auth);
  }
  return {summary:{...result,new_observation:true},watermark:next};
 }catch{return hold('recovery_sequence_invalid',auth);}
}
