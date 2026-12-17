// Combined catalog and raster delivery under one exclusive recovery lease.
// Explicitly signed immutable snapshots, not a live filesystem server.
// No signing key, public mount, HTML/SVG serving, ingestion or writer authority.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {openVisualRecovery,visualCustodyFingerprint} from './fabric-visual-recovery.mjs';
import {inspectVisualCustody} from './fabric-visual-custody-inventory.mjs';
import {projectVisualCatalog,catalogGrantSigningBytes} from './fabric-visual-signed-catalog-delivery.mjs';
import {rasterGrantSigningBytes} from './fabric-visual-signed-raster-delivery.mjs';
import {createRecoveredRasterHandler} from './fabric-visual-recovered-raster-http.mjs';
import {projectVisualPresentation,visualPresentationDigest,presentationGrantSigningBytes} from './fabric-visual-presentation.mjs';

const MAX_RASTER_BYTES=32*1024*1024;
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const denied=status=>Object.freeze({status,canDeliver:false,publicationAuthority:false,close(){}});
const types={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'};
const headers=Object.freeze({'cache-control':'no-store','x-content-type-options':'nosniff',
 'x-robots-tag':'noindex, nofollow, noarchive','content-security-policy':"default-src 'none'; sandbox; frame-ancestors 'none'",
 'referrer-policy':'no-referrer','cross-origin-resource-policy':'same-origin'});
function reject(res,status,extra={}){res.writeHead(status,{...headers,'content-length':0,...extra});res.end();return true;}
function signedBody(grant,signingBytes,key,anchor){
 if(!grant||Object.keys(grant).length!==2||!Object.hasOwn(grant,'body')||!Object.hasOwn(grant,'signature'))throw Error('grant_invalid');
 const body=structuredClone(grant.body);
 const bytes=signingBytes(body);
 if(['storeId','origin','sequence','fingerprint'].some(k=>body[k]!==anchor[k]))throw Error('grant_scope_mismatch');
 if(typeof grant.signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(grant.signature))throw Error('signature_invalid');
 const sig=Buffer.from(grant.signature,'base64');
 if(sig.length!==64||sig.toString('base64')!==grant.signature||!crypto.verify(null,bytes,key,sig))throw Error('signature_invalid');
 return body;
}
function snapshotRaster(stateDir,asset,file,ownerUid){
 const target=path.join(stateDir,asset.path);
 if(fs.realpathSync(target)!==target)throw Error('raster_snapshot_changed');
 const st=fs.lstatSync(target);
 if(!st.isFile()||st.uid!==ownerUid||st.nlink!==1||(st.mode&0o022)||st.size!==file.bytes)throw Error('raster_snapshot_changed');
 const fd=fs.openSync(target,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
 try{
  const same=x=>x.isFile()&&x.dev===st.dev&&x.ino===st.ino&&x.uid===st.uid&&x.nlink===1&&x.mode===st.mode&&x.size===st.size&&x.mtimeMs===st.mtimeMs&&x.ctimeMs===st.ctimeMs;
  if(!same(fs.fstatSync(fd)))throw Error('raster_snapshot_changed');
  const data=Buffer.alloc(st.size);let offset=0;
  while(offset<data.length){const n=fs.readSync(fd,data,offset,data.length-offset,offset);if(!n)throw Error('raster_snapshot_changed');offset+=n;}
  if(!same(fs.fstatSync(fd))||!same(fs.lstatSync(target))||sha(data)!==asset.sha256)throw Error('raster_snapshot_changed');
  return {data,sha256:asset.sha256,contentType:types[path.extname(asset.path)]};
 }finally{fs.closeSync(fd);}
}
function openDelivery({stateDir,origin,storeId,checkpoint,publicKeyPem,catalogGrant,rasterGrant,presentationGrant,lockOptions={},ownerUid=process.getuid(),clock=Date.now}={},presented=false){
 let catalog,raster,presentation,anchor,lastNow,start,end;
 try{
  anchor=structuredClone(checkpoint);
  if(!anchor||anchor.storeId!==storeId||anchor.origin!==origin||!integer(anchor.sequence)||!digest(anchor.fingerprint))return denied('trusted_checkpoint_required');
  if(typeof publicKeyPem!=='string'||publicKeyPem.length>4096||!publicKeyPem.startsWith('-----BEGIN PUBLIC KEY-----'))return denied('trusted_key_required');
  const key=crypto.createPublicKey(publicKeyPem);
  if(key.asymmetricKeyType!=='ed25519')return denied('trusted_key_required');
  catalog=signedBody(catalogGrant,catalogGrantSigningBytes,key,anchor);
  raster=signedBody(rasterGrant,rasterGrantSigningBytes,key,anchor);
  start=Math.max(catalog.notBeforeMs,raster.notBeforeMs);end=Math.min(catalog.expiresAtMs,raster.expiresAtMs);
  if(presented){
   presentation=signedBody(presentationGrant,presentationGrantSigningBytes,key,anchor);
   start=Math.max(start,presentation.notBeforeMs);end=Math.min(end,presentation.expiresAtMs);
  }
  lastNow=clock();
  if(!integer(lastNow)||lastNow<start||lastNow>=end)return denied('grant_not_current');
 }catch(e){const status=e?.message;return denied(['signature_invalid','grant_scope_mismatch'].includes(status)?status:'grant_invalid');}
 const recovery=openVisualRecovery({stateDir,origin,expectedFingerprint:anchor.fingerprint,lockOptions,ownerUid});
 if(!recovery.canRecover){recovery.close();return denied(recovery.admission);}
 let retained=false;
 try{
  const payload=projectVisualCatalog(recovery.readIndex());
  if(sha(payload)!==catalog.catalogSha256)return denied('catalog_authorization_mismatch');
  const pages=presented?projectVisualPresentation(payload,raster.assets):new Map();
  if(presented&&visualPresentationDigest(pages)!==presentation.presentationSha256)return denied('presentation_authorization_mismatch');
  const inventory=inspectVisualCustody({stateDir,origin,ownerUid});
  if(!inventory.ok||visualCustodyFingerprint(inventory,origin)!==anchor.fingerprint)return denied('custody_changed');
  const files=new Map(inventory.files.map(f=>[f.path,f])),snapshots=new Map();
  let total=0;
  for(const a of raster.assets){
   const f=files.get(a.path);
   if(!f||f.sha256!==a.sha256)return denied('asset_authorization_mismatch');
   total+=f.bytes;if(total>MAX_RASTER_BYTES)return denied('raster_snapshot_budget_exceeded');
   snapshots.set(a.path,snapshotRaster(stateDir,a,f,ownerUid));
  }
  const rasterHandle=createRecoveredRasterHandler({canRead:true,readAsset(name){
   const s=snapshots.get(name);return s?{status:'ok',...s,data:Buffer.from(s.data)}:{status:'asset_not_authorized'};
  }});
  // Validate every approved raster with the existing media gate before admitting either surface.
  for(const a of raster.assets){
   let status;
   rasterHandle({url:'/visuals/'+a.path,method:'HEAD',headers:{}},{writeHead(s){status=s;},end(){}});
   if(status!==200)return denied('raster_media_gate_rejected');
  }
  const recheck=inspectVisualCustody({stateDir,origin,ownerUid});
  if(!recheck.ok||visualCustodyFingerprint(recheck,origin)!==anchor.fingerprint)return denied('custody_changed');
  const now=clock();
  if(!integer(now)||now<lastNow||now>=end)return denied('grant_not_current');
  lastNow=now;
  let closed=false,invalid=false;
  function handle(req,res){
   const url=String(req.url||'');
   const scoped=base=>url===base||url.startsWith(base+'/')||url.startsWith(base+'?');
   if(!scoped('/visuals')&&!scoped('/api/visuals'))return false;
   if(closed||invalid)return reject(res,503);
   let current;try{current=clock();}catch{invalid=true;return reject(res,503);}
   if(!integer(current)||current<lastNow||current<start||current>=end){invalid=true;return reject(res,503);}
   lastNow=current;
   if(req.method!=='GET'&&req.method!=='HEAD')return reject(res,405,{allow:'GET, HEAD'});
   if(scoped('/api/visuals'))return reject(res,404);
   if(url==='/visuals/index.json'){
    if(req.headers?.range!==undefined)return reject(res,416);
    if(['if-match','if-none-match','if-modified-since','if-unmodified-since','if-range'].some(k=>req.headers?.[k]!==undefined))return reject(res,400);
    res.writeHead(200,{...headers,'content-type':'application/json; charset=utf-8','content-length':payload.length});
    res.end(req.method==='HEAD'?undefined:Buffer.from(payload));return true;
   }
   if(pages.has(url)){
    if(req.headers?.range!==undefined)return reject(res,416);
    if(['if-match','if-none-match','if-modified-since','if-unmodified-since','if-range'].some(k=>req.headers?.[k]!==undefined))return reject(res,400);
    const page=pages.get(url);
    res.writeHead(200,{...headers,'content-security-policy':"default-src 'none'; script-src 'none'; img-src 'self'; sandbox allow-same-origin; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",'content-type':'text/html; charset=utf-8','content-length':page.length});
    res.end(req.method==='HEAD'?undefined:Buffer.from(page));return true;
   }
   return rasterHandle(req,res);
  }
  retained=true;
  return Object.freeze({status:presented?'presented_delivery_admitted':'combined_delivery_admitted',canDeliver:true,snapshotOnly:true,presentationAdmitted:presented,publicationAuthority:false,
   handle,close(){if(!closed){closed=true;snapshots.clear();pages.clear();recovery.close();}}});
 }catch{return denied('combined_snapshot_rejected');}
 finally{if(!retained)recovery.close();}
}

export function openCombinedVisualDelivery(options={}){return openDelivery(options,false);}
export function openPresentedVisualDelivery(options={}){return openDelivery(options,true);}
