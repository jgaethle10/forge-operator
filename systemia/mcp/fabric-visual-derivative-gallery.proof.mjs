// Actual retained gallery browser qualification, fixture signer only.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import http from 'node:http';
import {verifyDerivativeRetention} from './fabric-visual-derivative-retention.mjs';
import {derivativeGrantSigningBytes} from './fabric-visual-signed-derivative-delivery.mjs';
import {projectDerivativeGallery,derivativeGalleryDigest,derivativeGallerySigningBytes,openSignedDerivativeGallery} from './fabric-visual-derivative-gallery.mjs';
import {openVisualBrowser} from './fabric-visual-browser-probe.mjs';
const need=(ok,code)=>{if(!ok)throw Error(code);};
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const base='/visuals/derivatives/gallery/';
const route=h=>'/visuals/derivatives/'+h+'.png';
function req(session,url,method='GET',headers={}){
 let status,data,fields;
 const handled=session.handle({url,method,headers},{writeHead(s,h){status=s;fields=h;},end(b){data=b;}});
 return {handled,status,data,fields};
}
async function main(){
 const [root,archiveDigest,manifestDigest,binary]=process.argv.slice(2);
 need(process.argv.length===6&&process.getuid()!==0&&Object.keys(os.networkInterfaces()).join(',')==='lo'&&os.networkInterfaces().lo.some(x=>x.address==='127.0.0.1'&&x.internal),'isolated_loopback_required');
 const before=verifyDerivativeRetention(root,archiveDigest,manifestDigest);
 need(before.logical_derivatives===36&&before.unique_objects===17,'unexpected_archive');
 const raw=fs.readFileSync(path.join(root,'manifest.json'));need(sha(raw)===manifestDigest,'manifest_mismatch');
 const hashes=[...new Set(JSON.parse(raw).entries.map(e=>e.derivativeSha256))].sort();
 const anchor={storeId:'fixture-derivatives',origin:'https://fixture.invalid/visuals',sequence:1,archiveDigest,manifestDigest};
 const key=crypto.generateKeyPairSync('ed25519'),publicKeyPem=key.publicKey.export({type:'spki',format:'pem'});
 let now=1000;
 const body={schema:'evercraft.visual-derivative-delivery-grant.v1',...anchor,notBeforeMs:500,expiresAtMs:1500,hashes};
 const sign=(b,fn)=>({body:b,signature:crypto.sign(null,fn(b),key.privateKey).toString('base64')});
 const project=hashes=>projectDerivativeGallery({root,archiveDigest,manifestDigest,hashes});
 const projection=project(hashes);
 const galleryBody={schema:'evercraft.visual-derivative-gallery-grant.v1',derivativeGrantBody:body,gallerySha256:derivativeGalleryDigest(projection.pages)};
 const options={root,anchor,publicKeyPem,grant:sign(body,derivativeGrantSigningBytes),galleryGrant:sign(galleryBody,derivativeGallerySigningBytes),clock:()=>now};
 const open=o=>openSignedDerivativeGallery({...options,...o});
 let denied=0;
 for(const o of [{galleryGrant:undefined},{grant:undefined},{galleryGrant:sign({...galleryBody,gallerySha256:'0'.repeat(64)},derivativeGallerySigningBytes)},
  {galleryGrant:sign({...galleryBody,derivativeGrantBody:{...body,hashes:[hashes[0]]}},derivativeGallerySigningBytes)},
  {publicKeyPem:crypto.generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'pem'})},{clock:()=>1500}]){
  const s=open(o);try{need(!s.canDeliver,'bad_gallery_admitted');denied++;}finally{s.close();}
 }
 const subBody={...body,hashes:[hashes[0]]},subProjection=project(subBody.hashes);
 const subset=open({grant:sign(subBody,derivativeGrantSigningBytes),galleryGrant:sign({...galleryBody,derivativeGrantBody:subBody,gallerySha256:derivativeGalleryDigest(subProjection.pages)},derivativeGallerySigningBytes)});
 try{
  need(subset.canDeliver&&req(subset,route(hashes[1])).status===404,'subset_scope_failed');
  for(const r of ['standalone','managed']){
   const page=req(subset,base+r+'/');need(page.status===200&&!page.data.toString().includes(hashes[1]),'subset_page_leak');
  }
 }finally{subset.close();}
 const gallery=open({}),work=fs.mkdtempSync(path.join(os.tmpdir(),'visual-derivative-gallery-'));
 let server,browser,pages=0,images=0;
 try{
  need(gallery.canDeliver&&gallery.counts.standalone===18&&gallery.counts.managed===18,'gallery_not_admitted');
  for(const [url,bytes] of projection.pages){
   const get=req(gallery,url),head=req(gallery,url,'HEAD');
   need(get.status===200&&get.data.equals(bytes)&&head.status===200&&head.data===undefined&&head.fields['content-length']===bytes.length,'html_get_head_failed');
   need(get.fields['content-security-policy'].includes('sandbox allow-same-origin')&&get.fields['content-security-policy'].includes("script-src 'none'"),'html_policy_failed');
   get.data.fill(0);need(req(gallery,url).data.equals(bytes),'page_buffer_exposed');
  }
  for(const url of [base+'?x=1',base+'manifest.json','/visuals/derivatives/manifest.json',base+'unknown/'])need(req(gallery,url).status===404,'excluded_route_served');
  need(req(gallery,base,'POST').status===405&&req(gallery,base,'GET',{range:'bytes=0-1'}).status===416&&req(gallery,base,'GET',{'if-none-match':'x'}).status===400,'page_request_restrictions_failed');
  need(!req(gallery,'/visuals/index.json').handled,'unrelated_route_claimed');
  server=http.createServer((q,s)=>{if(!gallery.handle(q,s)){s.writeHead(404,{'content-length':0});s.end();}});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const address='http://127.0.0.1:'+server.address().port;
  browser=await openVisualBrowser({binary,profile:path.join(work,'browser')});
  for(const role of ['standalone','managed']){
   await browser.navigate(address+base);
   need(await browser.evaluate("document.querySelectorAll('main a').length===2"),'landing_links_failed');
   if(role==='standalone')pages++;
   await browser.evaluate("Array.from(document.querySelectorAll('main a')).find(a=>a.getAttribute('href')==="+JSON.stringify(base+role+'/')+").click()");
   await browser.waitFor('location.href === '+JSON.stringify(address+base+role+'/')+' && document.readyState === "complete"');
   await browser.waitFor("document.images.length===18&&Array.from(document.images).every(i=>i.complete)");
   const found=await browser.evaluate("Array.from(document.images).map(i=>({src:i.getAttribute('src'),w:i.naturalWidth,h:i.naturalHeight,declaredW:Number(i.getAttribute('width')),declaredH:Number(i.getAttribute('height'))}))");
   const expected=JSON.parse(raw).entries.filter(e=>e.role===role);
   need(found.length===18&&found.every((e,i)=>e.src===route(expected[i].derivativeSha256)&&e.w===expected[i].width&&e.h===expected[i].height&&e.w===e.declaredW&&e.h===e.declaredH),'gallery_image_decode_failed');
   need(await browser.evaluate("document.querySelectorAll('script,iframe,form,object,embed,link').length===0"),'active_markup_found');
   images+=found.length;pages++;
  }
  now=1500;need(req(gallery,base).status===503&&req(gallery,route(hashes[0])).status===503,'joint_expiry_failed');
  now=1000;need(req(gallery,base).status===503&&req(gallery,route(hashes[0])).status===503,'expiry_not_latched');
 }finally{
  try{await browser?.close();}finally{gallery.close();if(server?.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}fs.rmSync(work,{recursive:true,force:true});}
 }
 const fresh=open({});need(fresh.canDeliver,'close_fixture_not_admitted');fresh.close();
 need(req(fresh,base).status===503&&req(fresh,route(hashes[0])).status===503,'close_not_joint');
 const rollback=open({});try{need(rollback.canDeliver,'rollback_fixture_not_admitted');now=999;need(req(rollback,base).status===503,'rollback_failed');now=1000;need(req(rollback,route(hashes[0])).status===503,'rollback_not_latched');}finally{rollback.close();}
 need(JSON.stringify(verifyDerivativeRetention(root,archiveDigest,manifestDigest))===JSON.stringify(before),'retention_changed');
 console.log(JSON.stringify({schema:'evercraft.visual-derivative-gallery-browser-proof.v1',status:'PASS',browser_pages:pages,browser_image_decodes:images,unique_objects:17,negative_admissions_denied:denied,subset_scope_verified:true,exact_html_get_head_verified:true,joint_expiry_rollback_close_verified:true,retained_archive_readback_verified:true,fixture_signer_only:true,isolated_loopback_listener_started:true,production_integration:false,legacy_motion_parity:false,publication_authority:false,production_mutations:0,cutover_authorized:false},null,2));
}
try{await main();}catch(e){const reason=String(e?.message||'');console.log(JSON.stringify({status:'HOLD',reason:/^[a-z_]+$/.test(reason)?reason:'gallery_proof_failed',production_mutations:0,cutover_authorized:false}));process.exitCode=2;}
