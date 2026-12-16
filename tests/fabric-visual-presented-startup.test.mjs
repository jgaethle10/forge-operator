// In-process trusted Fabric startup only. No public proxy or production credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import {startFabricLocalRuntime} from '../systemia/mcp/fabric-local-runtime.mjs';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';
import {openVisualRecovery,visualCustodyFingerprint} from '../systemia/mcp/fabric-visual-recovery.mjs';
import {materializeVisualBundle} from '../systemia/mcp/fabric-visual-materialization.mjs';
import {rasterGrantSigningBytes} from '../systemia/mcp/fabric-visual-signed-raster-delivery.mjs';
import {projectVisualCatalog,catalogGrantSigningBytes} from '../systemia/mcp/fabric-visual-signed-catalog-delivery.mjs';
import {projectVisualPresentation,visualPresentationDigest,presentationGrantSigningBytes} from '../systemia/mcp/fabric-visual-presentation.mjs';
const origin='https://fixture.invalid/visuals';
const campaign=JSON.parse(fs.readFileSync(new URL('../systemia/graphics-command/campaigns/website-audit-attention.json',import.meta.url),'utf8'));
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2sAAAAASUVORK5CYII=','base64');

async function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-signed-fabric-')),sessions=[];
 try{
  const authority=path.join(root,'authority');fs.mkdirSync(authority);fs.chmodSync(authority,0o755);
  const lockPath=path.join(authority,'visual.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
  const stateDir=path.join(root,'state');fs.mkdirSync(stateDir,{mode:0o700});
  fs.writeFileSync(path.join(stateDir,'index.html'),'fixture landing');
  fs.writeFileSync(path.join(stateDir,'index.json'),'{"count":0}');
  const lockOptions={lockPath,ownerUid:process.getuid()};
  const inventory=()=>inspectVisualCustody({stateDir,origin});
  const seed=materializeVisualBundle({stateDir,origin,lockOptions,kind:'campaign',input:campaign,expectedFingerprint:visualCustodyFingerprint(inventory(),origin)});
  assert.equal(seed.status,'materialized',JSON.stringify(seed));
  const asset=campaign.slug+'/approved.png',file=path.join(stateDir,asset),url='/visuals/'+asset;
  fs.writeFileSync(file,png);fs.writeFileSync(path.join(stateDir,campaign.slug,'unapproved.png'),png);
  const before=inventory();assert.equal(before.ok,true);
  const storeId='fixture-store';
  const checkpoint={storeId,origin,sequence:9,fingerprint:visualCustodyFingerprint(before,origin)};
  const keys=crypto.generateKeyPairSync('ed25519');
  const now=Date.now();
  const body={schema:'evercraft.visual-raster-delivery-grant.v1',storeId,origin,sequence:9,fingerprint:checkpoint.fingerprint,
   notBeforeMs:now-1000,expiresAtMs:now+60000,assets:[{path:asset,sha256:before.files.find(f=>f.path===asset).sha256}]};
  const grant={body,signature:crypto.sign(null,rasterGrantSigningBytes(body),keys.privateKey).toString('base64')};
  const recovery=openVisualRecovery({stateDir,origin,lockOptions,expectedFingerprint:checkpoint.fingerprint});
  let projection;try{assert.equal(recovery.canRecover,true);projection=projectVisualCatalog(recovery.readIndex());}finally{recovery.close();}
  const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
  const pages=projectVisualPresentation(projection,body.assets);
  const common={storeId,origin,sequence:9,fingerprint:checkpoint.fingerprint,notBeforeMs:body.notBeforeMs,expiresAtMs:body.expiresAtMs};
  const sign=(b,fn)=>({body:b,signature:crypto.sign(null,fn(b),keys.privateKey).toString('base64')});
  const catalogGrant=sign({schema:'evercraft.visual-catalog-delivery-grant.v1',...common,catalogSha256:sha(projection)},catalogGrantSigningBytes);
  const presentationGrant=sign({schema:'evercraft.visual-presentation-grant.v1',...common,presentationSha256:visualPresentationDigest(pages)},presentationGrantSigningBytes);
  const trust={storeId,checkpoint,publicKeyPem:keys.publicKey.export({type:'spki',format:'pem'}),catalogGrant,rasterGrant:grant,presentationGrant};
  const options={host:'127.0.0.1',port:0,catalog:[],commercialIntakeMode:'standby',faieSurfaceEnabled:false,
   visualWriterMode:'signed_presented',visualStateDir:stateDir,visualOrigin:origin,visualWriterLockOptions:lockOptions,
   visualPresentedDeliveryTrust:trust,visualIngestToken:'x'.repeat(40)};
  const start=async overrides=>{const s=await startFabricLocalRuntime({...options,...overrides});sessions.push(s);return s;};
  return await fn({root,stateDir,inventory,before,file,url,trust,options,start,projection,pages});
 }finally{try{await Promise.all(sessions.map(s=>s.close()));}finally{fs.rmSync(root,{recursive:true,force:true});}}
}
const health=async s=>(await fetch(s.url+'/health')).json();
const request=(s,url,options)=>fetch(s.url+url,{signal:AbortSignal.timeout(5000),...options});
test('trusted presented Fabric startup delivers exact generated pages, catalog and raster, not archived SVG or ingest',{timeout:20000},()=>fixture(async f=>{
 const a=await f.start();
 const h=await health(a);assert.equal(h.visual_writer_mode,'signed_presented');assert.equal(h.visual_signed_presentation_session_admitted,true);
 assert.equal(h.visual_writer_authority,'held');assert.equal(h.visual_signed_delivery_session_admitted,true);
 assert.equal(h.visual_desk_ingest_ready,false);assert.equal(h.visual_desk_ready,false);
 const serialized=JSON.stringify(h);
 for(const secret of [f.trust.checkpoint.fingerprint,f.trust.rasterGrant.signature,f.trust.publicKeyPem])assert.ok(!serialized.includes(secret));
 const r=await request(a,f.url);assert.equal(r.status,200);assert.deepEqual(Buffer.from(await r.arrayBuffer()),png);
 assert.equal(r.headers.get('cache-control'),'no-store');
 const head=await request(a,f.url,{method:'HEAD'});assert.equal(head.status,200);assert.equal((await head.arrayBuffer()).byteLength,0);
 const catalog=await request(a,'/visuals/index.json');assert.equal(catalog.status,200);assert.deepEqual(Buffer.from(await catalog.arrayBuffer()),f.projection);
 for(const [route,bytes] of f.pages){
  const page=await request(a,route);assert.equal(page.status,200);assert.deepEqual(Buffer.from(await page.arrayBuffer()),bytes);
  assert.equal(page.headers.get('content-security-policy'),"default-src 'none'; script-src 'none'; img-src 'self'; sandbox allow-same-origin; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  assert.equal(page.headers.get('cross-origin-resource-policy'),'same-origin');
 }
 assert.equal(r.headers.get('cross-origin-resource-policy'),'same-origin');
 for(const route of ['/visuals/'+campaign.slug+'/poster-feed.svg','/visuals/'+campaign.slug+'/unapproved.png']){
  assert.equal((await request(a,route)).status,404,route);
 }
 assert.equal((await request(a,'/api/visuals/ingest',{method:'POST',headers:{authorization:'Bearer '+'x'.repeat(40),'content-type':'application/json'},body:'{}'})).status,405);
 assert.deepEqual(f.inventory().files,f.before.files);
}));
test('missing signed trust and competing resident fail closed; explicit successor inherits no legacy write path',{timeout:20000},()=>fixture(async f=>{
 const absent=path.join(f.root,'absent');
 const missing=await f.start({visualPresentedDeliveryTrust:undefined,visualStateDir:absent});
 const h=await health(missing);assert.equal(h.visual_writer_mode,'standby');assert.equal(h.visual_signed_delivery_admission,'trusted_checkpoint_required');
 assert.equal((await request(missing,f.url)).status,503);assert.equal(fs.existsSync(absent),false);
 const incomplete=await f.start({visualPresentedDeliveryTrust:{...f.trust,presentationGrant:undefined}});assert.equal((await health(incomplete)).visual_writer_mode,'standby');assert.equal((await request(incomplete,'/visuals/')).status,503);
 const a=await f.start(),b=await f.start();assert.equal((await health(a)).visual_signed_delivery_session_admitted,true);
 assert.equal((await health(b)).visual_signed_delivery_admission,'standby');
 assert.equal((await request(b,f.url)).status,503);
 await a.close();assert.equal((await request(b,f.url)).status,503);
 const c=await f.start();assert.equal((await request(c,f.url)).status,200);
 assert.deepEqual(f.inventory().files,f.before.files);
}));
test('presented Fabric pins immutable snapshot and disallows nonloopback binding',{timeout:20000},()=>fixture(async f=>{
 await assert.rejects(startFabricLocalRuntime({...f.options,host:'0.0.0.0'}),/visual_signed_delivery_loopback_required/);
 const a=await f.start();const changed=Buffer.from(png);changed[0]^=1;fs.writeFileSync(f.file,changed);
 const snap=await request(a,f.url);assert.equal(snap.status,200);assert.deepEqual(Buffer.from(await snap.arrayBuffer()),png);
 await a.close();const refused=await f.start();assert.equal((await health(refused)).visual_writer_mode,'standby');assert.equal((await request(refused,f.url)).status,503);
 fs.writeFileSync(f.file,png);const successor=await f.start();assert.equal((await request(successor,f.url)).status,200);
 assert.deepEqual(f.inventory().files,f.before.files);
}));
test('failed signed Fabric HTTP bind releases custody for an explicit successor',{timeout:20000},()=>fixture(async f=>{
 const server=net.createServer();
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  await assert.rejects(startFabricLocalRuntime({...f.options,port:server.address().port}),{code:'EADDRINUSE'});
  const a=await f.start();assert.equal((await request(a,f.url)).status,200);
  assert.deepEqual(f.inventory().files,f.before.files);
 }finally{if(server.listening)await new Promise(resolve=>server.close(resolve));}
}));
