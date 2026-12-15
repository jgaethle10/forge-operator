// Signed, time-bounded recovered raster delivery admission.
// No Fabric mounting, signing key, trust provisioning or external publishing.
// Store identity, checkpoint, public key and clock are trusted startup inputs,
// never supplied by the HTTP requester. Requires independently retained anchor.
import crypto from 'node:crypto';
import {openRecoveredVisualAssets} from './fabric-visual-recovered-assets.mjs';
import {createRecoveredRasterHandler} from './fabric-visual-recovered-raster-http.mjs';

const schema='evercraft.visual-raster-delivery-grant.v1';
const fields=['schema','storeId','origin','sequence','fingerprint','notBeforeMs','expiresAtMs','assets'];
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const raster=v=>typeof v==='string'&&/^[a-z0-9-]{1,96}\/[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}\.(?:png|jpg|jpeg|webp)$/.test(v);
const integer=v=>Number.isSafeInteger(v)&&v>=0;
function validOrigin(v){
 try{const u=new URL(v);return u.protocol==='https:'&&u.href===v&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname.endsWith('/visuals');}catch{return false;}
}
export function rasterGrantSigningBytes(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==fields.length||
    fields.some(k=>!Object.hasOwn(body,k))||body.schema!==schema||
    typeof body.storeId!=='string'||!/^[a-z0-9][a-z0-9._-]{0,127}$/.test(body.storeId)||
    !validOrigin(body.origin)||!integer(body.sequence)||!digest(body.fingerprint)||
    !integer(body.notBeforeMs)||!integer(body.expiresAtMs)||body.expiresAtMs<=body.notBeforeMs||
    body.expiresAtMs-body.notBeforeMs>86400000||
    !Array.isArray(body.assets)||!body.assets.length||body.assets.length>256)throw Error('grant_invalid');
 const names=new Set();
 const assets=body.assets.map(a=>{
  if(!a||Object.keys(a).length!==2||!Object.hasOwn(a,'path')||!Object.hasOwn(a,'sha256')||
     !raster(a.path)||!digest(a.sha256)||names.has(a.path))throw Error('grant_invalid');
  names.add(a.path);return [a.path,a.sha256];
 }).sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
 return Buffer.from(JSON.stringify([...fields.slice(0,-1).map(k=>body[k]),assets]),'utf8');
}
const denied=status=>Object.freeze({status,canDeliver:false,publicationAuthority:false,close(){}});
export function openSignedRasterDelivery({stateDir,origin,storeId,checkpoint,publicKeyPem,grant,lockOptions={},ownerUid=process.getuid(),clock=Date.now}={}){
 let body,lastNow;
 try{
  if(!checkpoint||checkpoint.storeId!==storeId||checkpoint.origin!==origin||
     !integer(checkpoint.sequence)||!digest(checkpoint.fingerprint))return denied('trusted_checkpoint_required');
  if(typeof publicKeyPem!=='string'||publicKeyPem.length>4096||!publicKeyPem.startsWith('-----BEGIN PUBLIC KEY-----'))return denied('trusted_key_required');
  const key=crypto.createPublicKey(publicKeyPem);
  if(key.asymmetricKeyType!=='ed25519')return denied('trusted_key_required');
  if(!grant||Object.keys(grant).length!==2||!Object.hasOwn(grant,'body')||!Object.hasOwn(grant,'signature'))return denied('grant_invalid');
  body=structuredClone(grant.body);
  const bytes=rasterGrantSigningBytes(body);
  if(body.storeId!==storeId||body.origin!==origin||body.sequence!==checkpoint.sequence||body.fingerprint!==checkpoint.fingerprint)return denied('grant_scope_mismatch');
  if(typeof grant.signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(grant.signature))return denied('signature_invalid');
  const sig=Buffer.from(grant.signature,'base64');
  if(sig.length!==64||sig.toString('base64')!==grant.signature||!crypto.verify(null,bytes,key,sig))return denied('signature_invalid');
  lastNow=clock();
  if(!integer(lastNow)||lastNow<body.notBeforeMs||lastNow>=body.expiresAtMs)return denied('grant_not_current');
 }catch{return denied('grant_invalid');}
 const reader=openRecoveredVisualAssets({stateDir,origin,expectedFingerprint:body.fingerprint,allowedAssets:body.assets,lockOptions,ownerUid});
 if(!reader.canRead){reader.close();return denied(reader.status);}
 let closed=false,invalidated=false;
 const guarded={canRead:true,readAsset(name){
  if(closed||invalidated)return {status:'closed'};
  let now;
  try{now=clock();}catch{invalidated=true;return {status:'grant_not_current'};}
  // Latch expiry or observed backward clock movement until explicit restart.
  if(!integer(now)||now<lastNow||now>=body.expiresAtMs||now<body.notBeforeMs){invalidated=true;return {status:'grant_not_current'};}
  lastNow=now;return reader.readAsset(name);
 }};
 const handle=createRecoveredRasterHandler(guarded);
 return Object.freeze({status:'signed_delivery_admitted',canDeliver:true,publicationAuthority:false,
  handle,close(){if(!closed){closed=true;reader.close();}}});
}
