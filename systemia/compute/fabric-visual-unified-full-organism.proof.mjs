// Full disposable Local Organism proof, separate from ordinary regression tests.
// Run in an isolated network namespace with loopback only and clean HOME/TMPDIR.
// This exercises real existing Core/Kaidance workers, not synthetic replacements.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {startLocalOrganism} from './local-organism.mjs';
import {inspectVisualCustody} from '../mcp/fabric-visual-custody-inventory.mjs';
import {openVisualRecovery,visualCustodyFingerprint} from '../mcp/fabric-visual-recovery.mjs';
import {materializeVisualBundle} from '../mcp/fabric-visual-materialization.mjs';
import {projectVisualCatalog,catalogGrantSigningBytes} from '../mcp/fabric-visual-signed-catalog-delivery.mjs';
import {rasterGrantSigningBytes} from '../mcp/fabric-visual-signed-raster-delivery.mjs';
import {projectVisualPresentation,visualPresentationDigest,presentationGrantSigningBytes} from '../mcp/fabric-visual-presentation.mjs';
import {verifyDerivativeRetention,snapshotDerivativeObjects} from '../mcp/fabric-visual-derivative-retention.mjs';
import {derivativeGrantSigningBytes} from '../mcp/fabric-visual-signed-derivative-delivery.mjs';
import {projectDerivativeGallery,derivativeGalleryDigest,derivativeGallerySigningBytes} from '../mcp/fabric-visual-derivative-gallery.mjs';
const origin='https://fixture.invalid/visuals',storeId='fixture-full-organism';
const campaign=JSON.parse(fs.readFileSync(new URL('../graphics-command/campaigns/website-audit-attention.json',import.meta.url),'utf8'));
const interfaces=Object.keys(os.networkInterfaces());
if(process.getuid()===0||interfaces.length!==1||interfaces[0]!=='lo'||!os.networkInterfaces().lo.some(x=>x.address==='127.0.0.1'))throw Error('isolated_loopback_network_required');
const [releaseRef,retainedRoot,archiveDigest,manifestDigest]=process.argv.slice(2);
if(process.argv.length!==6)throw Error('explicit_retained_archive_required');
const retainedBefore=verifyDerivativeRetention(retainedRoot,archiveDigest,manifestDigest);
assert.equal(retainedBefore.logical_derivatives,36);assert.equal(retainedBefore.unique_objects,17);
if(!/^[a-f0-9]{40}$/.test(releaseRef||''))throw Error('exact_release_pin_required');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-full-organism-'));
let organism,reservation;
try{
 const auth=path.join(root,'authority');fs.mkdirSync(auth);fs.chmodSync(auth,0o755);
 const lockPath=path.join(auth,'visual.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
 const lockOptions={lockPath,ownerUid:process.getuid()};
 const stateDir=path.join(root,'visual');fs.mkdirSync(stateDir,{mode:0o700});
 fs.writeFileSync(path.join(stateDir,'index.html'),'historical landing');fs.writeFileSync(path.join(stateDir,'index.json'),'{"count":0}');
 const inventory=()=>inspectVisualCustody({stateDir,origin});
 const seeded=materializeVisualBundle({stateDir,origin,lockOptions,kind:'campaign',input:{...campaign,id:'historical-fixture',slug:'historical-fixture'},expectedFingerprint:visualCustodyFingerprint(inventory(),origin)});
 assert.equal(seeded.status,'materialized');
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2sAAAAASUVORK5CYII=','base64');
 const asset='historical-fixture/approved.png';
 fs.writeFileSync(path.join(stateDir,asset),png);
 const before=inventory();assert.equal(before.ok,true);
 const checkpoint={storeId,origin,sequence:8,fingerprint:visualCustodyFingerprint(before,origin)};
 const recovery=openVisualRecovery({stateDir,origin,expectedFingerprint:checkpoint.fingerprint,lockOptions});
 let projection;try{assert.equal(recovery.canRecover,true);projection=projectVisualCatalog(recovery.readIndex());}finally{recovery.close();}
 const keys=crypto.generateKeyPairSync('ed25519');
 const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
 const assets=[{path:asset,sha256:sha(png)}],pages=projectVisualPresentation(projection,assets);
 const now=Date.now(),common={...checkpoint,notBeforeMs:now-1000,expiresAtMs:now+300000};
 const sign=(body,fn)=>({body,signature:crypto.sign(null,fn(body),keys.privateKey).toString('base64')});
 const trust={storeId,checkpoint,publicKeyPem:keys.publicKey.export({type:'spki',format:'pem'}),
  catalogGrant:sign({schema:'evercraft.visual-catalog-delivery-grant.v1',...common,catalogSha256:sha(projection)},catalogGrantSigningBytes),
  rasterGrant:sign({schema:'evercraft.visual-raster-delivery-grant.v1',...common,assets},rasterGrantSigningBytes),
  presentationGrant:sign({schema:'evercraft.visual-presentation-grant.v1',...common,presentationSha256:visualPresentationDigest(pages)},presentationGrantSigningBytes)};
 const raw=fs.readFileSync(path.join(retainedRoot,'manifest.json'));assert.equal(sha(raw),manifestDigest);
 const hashes=[...new Set(JSON.parse(raw).entries.map(e=>e.derivativeSha256))].sort();
 const expected=snapshotDerivativeObjects({root:retainedRoot,archiveDigest,manifestDigest,hashes});
 const anchor={storeId:'fixture-artwork',origin,sequence:1,archiveDigest,manifestDigest};
 const derivativeBody={schema:'evercraft.visual-derivative-delivery-grant.v1',...anchor,notBeforeMs:now-1000,expiresAtMs:now+300000,hashes};
 const gallery=projectDerivativeGallery({root:retainedRoot,archiveDigest,manifestDigest,hashes});
 const galleryBody={schema:'evercraft.visual-derivative-gallery-grant.v1',derivativeGrantBody:derivativeBody,gallerySha256:derivativeGalleryDigest(gallery.pages)};
 trust.derivativeGalleryTrust={root:retainedRoot,anchor,grant:sign(derivativeBody,derivativeGrantSigningBytes),galleryGrant:sign(galleryBody,derivativeGallerySigningBytes)};
 reservation=net.createServer();
 await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve);});
 const port=reservation.address().port;
 await new Promise((resolve,reject)=>reservation.close(e=>e?reject(e):resolve()));
 organism=await startLocalOrganism({root:path.join(root,'organism'),nodeId:'fixture-visual-organism',releaseRef,
  nativeBrowserBootstrap:false,remoteBrokerUrl:'',remoteOperatorEnabled:false,companyHeartbeatEnabled:false,
  fabricCommercialIntakeMode:'standby',fabricFaieWriterMode:'standby',fabricVisualWriterMode:'signed_presented',
  fabricLoopbackPort:port,fabricVisualStateDir:stateDir,fabricVisualOrigin:origin,fabricVisualPresentedTrust:trust,
  fabricVisualWriterLockOptions:lockOptions});
 assert.equal(organism.receipt.fabric.visual_presentation_startup_admitted,true);
 assert.equal(organism.receipt.fabric.visual_derivative_gallery_startup_admitted,true);
 assert.equal(organism.receipt.public_ingress,false);
 const health=await organism.health();assert.equal(health.ok,true,JSON.stringify(health));
 assert.equal(organism.getVisualWriteCapability(),null);
 const external=()=>spawnSync('/usr/bin/flock',['--exclusive','--nonblock','--conflict-exit-code','75',lockPath,'true']).status;
 assert.equal(external(),75);
 const read=(route,options={})=>fetch('http://127.0.0.1:'+port+route,{signal:AbortSignal.timeout(5000),...options});
 const blocked=await read('/api/visuals/ingest',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
 assert.equal(blocked.status,405);
 const cat=await read('/visuals/index.json');assert.equal(cat.status,200);assert.deepEqual(Buffer.from(await cat.arrayBuffer()),projection);
 for(const [route,bytes] of pages){
  const page=await read(route);assert.equal(page.status,200);assert.deepEqual(Buffer.from(await page.arrayBuffer()),bytes);
  assert.equal(page.headers.get('content-security-policy'),"default-src 'none'; script-src 'none'; img-src 'self'; sandbox allow-same-origin; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
 }
 const image=await read('/visuals/'+asset);assert.equal(image.status,200);assert.deepEqual(Buffer.from(await image.arrayBuffer()),png);
 assert.equal(image.headers.get('cross-origin-resource-policy'),'same-origin');
 assert.equal((await read('/visuals/historical-fixture/poster-feed.svg')).status,404);
 assert.deepEqual(inventory().files,before.files);
 for(const [route,bytes] of gallery.pages){
  const page=await read(route);assert.equal(page.status,200);assert.deepEqual(Buffer.from(await page.arrayBuffer()),bytes);
 }
 for(const hash of hashes){
  const route='/visuals/derivatives/'+hash+'.png',image=await read(route);
  assert.equal(image.status,200);assert.deepEqual(Buffer.from(await image.arrayBuffer()),expected.get(hash).data);
  const head=await read(route,{method:'HEAD'});assert.equal(head.status,200);assert.equal((await head.arrayBuffer()).byteLength,0);
  assert.equal(Number(head.headers.get('content-length')),expected.get(hash).data.length);
 }
 assert.equal((await read('/visuals/derivatives/manifest.json')).status,404);
 const serialized=JSON.stringify({receipt:organism.receipt,health,record:organism.fabric});
 for(const value of [checkpoint.fingerprint,trust.publicKeyPem,trust.catalogGrant.signature,trust.rasterGrant.signature,trust.presentationGrant.signature,retainedRoot,manifestDigest,trust.derivativeGalleryTrust.grant.signature,trust.derivativeGalleryTrust.galleryGrant.signature])assert.ok(!serialized.includes(value));
 await organism.close();organism=null;
 assert.equal(external(),0);
 assert.deepEqual(inventory().files,before.files);
 assert.deepEqual(verifyDerivativeRetention(retainedRoot,archiveDigest,manifestDigest),retainedBefore);
 console.log(JSON.stringify({schema:'evercraft.visual-unified-full-organism-proof.v1',ok:true,release_ref:releaseRef,
  actual_organism_started:true,kaidance_core_fabric_health_passed:true,visual_presentation_startup_admitted:true,
  visual_derivative_gallery_startup_admitted:true,actual_retained_gallery_pages:gallery.pages.size,actual_retained_objects_get_head:hashes.length,retained_archive_readback_verified:true,fixture_signer_only:true,
  exact_catalog_html_raster_verified:true,writer_capability_absent:true,prior_bytes_preserved:true,exclusive_lease_released:true,public_ingress:false,
  production_mutations:0},null,2));
}finally{
 try{if(reservation?.listening)await new Promise(resolve=>reservation.close(()=>resolve()));await organism?.close();}
 finally{fs.rmSync(root,{recursive:true,force:true});}
}
