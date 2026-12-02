// Signed receipt boundary for the existing heartbeat; no scheduler or I/O.
import {createPublicKey,verify,sign,generateKeyPairSync} from 'node:crypto';
import assert from 'node:assert/strict';
import {classifyRecoveryReceipt} from './recovery-evidence-contract.mjs';

const audience='evercraft.systemia.recovery-observation.v1';
const maxBytes=16384;
const hold=reason=>({status:'hold',reason,scoped_recovery:'unverified',
 application_semantics:'unverified',company_recovery:'unverified',
 receipt_authenticity:'not_verified',release_authorized:false});

export function classifySignedRecoveryReceipt({payload,signature,trustedPublicKey,nowMs,maxAgeMs}={}){
 if(!Buffer.isBuffer(payload)||payload.length===0||payload.length>maxBytes||
    !Buffer.isBuffer(signature)||signature.length!==64||!trustedPublicKey)
  return hold('invalid_signed_receipt_input');
 try{
  const key=trustedPublicKey.type==='public'?trustedPublicKey:createPublicKey(trustedPublicKey);
  if(key.asymmetricKeyType!=='ed25519')return hold('invalid_trusted_key_type');
  if(!verify(null,payload,key,signature))return hold('invalid_receipt_signature');
  const envelope=JSON.parse(payload.toString('utf8'));
  if(!envelope||envelope.audience!==audience)return hold('invalid_receipt_audience');
  const result=classifyRecoveryReceipt(envelope.receipt,nowMs,maxAgeMs);
  return {...result,receipt_authenticity:'trusted_signer_signature_verified',
   release_authorized:false};
 }catch{return hold('signed_receipt_invalid');}
}

export function selfTestSignedRecovery(){
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const other=generateKeyPairSync('ed25519');
 const nowMs=Date.parse('2026-01-01T00:00:00Z'),maxAgeMs=3600000;
 const receipt={schema:audience,observed_at:new Date(nowMs).toISOString(),
 evidence_kind:'owner_verified_rehearsal',production_connections:0,production_cutover:false,
 scope:{discovered_sqlite:3,restored_sqlite:1,organism_files:5,organism_directories:2},
 local_integrity:true,encrypted:true,independent_device:true,destination_checksum:true,
 independent_decryption:true,isolated_restore:true,
 static_read_queries:{candidates:2,prepared:2,executed:1,compile_only:1,unresolved:0}};
 const pack=(r=receipt,a=audience)=>{
  const payload=Buffer.from(JSON.stringify({audience:a,receipt:r}));
  return {payload,signature:sign(null,payload,privateKey),trustedPublicKey:publicKey,nowMs,maxAgeMs};
 };
 const good=pack();
 const result=classifySignedRecoveryReceipt(good);
 assert.equal(result.status,'scoped_recovery_observed');
 assert.equal(result.receipt_authenticity,'trusted_signer_signature_verified');
 assert.equal(result.release_authorized,false);
 assert.equal(result.application_semantics,'unverified');
 const changed=Buffer.from(good.payload);changed[0]^=1;
 const bad=[
  [{...good,payload:changed},'invalid_receipt_signature'],
  [{...good,trustedPublicKey:other.publicKey},'invalid_receipt_signature'],
  [{...good,trustedPublicKey:null},'invalid_signed_receipt_input'],
  [{...good,signature:Buffer.alloc(63)},'invalid_signed_receipt_input'],
  [{...good,payload:Buffer.alloc(maxBytes+1)},'invalid_signed_receipt_input'],
  [pack(receipt,'another-audience'),'invalid_receipt_audience'],
  [pack({...receipt,observed_at:new Date(nowMs-maxAgeMs-1).toISOString()}),'stale_or_invalid_observation'],
  [pack({...receipt,production_cutover:true}),'invalid_evidence_boundary'],
  [pack({...receipt,isolated_restore:false}),'scoped_recovery_evidence_incomplete'],
  [pack({...receipt,static_read_queries:{...receipt.static_read_queries,unresolved:1}}),'static_query_evidence_incomplete']
 ];
 for(const [input,reason] of bad){
  const outcome=classifySignedRecoveryReceipt(input);
  assert.equal(outcome.status,'hold');assert.equal(outcome.reason,reason);
  assert.equal(outcome.release_authorized,false);
 }
 return bad.length+1;
}
