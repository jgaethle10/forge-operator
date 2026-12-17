// Disposable managed component proof. No real owner keys, routes or production state.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {startNodeSeed} from '../systemia/compute/node-seed.mjs';
import {YardOperator} from '../systemia/yard/operator.mjs';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';
import {openVisualRecovery,visualCustodyFingerprint} from '../systemia/mcp/fabric-visual-recovery.mjs';
import {materializeVisualBundle} from '../systemia/mcp/fabric-visual-materialization.mjs';
import {projectVisualCatalog,catalogGrantSigningBytes} from '../systemia/mcp/fabric-visual-signed-catalog-delivery.mjs';
import {rasterGrantSigningBytes} from '../systemia/mcp/fabric-visual-signed-raster-delivery.mjs';
import {projectVisualPresentation,visualPresentationDigest,presentationGrantSigningBytes} from '../systemia/mcp/fabric-visual-presentation.mjs';
const origin='https://fixture.invalid/visuals',storeId='fixture-managed-visual';
const campaign=JSON.parse(fs.readFileSync(new URL('../systemia/graphics-command/campaigns/website-audit-attention.json',import.meta.url),'utf8'));
test('managed NodeSeed/Yard presentation requires owner-local grants and port; stop releases custody',{timeout:45000},async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-managed-write-'));
 let seed,yard,reservation;
 const ids=[];
 try{
  const auth=path.join(root,'authority');fs.mkdirSync(auth);fs.chmodSync(auth,0o755);
  const lockPath=path.join(auth,'visual.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
  const lockOptions={lockPath,ownerUid:process.getuid()};
  const stateDir=path.join(root,'visual');fs.mkdirSync(stateDir,{mode:0o700});
  fs.writeFileSync(path.join(stateDir,'index.html'),'historical landing');
  fs.writeFileSync(path.join(stateDir,'index.json'),'{"count":0}');
  const inventory=()=>inspectVisualCustody({stateDir,origin});
  const initial=materializeVisualBundle({stateDir,origin,lockOptions,kind:'campaign',input:{...campaign,id:'historical-fixture',slug:'historical-fixture'},expectedFingerprint:visualCustodyFingerprint(inventory(),origin)});
  assert.equal(initial.status,'materialized',JSON.stringify(initial));
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2sAAAAASUVORK5CYII=','base64');
  const asset='historical-fixture/approved.png';
  fs.writeFileSync(path.join(stateDir,asset),png);
  fs.writeFileSync(path.join(stateDir,'historical-fixture/unapproved.png'),png);
  const before=inventory();assert.equal(before.ok,true);
  const checkpoint={storeId,origin,sequence:8,fingerprint:visualCustodyFingerprint(before,origin)};
  const recovery=openVisualRecovery({stateDir,origin,expectedFingerprint:checkpoint.fingerprint,lockOptions});
  let projection;try{assert.equal(recovery.canRecover,true);projection=projectVisualCatalog(recovery.readIndex());}finally{recovery.close();}
  const keys=crypto.generateKeyPairSync('ed25519');
  const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
  const assets=[{path:asset,sha256:sha(png)}],pages=projectVisualPresentation(projection,assets);
  const now=Date.now(),common={...checkpoint,notBeforeMs:now-1000,expiresAtMs:now+120000};
  const sign=(body,fn)=>({body,signature:crypto.sign(null,fn(body),keys.privateKey).toString('base64')});
  const trust={storeId,checkpoint,publicKeyPem:keys.publicKey.export({type:'spki',format:'pem'}),
   catalogGrant:sign({schema:'evercraft.visual-catalog-delivery-grant.v1',...common,catalogSha256:sha(projection)},catalogGrantSigningBytes),
   rasterGrant:sign({schema:'evercraft.visual-raster-delivery-grant.v1',...common,assets},rasterGrantSigningBytes),
   presentationGrant:sign({schema:'evercraft.visual-presentation-grant.v1',...common,presentationSha256:visualPresentationDigest(pages)},presentationGrantSigningBytes)};
  reservation=net.createServer();
  await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve);});
  const port=reservation.address().port,allocatorToken=crypto.randomBytes(32).toString('hex');
  seed=await startNodeSeed({root:path.join(root,'compute'),nodeId:'visual-managed-write-fixture',host:'127.0.0.1',port:0,
   allocatorToken,announce:false,residentSourceReleaseRef:'d'.repeat(40),residentCommercialIntakeMode:'standby',residentFaieWriterMode:'standby',
   residentVisualWriterMode:'signed_presented',residentVisualStateDir:stateDir,residentVisualOrigin:origin,
   residentVisualPresentedTrust:trust,residentVisualPresentedPort:port,residentVisualWriterLockOptions:lockOptions});
  const signatures=[trust.catalogGrant.signature,trust.rasterGrant.signature,trust.presentationGrant.signature],publicKeyPem=trust.publicKeyPem;
  // Caller-side mutations after startup cannot alter the retained owner trust.
  trust.presentationGrant.signature='invalid-after-start';
  yard=new YardOperator({stateDir:path.join(root,'yard')});
  const deploy=async(id,p)=>{ids.push(id);const record=await yard.deployRelease({deploymentId:id,releaseRef:'c'.repeat(40),workloadClass:'systemia.fabric-local-mcp.v1',
   capacityEndpoint:seed.endpoint,allocatorToken,input:{port:p,fabric_catalog:[],visualWriterMode:'legacy',residentVisualWriterMode:'legacy',visualStateDir:path.join(root,'allocator-visual'),
    visualPresentedDeliveryTrust:{storeId:'fake'},residentVisualPresentedTrust:{storeId:'fake'},residentVisualPresentedPort:p,visualWriterLockOptions:{lockPath:path.join(root,'fake.lock')}},
   rollbackTarget:'proof:none',leaseTtlMs:120000});assert.equal(record.state,'ready');return record;};
  const read=(record,route,options={})=>fetch(record.result.local_url+route,{signal:AbortSignal.timeout(5000),...options});
  const health=record=>read(record,'/health').then(r=>r.json());
  const alternate=await deploy('visual-write-alternate',0);
  assert.equal((await health(alternate)).visual_writer_mode,'standby');
  assert.equal(seed.compute.getVisualWriteCapability(alternate.result.service_id),null);
  assert.equal(fs.existsSync(path.join(root,'allocator-visual')),false);
  assert.equal(fs.existsSync(path.join(root,'fake.lock')),false);
  await new Promise((resolve,reject)=>reservation.close(e=>e?reject(e):resolve()));
  const record=await deploy('visual-write-owner',port);
  assert.equal(record.result.local_url,'http://127.0.0.1:'+port);
  const h=await health(record);
  assert.equal(h.visual_writer_mode,'signed_presented');assert.equal(h.visual_signed_presentation_session_admitted,true);
  assert.equal(h.visual_writer_authority,'held');assert.equal(h.visual_desk_ingest_ready,false);
  assert.equal(seed.compute.getVisualWriteCapability(record.result.service_id),null);
  assert.equal((await read(alternate,'/visuals/')).status,503);
  const catalog=await read(record,'/visuals/index.json');assert.equal(catalog.status,200);assert.deepEqual(Buffer.from(await catalog.arrayBuffer()),projection);
  for(const [route,bytes] of pages){
   const page=await read(record,route);assert.equal(page.status,200);assert.deepEqual(Buffer.from(await page.arrayBuffer()),bytes);
  }
  const image=await read(record,'/visuals/'+asset);assert.equal(image.status,200);assert.deepEqual(Buffer.from(await image.arrayBuffer()),png);
  assert.equal(image.headers.get('cross-origin-resource-policy'),'same-origin');
  assert.equal((await read(record,'/visuals/historical-fixture/unapproved.png')).status,404);
  assert.equal((await read(record,'/api/visuals/ingest',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,405);
  const external=()=>spawnSync('/usr/bin/flock',['--exclusive','--nonblock','--conflict-exit-code','75',lockPath,'true']).status;
  assert.equal(external(),75);
  const disk=fs.readFileSync(path.join(root,'yard','visual-write-owner.json'),'utf8');
  for(const data of [disk,JSON.stringify(record),JSON.stringify(await health(record))]){
   for(const secret of [checkpoint.fingerprint,publicKeyPem,...signatures])assert.ok(!data.includes(secret),'trust value exposed');
  }
  await yard.stopDeployment('visual-write-owner',{reason:'fixture_complete'});
  assert.equal(external(),0);
  assert.equal((await read(alternate,'/visuals/')).status,503);
  const successor=await deploy('visual-presented-successor',port);
  assert.equal((await health(successor)).visual_signed_presentation_session_admitted,true);
  assert.equal((await read(successor,'/visuals/')).status,200);
  await yard.stopDeployment('visual-presented-successor',{reason:'fixture_complete'});
  assert.equal(external(),0);
  assert.deepEqual(inventory().files,before.files);
  await yard.stopDeployment('visual-write-alternate',{reason:'fixture_complete'});
 }finally{
  if(reservation?.listening)await new Promise(resolve=>reservation.close(()=>resolve()));
  try{for(const id of ids){try{await yard?.stopDeployment(id,{reason:'fixture_cleanup'});}catch{}}}
  finally{try{await seed?.close();}finally{fs.rmSync(root,{recursive:true,force:true});}}
 }
});
