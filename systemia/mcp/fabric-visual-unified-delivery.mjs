// Joint lifetime for independently signed catalog/presentation and retained artwork.
// Owner chooses both anchors; this does not infer a custody relationship or grant publication.
import path from 'node:path';
import {openPresentedVisualDelivery} from './fabric-visual-combined-delivery.mjs';
import {openSignedDerivativeGallery} from './fabric-visual-derivative-gallery.mjs';
const deny=status=>Object.freeze({status,canDeliver:false,publicationAuthority:false,close(){}});
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const scoped=(url,base)=>url===base||url.startsWith(base+'/')||url.startsWith(base+'?');
const reject=res=>{res.writeHead(503,{'cache-control':'no-store','content-length':0,'x-content-type-options':'nosniff'});res.end();return true;};
export function openUnifiedVisualDelivery(options={}){
 let presentation,gallery,retained=false,current,start,end;
 const clock=options.clock??Date.now;
 try{
  const {derivativeGalleryTrust:input,clock:ignored,...rest}=options;
  const original=structuredClone(rest),trust=structuredClone(input);
  if(!trust||!trust.anchor||!trust.root||trust.anchor.origin!==original.origin||
    !path.isAbsolute(trust.root)||!path.isAbsolute(original.stateDir)||
    trust.root===original.stateDir||trust.root.startsWith(original.stateDir+'/')||original.stateDir.startsWith(trust.root+'/'))return deny('unified_trust_required');
  current=clock();if(!integer(current))return deny('unified_clock_invalid');
  presentation=openPresentedVisualDelivery({...original,clock:()=>current});
  if(!presentation.canDeliver)return deny(presentation.status);
  // Reserve the derivative namespace. Never shadow an existing catalog entry.
  let status,data;
  presentation.handle({url:'/visuals/index.json',method:'GET',headers:{}},{writeHead(s){status=s;},end(b){data=b;}});
  if(status!==200||!Buffer.isBuffer(data)||JSON.parse(data).entries.some(e=>e.slug==='derivatives'))return deny('derivative_namespace_conflict');
  gallery=openSignedDerivativeGallery({...trust,publicKeyPem:original.publicKeyPem,clock:()=>current});
  if(!gallery.canDeliver)return deny('unified_gallery_rejected');
  const bodies=[original.catalogGrant.body,original.rasterGrant.body,original.presentationGrant.body,trust.grant.body];
  start=Math.max(...bodies.map(b=>b.notBeforeMs));end=Math.min(...bodies.map(b=>b.expiresAtMs));
  const now=clock();if(!integer(now)||now<current||now<start||now>=end)return deny('unified_grant_not_current');current=now;
  let closed=false;
  function close(){if(!closed){closed=true;try{gallery.close();}finally{presentation.close();}}}
  const session=Object.freeze({status:'presented_delivery_admitted',canDeliver:true,presentationAdmitted:true,derivativeGalleryAdmitted:true,snapshotOnly:true,publicationAuthority:false,
   handle(req,res){
    const url=String(req.url||'');
    if(!scoped(url,'/visuals')&&!scoped(url,'/api/visuals'))return false;
    if(closed)return reject(res);
    let now;try{now=clock();}catch{close();return reject(res);}
    if(!integer(now)||now<current||now<start||now>=end){close();return reject(res);}current=now;
    return scoped(url,'/visuals/derivatives')?gallery.handle(req,res):presentation.handle(req,res);
   },close});
  retained=true;return session;
 }catch{return deny('unified_admission_failed');}
 finally{if(!retained){try{gallery?.close();}finally{presentation?.close();}}}
}
