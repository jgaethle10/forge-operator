// Verify an independently signed custody transition against a trusted checkpoint.
// No signing key, checkpoint persistence, automatic adoption or publication authority.
// Trusted callers must supply the store binding, prior checkpoint and public key
// independently of the mutable visual store. Recheck under lock before persistence.
import crypto from 'node:crypto';
import {acquireCommercialWriter} from './commercial-writer-authority.mjs';
import {VISUAL_WRITER_LOCK} from './fabric-visual-writer-admission.mjs';
import {inspectVisualCustody} from './fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint} from './fabric-visual-recovery.mjs';

const SCHEMA='evercraft.visual-witness-transition.v1';
const fields=['schema','storeId','origin','sequence','previousFingerprint','nextFingerprint'];
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const store=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9._-]{0,127}$/.test(v);
const seq=v=>Number.isSafeInteger(v)&&v>=0;
function canonicalOrigin(v){
 if(typeof v!=='string'||v.length>2048)throw Error('origin_invalid');
 const u=new URL(v);
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!u.pathname.endsWith('/visuals')||u.href!==v)throw Error('origin_invalid');
 return u.href;
}
export function visualWitnessSigningBytes(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||
    Object.keys(body).length!==fields.length||fields.some(k=>!Object.hasOwn(body,k))||
    body.schema!==SCHEMA||!store(body.storeId)||!seq(body.sequence)||body.sequence===0||
    !digest(body.previousFingerprint)||!digest(body.nextFingerprint)||body.previousFingerprint===body.nextFingerprint)throw Error('transition_invalid');
 canonicalOrigin(body.origin);
 return Buffer.from(JSON.stringify(fields.map(k=>body[k])),'utf8');
}
const reply=(status,extra={})=>Object.freeze({schema:'evercraft.visual-witness-verification.v1',status,
 checkpointPersisted:false,storageMutated:false,publicationAuthority:false,...extra});

export function verifyVisualWitnessTransition({stateDir,origin,storeId,prior,publicKeyPem,approval,lockOptions={},ownerUid=process.getuid()}={}){
 let body;
 try{
  canonicalOrigin(origin);
  if(!store(storeId)||!prior||prior.storeId!==storeId||prior.origin!==origin||
     !seq(prior.sequence)||prior.sequence===Number.MAX_SAFE_INTEGER||!digest(prior.fingerprint))return reply('trusted_checkpoint_required');
  if(typeof publicKeyPem!=='string'||publicKeyPem.length>4096||!publicKeyPem.startsWith('-----BEGIN PUBLIC KEY-----'))return reply('trusted_key_required');
  const key=crypto.createPublicKey(publicKeyPem);
  if(key.asymmetricKeyType!=='ed25519')return reply('trusted_key_required');
  if(!approval||typeof approval!=='object'||Object.keys(approval).length!==2||
     !Object.hasOwn(approval,'body')||!Object.hasOwn(approval,'signature'))return reply('approval_invalid');
  body=approval.body;
  const bytes=visualWitnessSigningBytes(body);
  if(body.storeId!==storeId||body.origin!==origin)return reply('scope_mismatch');
  if(body.sequence!==prior.sequence+1||body.previousFingerprint!==prior.fingerprint)return reply('checkpoint_mismatch');
  if(typeof approval.signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(approval.signature))return reply('signature_invalid');
  const signature=Buffer.from(approval.signature,'base64');
  if(signature.length!==64||signature.toString('base64')!==approval.signature||
     !crypto.verify(null,bytes,key,signature))return reply('signature_invalid');
 }catch{return reply('approval_invalid');}
 const lease=acquireCommercialWriter({lockPath:VISUAL_WRITER_LOCK,...lockOptions});
 if(!lease.acquired)return reply('standby',{authority:lease.state});
 try{
  const inventory=inspectVisualCustody({stateDir,origin,ownerUid});
  if(!inventory.ok||!inventory.bundles.length)return reply('custody_rejected');
  if(visualCustodyFingerprint(inventory,origin)!==body.nextFingerprint)return reply('candidate_mismatch');
  // Verification is a point-in-time receipt, not a durable compare-and-swap.
  return reply('authorized_candidate_verified',{
   nextCheckpoint:Object.freeze({storeId,origin,sequence:body.sequence,fingerprint:body.nextFingerprint}),
   signatureVerified:true,liveCustodyMatched:true,requiresLockedCheckpointCommit:true
  });
 }catch{return reply('custody_rejected');}
 finally{lease.release();}
}
