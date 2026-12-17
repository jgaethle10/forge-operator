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
import {visualCustodyFingerprint} from '../systemia/mcp/fabric-visual-recovery.mjs';
import {materializeVisualBundle} from '../systemia/mcp/fabric-visual-materialization.mjs';
import {visualWitnessSigningBytes} from '../systemia/mcp/fabric-visual-witness-transition.mjs';
const origin='https://fixture.invalid/visuals',storeId='fixture-managed-visual';
const campaign=JSON.parse(fs.readFileSync(new URL('../systemia/graphics-command/campaigns/website-audit-attention.json',import.meta.url),'utf8'));
test('managed NodeSeed/Yard writes require owner-local trust and port; capability is revoked on stop',{timeout:45000},async()=>{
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
  const before=inventory();
  const prior={storeId,origin,sequence:8,fingerprint:initial.candidateFingerprint};
  const trustDir=path.join(root,'trusted');fs.mkdirSync(trustDir,{mode:0o700});
  const checkpointPath=path.join(trustDir,'checkpoint.json');fs.writeFileSync(checkpointPath,JSON.stringify(prior),{mode:0o600});
  const keys=crypto.generateKeyPairSync('ed25519');
  const trust={storeId,prior,checkpointPath,publicKeyPem:keys.publicKey.export({type:'spki',format:'pem'})};
  reservation=net.createServer();
  await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve);});
  const port=reservation.address().port,allocatorToken=crypto.randomBytes(32).toString('hex');
  seed=await startNodeSeed({root:path.join(root,'compute'),nodeId:'visual-managed-write-fixture',host:'127.0.0.1',port:0,
   allocatorToken,announce:false,residentSourceReleaseRef:'d'.repeat(40),residentCommercialIntakeMode:'standby',residentFaieWriterMode:'standby',
   residentVisualWriterMode:'trusted_write',residentVisualStateDir:stateDir,residentVisualOrigin:origin,
   residentVisualWriteTrust:trust,residentVisualWritePort:port,residentVisualWriterLockOptions:lockOptions});
  yard=new YardOperator({stateDir:path.join(root,'yard')});
  const deploy=async(id,p)=>{ids.push(id);const record=await yard.deployRelease({deploymentId:id,releaseRef:'c'.repeat(40),workloadClass:'systemia.fabric-local-mcp.v1',
   capacityEndpoint:seed.endpoint,allocatorToken,input:{port:p,fabric_catalog:[],visualWriterMode:'legacy',residentVisualWriterMode:'legacy',visualStateDir:path.join(root,'allocator-visual'),
    visualWriteTrust:{storeId:'fake'},residentVisualWriteTrust:{storeId:'fake'},visualWriterLockOptions:{lockPath:path.join(root,'fake.lock')}},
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
  assert.equal(h.visual_writer_mode,'trusted_write');assert.equal(h.visual_write_phase,'ready');
  assert.equal(h.visual_desk_ingest_ready,false);
  for(const route of ['/api/visuals/ingest','/api/visuals/commit']){
   assert.equal((await read(record,route,{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,503);
  }
  assert.equal((await read(record,'/visuals/index.json')).status,503);
  const external=()=>spawnSync('/usr/bin/flock',['--exclusive','--nonblock','--conflict-exit-code','75',lockPath,'true']).status;
  assert.equal(external(),75);
  const capability=seed.compute.getVisualWriteCapability(record.result.service_id);assert.ok(capability);
  assert.equal(seed.compute.getVisualWriteCapability('missing-service'),null);
  const m=capability.materialize({kind:'campaign',input:campaign});assert.equal(m.status,'awaiting_signed_approval',JSON.stringify(m));
  assert.equal(external(),75);
  const body={schema:'evercraft.visual-witness-transition.v1',storeId,origin,sequence:9,previousFingerprint:prior.fingerprint,nextFingerprint:m.materialization.candidateFingerprint};
  const approval={body,signature:crypto.sign(null,visualWitnessSigningBytes(body),keys.privateKey).toString('base64')};
  const committed=capability.commit(approval);assert.equal(committed.status,'committed');
  assert.equal((await health(record)).visual_write_phase,'committed');
  assert.deepEqual(JSON.parse(fs.readFileSync(checkpointPath,'utf8')),committed.checkpoint.nextCheckpoint);
  assert.deepEqual(inventory().files.filter(x=>!x.path.startsWith(campaign.slug+'/')),before.files);
  const disk=fs.readFileSync(path.join(root,'yard','visual-write-owner.json'),'utf8');
  for(const data of [disk,JSON.stringify(record),JSON.stringify(await health(record))]){
   for(const secret of [prior.fingerprint,body.nextFingerprint,checkpointPath,trust.publicKeyPem,approval.signature])assert.ok(!data.includes(secret),'trust value exposed');
  }
  await yard.stopDeployment('visual-write-owner',{reason:'fixture_complete'});
  assert.equal(seed.compute.getVisualWriteCapability(record.result.service_id),null);
  assert.equal(capability.materialize({kind:'campaign',input:campaign}).status,'managed_write_not_admitted');
  assert.equal(capability.commit(approval).status,'managed_write_not_admitted');
  assert.equal(external(),0);
  await yard.stopDeployment('visual-write-alternate',{reason:'fixture_complete'});
 }finally{
  if(reservation?.listening)await new Promise(resolve=>reservation.close(()=>resolve()));
  try{for(const id of ids){try{await yard?.stopDeployment(id,{reason:'fixture_cleanup'});}catch{}}}
  finally{try{await seed?.close();}finally{fs.rmSync(root,{recursive:true,force:true});}}
 }
});
