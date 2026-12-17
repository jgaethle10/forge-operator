// Isolated, signed catalog projection. Never exposes raw archived JSON,
// active documents, source references, payment links, or write authority.
// A fixture or owner-provided signer approves the exact projected bytes.
import crypto from 'node:crypto';
import {openVisualRecovery} from './fabric-visual-recovery.mjs';

const SCHEMA='evercraft.visual-catalog-delivery-grant.v1';
const fields=['schema','storeId','origin','sequence','fingerprint','catalogSha256','notBeforeMs','expiresAtMs'];
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const store=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9._-]{0,127}$/.test(x);
function originOK(x){
 try{const u=new URL(x);return typeof x==='string'&&u.href===x&&u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname.endsWith('/visuals');}catch{return false;}
}
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');

export function projectVisualCatalog(index){
 if(index?.schema!=='evercraft.fabric.visual-desk-index.v1'||!Array.isArray(index.stories)||
   index.stories.length>512||index.count!==index.stories.length)throw Error('catalog_invalid');
 const seen=new Set();
 const entries=index.stories.map(e=>{
  if(!e||typeof e.slug!=='string'||!/^[a-z0-9-]{1,96}$/.test(e.slug)||seen.has(e.slug)||
     !['evidence_story','commercial_campaign'].includes(e.kind)||e.publicationAuthority!==false||
     typeof e.title!=='string'||!e.title.trim()||e.title.length>512||/[\u0000-\u001f\u007f]/.test(e.title))throw Error('catalog_entry_invalid');
  seen.add(e.slug);
  return {slug:e.slug,kind:e.kind,title:e.title};
 }).sort((a,b)=>a.slug<b.slug?-1:a.slug>b.slug?1:0);
 // Titles are JSON strings, not trusted markup. Consumers must use text-only rendering.
 const data=Buffer.from(JSON.stringify({schema:'evercraft.visual-catalog-projection.v1',count:entries.length,entries,publicationAuthority:false})+'\n','utf8');
 if(data.length>1024*1024)throw Error('catalog_too_large');
 return data;
}
export function catalogGrantSigningBytes(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==fields.length||
    fields.some(k=>!Object.hasOwn(body,k))||body.schema!==SCHEMA||!store(body.storeId)||!originOK(body.origin)||
    !integer(body.sequence)||!digest(body.fingerprint)||!digest(body.catalogSha256)||
    !integer(body.notBeforeMs)||!integer(body.expiresAtMs)||body.expiresAtMs<=body.notBeforeMs||
    body.expiresAtMs-body.notBeforeMs>86400000)throw Error('catalog_grant_invalid');
 return Buffer.from(JSON.stringify(fields.map(k=>body[k])),'utf8');
}
const denied=status=>Object.freeze({status,canDeliver:false,publicationAuthority:false,close(){}});
const headers=Object.freeze({'cache-control':'no-store','x-content-type-options':'nosniff',
 'x-robots-tag':'noindex, nofollow, noarchive','content-security-policy':"default-src 'none'; sandbox; frame-ancestors 'none'",
 'referrer-policy':'no-referrer','cross-origin-resource-policy':'same-origin'});
export function openSignedCatalogDelivery({stateDir,origin,storeId,checkpoint,publicKeyPem,grant,lockOptions={},ownerUid=process.getuid(),clock=Date.now}={}){
 let body,lastNow;
 try{
  if(!store(storeId)||!originOK(origin)||!checkpoint||checkpoint.storeId!==storeId||checkpoint.origin!==origin||
     !integer(checkpoint.sequence)||!digest(checkpoint.fingerprint))return denied('trusted_checkpoint_required');
  if(typeof publicKeyPem!=='string'||publicKeyPem.length>4096||!publicKeyPem.startsWith('-----BEGIN PUBLIC KEY-----'))return denied('trusted_key_required');
  const key=crypto.createPublicKey(publicKeyPem);
  if(key.asymmetricKeyType!=='ed25519')return denied('trusted_key_required');
  if(!grant||Object.keys(grant).length!==2||!Object.hasOwn(grant,'body')||!Object.hasOwn(grant,'signature'))return denied('grant_invalid');
  body=structuredClone(grant.body);
  const bytes=catalogGrantSigningBytes(body);
  if(body.storeId!==storeId||body.origin!==origin||body.sequence!==checkpoint.sequence||body.fingerprint!==checkpoint.fingerprint)return denied('grant_scope_mismatch');
  if(typeof grant.signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(grant.signature))return denied('signature_invalid');
  const sig=Buffer.from(grant.signature,'base64');
  if(sig.length!==64||sig.toString('base64')!==grant.signature||!crypto.verify(null,bytes,key,sig))return denied('signature_invalid');
  lastNow=clock();
  if(!integer(lastNow)||lastNow<body.notBeforeMs||lastNow>=body.expiresAtMs)return denied('grant_not_current');
 }catch{return denied('grant_invalid');}
 const recovery=openVisualRecovery({stateDir,origin,expectedFingerprint:body.fingerprint,lockOptions,ownerUid});
 if(!recovery.canRecover){recovery.close();return denied(recovery.admission);}
 let retained=false;
 try{
  const payload=projectVisualCatalog(recovery.readIndex());
  if(sha(payload)!==body.catalogSha256)return denied('catalog_authorization_mismatch');
  let closed=false,invalid=false;
  function reject(res,status,extra={}){res.writeHead(status,{...headers,'content-length':0,...extra});res.end();return true;}
  const handle=(req,res)=>{
   const url=String(req.url||'');
   // Own only the exact catalog route, including refusal of query aliases.
   if(url!=='/visuals/index.json'&&!url.startsWith('/visuals/index.json?'))return false;
   if(req.method!=='GET'&&req.method!=='HEAD')return reject(res,405,{allow:'GET, HEAD'});
   if(url!=='/visuals/index.json')return reject(res,404);
   if(req.headers?.range!==undefined)return reject(res,416);
   if(['if-match','if-none-match','if-modified-since','if-unmodified-since','if-range'].some(k=>req.headers?.[k]!==undefined))return reject(res,400);
   if(closed||invalid)return reject(res,503);
   let now;try{now=clock();}catch{invalid=true;return reject(res,503);}
   if(!integer(now)||now<lastNow||now<body.notBeforeMs||now>=body.expiresAtMs){invalid=true;return reject(res,503);}
   lastNow=now;
   // Serve the signed immutable snapshot, not the mutable archived JSON file.
   res.writeHead(200,{...headers,'content-type':'application/json; charset=utf-8','content-length':payload.length});
   res.end(req.method==='HEAD'?undefined:Buffer.from(payload));return true;
  };
  retained=true;
  return Object.freeze({status:'signed_catalog_admitted',canDeliver:true,publicationAuthority:false,
   snapshotOnly:true,handle,close(){if(!closed){closed=true;recovery.close();}}});
 }catch{return denied('catalog_projection_rejected');}
 finally{if(!retained)recovery.close();}
}
