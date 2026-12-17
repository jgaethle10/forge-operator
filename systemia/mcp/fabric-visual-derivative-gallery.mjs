// Generated private historical gallery, not a Fabric mount or publication grant.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {verifyDerivativeRetention} from './fabric-visual-derivative-retention.mjs';
import {openSignedDerivativeDelivery,derivativeGrantSigningBytes} from './fabric-visual-signed-derivative-delivery.mjs';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const base='/visuals/derivatives/gallery/';
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const need=(ok,code)=>{if(!ok)throw Error(code);};
const roles=['standalone','managed'];
const html=(title,body)=>Buffer.from('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+title+'</title></head><body><main>'+body+'</main></body></html>\n');
export function projectDerivativeGallery({root,archiveDigest,manifestDigest,hashes}){
 const receipt=verifyDerivativeRetention(root,archiveDigest,manifestDigest);
 const raw=fs.readFileSync(path.join(root,'manifest.json'));
 need(raw.length<=1024*1024&&sha(raw)===manifestDigest,'gallery_manifest_mismatch');
 need(Array.isArray(hashes)&&hashes.length>0&&hashes.length<=36&&hashes.every(hex)&&new Set(hashes).size===hashes.length,'gallery_scope_invalid');
 const approved=new Set(hashes),entries=JSON.parse(raw).entries;
 need(hashes.every(h=>entries.some(e=>e.derivativeSha256===h)),'gallery_scope_invalid');
 const pages=new Map(),counts={};
 pages.set(base,html('Historical artwork','<h1>Historical artwork</h1><p>Recovered static artwork previews</p><ul>'+roles.map(r=>'<li><a href="'+base+r+'/">'+r+'</a></li>').join('')+'</ul>'));
 for(const role of roles){
  const selected=entries.filter(e=>e.role===role&&approved.has(e.derivativeSha256));
  counts[role]=selected.length;
  const body='<nav><a href="'+base+'">Historical artwork</a></nav><h1>'+role+'</h1>'+selected.map((e,i)=>{
   need(hex(e.derivativeSha256)&&Number.isInteger(e.width)&&e.width>0&&e.width<=1600&&Number.isInteger(e.height)&&e.height>0&&e.height<=1600,'gallery_entry_invalid');
   const src='/visuals/derivatives/'+e.derivativeSha256+'.png';
   return '<figure><img src="'+src+'" width="'+e.width+'" height="'+e.height+'" alt="Recovered artwork '+(i+1)+'"><figcaption>Artwork '+(i+1)+'</figcaption></figure>';
  }).join('');
  pages.set(base+role+'/',html(role,body));
 }
 need(JSON.stringify(verifyDerivativeRetention(root,archiveDigest,manifestDigest))===JSON.stringify(receipt),'gallery_retention_changed');
 return {pages,counts};
}
export function derivativeGalleryDigest(pages){
 return sha(JSON.stringify({schema:'evercraft.visual-derivative-gallery-manifest.v1',entries:[...pages].map(([route,bytes])=>({route,bytes:bytes.length,sha256:sha(bytes)})).sort((a,b)=>a.route<b.route?-1:a.route>b.route?1:0)}));
}
// Separate signature binds exact HTML projection to the exact raster grant body.
export function derivativeGallerySigningBytes(body){
 need(body&&Object.keys(body).sort().join(',')==='derivativeGrantBody,gallerySha256,schema'&&body.schema==='evercraft.visual-derivative-gallery-grant.v1'&&hex(body.gallerySha256),'gallery_grant_invalid');
 return Buffer.from(JSON.stringify([body.schema,sha(derivativeGrantSigningBytes(body.derivativeGrantBody)),body.gallerySha256]));
}
const headers={'cache-control':'no-store','x-content-type-options':'nosniff','x-robots-tag':'noindex, nofollow, noarchive','content-security-policy':"default-src 'none'; script-src 'none'; img-src 'self'; sandbox allow-same-origin; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",'cross-origin-resource-policy':'same-origin','referrer-policy':'no-referrer'};
const deny=status=>Object.freeze({status,canDeliver:false,publicationAuthority:false,close(){}});
function reject(res,status,extra={}){res.writeHead(status,{...headers,'content-length':0,...extra});res.end();return true;}
export function openSignedDerivativeGallery({root,anchor,publicKeyPem,grant,galleryGrant,clock=Date.now}={}){
 let raster,projection,body,current;
 try{
  body=structuredClone(grant.body);
  const g=structuredClone(galleryGrant);
  need(g&&Object.keys(g).sort().join(',')==='body,signature','gallery_grant_invalid');
  need(derivativeGrantSigningBytes(body).equals(derivativeGrantSigningBytes(g.body.derivativeGrantBody)),'gallery_scope_mismatch');
  const signed=derivativeGallerySigningBytes(g.body),key=crypto.createPublicKey(publicKeyPem);
  need(key.asymmetricKeyType==='ed25519'&&typeof g.signature==='string'&&/^[A-Za-z0-9+/]{86}==$/.test(g.signature),'gallery_signature_invalid');
  const sig=Buffer.from(g.signature,'base64');need(sig.length===64&&sig.toString('base64')===g.signature&&crypto.verify(null,signed,key,sig),'gallery_signature_invalid');
  current=clock();
  raster=openSignedDerivativeDelivery({root,anchor,publicKeyPem,grant:{body,signature:grant.signature},clock:()=>current});
  need(raster.canDeliver,'raster_admission_failed');
  projection=projectDerivativeGallery({root,archiveDigest:body.archiveDigest,manifestDigest:body.manifestDigest,hashes:body.hashes});
  need(derivativeGalleryDigest(projection.pages)===g.body.gallerySha256,'gallery_digest_mismatch');
  const now=clock();need(Number.isSafeInteger(now)&&now>=current&&now<body.expiresAtMs,'gallery_not_current');current=now;
 }catch(e){raster?.close();return deny(/^[a-z_]+$/.test(e?.message||'')?e.message:'gallery_admission_failed');}
 let closed=false,invalid=false;
 return Object.freeze({status:'derivative_gallery_admitted',canDeliver:true,publicationAuthority:false,counts:Object.freeze({...projection.counts}),
  handle(req,res){
   const url=String(req.url||'');
   if(url!=='/visuals/derivatives'&&!url.startsWith('/visuals/derivatives/')&&!url.startsWith('/visuals/derivatives?'))return false;
   if(closed||invalid)return reject(res,503);
   let now;try{now=clock();}catch{invalid=true;raster.close();return reject(res,503);}
   if(!Number.isSafeInteger(now)||now<current||now<body.notBeforeMs||now>=body.expiresAtMs){invalid=true;raster.close();return reject(res,503);}current=now;
   const page=projection.pages.get(url);
   if(!page)return raster.handle(req,res);
   if(req.method!=='GET'&&req.method!=='HEAD')return reject(res,405,{allow:'GET, HEAD'});
   if(req.headers?.range!==undefined)return reject(res,416);
   if(['if-match','if-none-match','if-modified-since','if-unmodified-since','if-range'].some(k=>req.headers?.[k]!==undefined))return reject(res,400);
   res.writeHead(200,{...headers,'content-type':'text/html; charset=utf-8','content-length':page.length});
   res.end(req.method==='HEAD'?undefined:Buffer.from(page));return true;
  },
  close(){if(!closed){closed=true;raster.close();projection.pages.clear();}}
 });
}
