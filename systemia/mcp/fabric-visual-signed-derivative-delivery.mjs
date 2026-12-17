// Independently authorized, immutable retained PNG snapshot. Not mounted by Fabric.
import crypto from 'node:crypto';
import {snapshotDerivativeObjects} from './fabric-visual-derivative-retention.mjs';
import {createRecoveredRasterHandler} from './fabric-visual-recovered-raster-http.mjs';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const scopeKeys=['storeId','origin','sequence','archiveDigest','manifestDigest'];
const keys=['schema',...scopeKeys,'notBeforeMs','expiresAtMs','hashes'].sort().join(',');
const deny=status=>Object.freeze({status,canDeliver:false,publicationAuthority:false,close(){}});
export function derivativeGrantSigningBytes(body){
 if(!body||Object.keys(body).sort().join(',')!==keys||body.schema!=='evercraft.visual-derivative-delivery-grant.v1'||
  typeof body.storeId!=='string'||!/^[a-z0-9][a-z0-9-]{0,95}$/.test(body.storeId)||!integer(body.sequence)||!hex(body.archiveDigest)||!hex(body.manifestDigest)||
  !integer(body.notBeforeMs)||!integer(body.expiresAtMs)||body.expiresAtMs<=body.notBeforeMs||body.expiresAtMs-body.notBeforeMs>86400000||
  !Array.isArray(body.hashes)||body.hashes.length<1||body.hashes.length>36||!body.hashes.every(hex)||new Set(body.hashes).size!==body.hashes.length)throw Error('grant_invalid');
 const origin=new URL(body.origin);
 if(origin.protocol!=='https:'||origin.username||origin.password||origin.search||origin.hash||origin.pathname!=='/visuals'||origin.href!==body.origin)throw Error('grant_invalid');
 return Buffer.from(JSON.stringify([body.schema,...scopeKeys.map(k=>body[k]),body.notBeforeMs,body.expiresAtMs,[...body.hashes].sort()]));
}
const headers={'cache-control':'no-store','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow, noarchive','content-security-policy':"default-src 'none'; sandbox; frame-ancestors 'none'",'referrer-policy':'no-referrer','cross-origin-resource-policy':'same-origin'};
function reject(res,status){res.writeHead(status,{...headers,'content-length':0});res.end();return true;}
export function openSignedDerivativeDelivery({root,anchor,publicKeyPem,grant,clock=Date.now}={}){
 let snapshots,body,lastNow;
 try{
  const trusted=structuredClone(anchor);
  if(!trusted||!scopeKeys.every(k=>Object.hasOwn(trusted,k)))return deny('trusted_anchor_required');
  if(typeof publicKeyPem!=='string'||publicKeyPem.length>4096||!publicKeyPem.startsWith('-----BEGIN PUBLIC KEY-----'))return deny('trusted_key_required');
  const key=crypto.createPublicKey(publicKeyPem);
  if(key.asymmetricKeyType!=='ed25519')return deny('trusted_key_required');
  if(!grant||Object.keys(grant).sort().join(',')!=='body,signature')return deny('grant_invalid');
  body=structuredClone(grant.body);
  const signed=derivativeGrantSigningBytes(body);
  if(scopeKeys.some(k=>trusted[k]!==body[k]))return deny('grant_scope_mismatch');
  if(typeof grant.signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(grant.signature))return deny('signature_invalid');
  const signature=Buffer.from(grant.signature,'base64');
  if(signature.length!==64||signature.toString('base64')!==grant.signature||!crypto.verify(null,signed,key,signature))return deny('signature_invalid');
  lastNow=clock();
  if(!integer(lastNow)||lastNow<body.notBeforeMs||lastNow>=body.expiresAtMs)return deny('grant_not_current');
 }catch{return deny('grant_invalid');}
 try{
  snapshots=snapshotDerivativeObjects({root,archiveDigest:body.archiveDigest,manifestDigest:body.manifestDigest,hashes:body.hashes});
  const now=clock();if(!integer(now)||now<lastNow||now>=body.expiresAtMs)return deny('grant_not_current');lastNow=now;
 }catch{return deny('snapshot_rejected');}
 let closed=false,invalid=false;
 const raster=createRecoveredRasterHandler({canRead:true,readAsset(name){
  const hash=/^derivatives\/([a-f0-9]{64})\.png$/.exec(name)?.[1],entry=snapshots.get(hash);
  return entry?{status:'ok',data:Buffer.from(entry.data),sha256:hash,contentType:'image/png'}:{status:'asset_not_authorized'};
 }});
 return Object.freeze({status:'derivative_delivery_admitted',canDeliver:true,snapshotOnly:true,publicationAuthority:false,objectCount:snapshots.size,
  handle(req,res){
   const raw=String(req.url||'');
   if(raw!=='/visuals/derivatives'&&!raw.startsWith('/visuals/derivatives/')&&!raw.startsWith('/visuals/derivatives?'))return false;
   if(closed||invalid)return reject(res,503);
   let now;try{now=clock();}catch{invalid=true;return reject(res,503);}
   if(!integer(now)||now<lastNow||now<body.notBeforeMs||now>=body.expiresAtMs){invalid=true;return reject(res,503);}lastNow=now;
   return raster(req,res);
  },
  close(){if(!closed){closed=true;snapshots.clear();}}
 });
}
