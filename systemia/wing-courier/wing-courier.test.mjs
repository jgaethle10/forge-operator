import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {generateWingKeys,createWingBundle,openWingBundle} from './envelope.mjs';
import {startWingCourierBroker} from './broker.mjs';
import {pushEncryptedWingBundle,pollWingInbox,readWingDeliveryStatus} from './client.mjs';

function temp(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'wing-courier-'));fs.chmodSync(root,0o700);
 const make=n=>{const dir=path.join(root,n);fs.mkdirSync(dir,{mode:0o700});return dir};
 const harbor=make('harbor'),fallen=make('fallen'),media=make('media'),outbox=make('outbox'),inbox=make('inbox'),broker=make('broker');
 generateWingKeys({dir:harbor,wing:'harbor'});generateWingKeys({dir:fallen,wing:'fallen'});
 const names=Array.from({length:12},(_,i)=>'asset-'+String(i+1).padStart(2,'0')+'.bin');
 for(const n of names)fs.writeFileSync(path.join(media,n),Buffer.from(('confidential-source-'+n+'\n').repeat(10)),{mode:0o600});
 const tokenFile=(dir,name,value)=>{const p=path.join(dir,name+'.token');fs.writeFileSync(p,value,{mode:0o600});return p};
 const hs=crypto.randomBytes(32).toString('hex'),hr=crypto.randomBytes(32).toString('hex'),
 fsToken=crypto.randomBytes(32).toString('hex'),fr=crypto.randomBytes(32).toString('hex');
 const sendToken=tokenFile(harbor,'send',hs),recvToken=tokenFile(fallen,'recv',fr);
 const bundle=path.join(outbox,'envelope.wing');
 const info=createWingBundle({sourceDir:media,output:bundle,recipientPublicKeyFile:path.join(fallen,'decrypt.pub'),
  senderSigningKeyFile:path.join(harbor,'sign.key'),fromWing:'harbor',toWing:'fallen',kind:'media',filenames:names});
 fs.writeFileSync(bundle+'.json',JSON.stringify(info),{mode:0o600});
 const auth=[
  {wing:'harbor',sendToken:hs,receiveToken:hr,allowedDestinations:['fallen'],ackVerifyPublicKeyFile:path.join(harbor,'sign.pub')},
  {wing:'fallen',sendToken:fsToken,receiveToken:fr,allowedDestinations:['harbor'],ackVerifyPublicKeyFile:path.join(fallen,'sign.pub')}];
 return {root,harbor,fallen,media,outbox,inbox,broker,names,bundle,info,auth,sendToken,recvToken};
}
const remove=x=>fs.rmSync(x.root,{recursive:true,force:true});
const base=fx=>({baseUrl:fx.url,tokenFile:fx.sendToken,metaFile:fx.bundle+'.json',bundleFile:fx.bundle});
const pollArgs=fx=>({baseUrl:fx.url,tokenFile:fx.recvToken,wing:'fallen',destinationDir:fx.inbox,
 receiverPrivateKeyFile:path.join(fx.fallen,'decrypt.key'),receiverSigningKeyFile:path.join(fx.fallen,'sign.key'),senderVerifyPublicKeys:{harbor:path.join(fx.harbor,'sign.pub')}});
test('12-source end-to-end encrypted push, outbound pull, receiver verification and idempotent broker',async()=>{
 const fx=temp();
 try{
  const broker=await startWingCourierBroker({stateDir:fx.broker,wingCredentials:fx.auth});
  fx.url=broker.url;
  try{
   const blob=fs.readFileSync(fx.bundle);
   assert.equal(blob.includes(Buffer.from('confidential-source-')),false,'broker payload must not expose source bytes');
   const pushed=await pushEncryptedWingBundle(base(fx));
   assert.equal(pushed.state,'BROKER_CIPHERTEXT_STORED');
   const body=JSON.parse(fs.readFileSync(path.join(fx.broker,'packages',fx.info.id,'state.json')));
   assert.equal(body.state,'READY');
   assert.equal(fs.readFileSync(path.join(fx.broker,'packages',fx.info.id,'encrypted.blob')).equals(blob),true);
   const received=await pollWingInbox(pollArgs(fx));
   assert.equal(received.received,1,JSON.stringify(received));
   assert.equal(received.results[0].assets,12);
   for(const n of fx.names)assert.deepEqual(fs.readFileSync(path.join(fx.inbox,fx.info.id,n)),fs.readFileSync(path.join(fx.media,n)));
   const receipt=JSON.parse(fs.readFileSync(path.join(fx.inbox,fx.info.id,'receipt.json')));
   assert.equal(receipt.authority.production,false);
   assert.equal(receipt.authority.customerDelivery,false);
   assert.equal(receipt.state,'AUTHENTICATED_BYTES_RECEIVED');
   assert.equal(JSON.parse(fs.readFileSync(path.join(fx.broker,'packages',fx.info.id,'state.json'))).state,'ACK_REPORTED_BY_RECEIVER');
   const again=await pollWingInbox(pollArgs(fx));assert.equal(again.received,0);
   const replay=await pushEncryptedWingBundle(base(fx));assert.equal(replay.receiverAcknowledged,true);
  }finally{await broker.close()}
 }finally{remove(fx)}
});
test('broker rejects unauthenticated sender and forbidden cross-wing spoofing',async()=>{
 const fx=temp();const broker=await startWingCourierBroker({stateDir:fx.broker,wingCredentials:fx.auth});fx.url=broker.url;
 try{
  const payload={id:fx.info.id,fromWing:'harbor',toWing:'fallen',
   ciphertextSha256:fx.info.ciphertextSha256,bytes:fx.info.bytes};
  const missing=await fetch(fx.url+'/v1/envelopes',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
  assert.equal(missing.status,403);
  const spoof=await fetch(fx.url+'/v1/envelopes',{method:'POST',headers:{authorization:'Bearer '+fx.auth[0].sendToken,'content-type':'application/json'},
   body:JSON.stringify({...payload,fromWing:'fallen'})});
  assert.equal(spoof.status,403);
  const inbox=await fetch(fx.url+'/v1/inbox?wing=fallen');assert.equal(inbox.status,403);
 }finally{await broker.close();remove(fx)}
});
test('wrong recipient private key or spoofed sender signature never releases plaintext',()=>{
 const fx=temp();const wrong=path.join(fx.root,'wrong'),different=path.join(fx.root,'different');
 fs.mkdirSync(wrong,{mode:0o700});fs.mkdirSync(different,{mode:0o700});
 generateWingKeys({dir:wrong,wing:'other'});generateWingKeys({dir:different,wing:'other'});
 try{
  assert.throws(()=>openWingBundle({encryptedFile:fx.bundle,destinationDir:fx.inbox,
   receiverPrivateKeyFile:path.join(wrong,'decrypt.key'),
   trustedSenderPublicKeyFile:path.join(fx.harbor,'sign.pub'),expectedFromWing:'harbor',expectedToWing:'fallen'}));
  assert.throws(()=>openWingBundle({encryptedFile:fx.bundle,destinationDir:fx.inbox,
   receiverPrivateKeyFile:path.join(fx.fallen,'decrypt.key'),
   trustedSenderPublicKeyFile:path.join(different,'sign.pub'),expectedFromWing:'harbor',expectedToWing:'fallen'}),/sender_signature_invalid/);
  assert.deepEqual(fs.readdirSync(fx.inbox),[]);
 }finally{remove(fx)}
});
test('wrong target wing, changed encrypted bytes and duplicate import are denied',()=>{
 const fx=temp();
 try{
  assert.throws(()=>openWingBundle({encryptedFile:fx.bundle,destinationDir:fx.inbox,
   receiverPrivateKeyFile:path.join(fx.fallen,'decrypt.key'),
   trustedSenderPublicKeyFile:path.join(fx.harbor,'sign.pub'),expectedFromWing:'harbor',expectedToWing:'unrelated'}),/wrong_sender_or_receiver/);
  const tampered=path.join(fx.outbox,'mutated.wing'),b=fs.readFileSync(fx.bundle);
  b[b.length-100]^=1;fs.writeFileSync(tampered,b,{mode:0o600});
  assert.throws(()=>openWingBundle({encryptedFile:tampered,destinationDir:fx.inbox,
   receiverPrivateKeyFile:path.join(fx.fallen,'decrypt.key'),
   trustedSenderPublicKeyFile:path.join(fx.harbor,'sign.pub'),expectedFromWing:'harbor',expectedToWing:'fallen'}),/sender_signature_invalid/);
  const params={encryptedFile:fx.bundle,destinationDir:fx.inbox,
   receiverPrivateKeyFile:path.join(fx.fallen,'decrypt.key'),
   trustedSenderPublicKeyFile:path.join(fx.harbor,'sign.pub'),expectedFromWing:'harbor',expectedToWing:'fallen'};
  const first=openWingBundle(params);assert.equal(first.receipt.assets.length,12);
  assert.throws(()=>openWingBundle(params),/duplicate_import/);
 }finally{remove(fx)}
});
test('broker refuses nonloopback listener',async()=>{
 const fx=temp();try{await assert.rejects(startWingCourierBroker({stateDir:fx.broker,
  wingCredentials:fx.auth,host:'0.0.0.0'}),/must_bind_loopback/)}finally{remove(fx)}
});

test('verified local custody is rehashed and ACK recovered after interrupted send acknowledgment',async()=>{
 const fx=temp();const broker=await startWingCourierBroker({stateDir:fx.broker,wingCredentials:fx.auth});fx.url=broker.url;
 try{
  await pushEncryptedWingBundle(base(fx));
  // Simulate crash after decrypt+rename but before the ack reaches the broker.
  const local=openWingBundle({encryptedFile:fx.bundle,destinationDir:fx.inbox,
   receiverPrivateKeyFile:path.join(fx.fallen,'decrypt.key'),
   trustedSenderPublicKeyFile:path.join(fx.harbor,'sign.pub'),expectedFromWing:'harbor',expectedToWing:'fallen'});
  assert.equal(local.receipt.assets.length,12);
  assert.equal(JSON.parse(fs.readFileSync(path.join(fx.broker,'packages',fx.info.id,'state.json'))).state,'READY');
  const outcome=await pollWingInbox(pollArgs(fx));
  assert.equal(outcome.received,1,JSON.stringify(outcome));
  assert.equal(JSON.parse(fs.readFileSync(path.join(fx.broker,'packages',fx.info.id,'state.json'))).state,'ACK_REPORTED_BY_RECEIVER');
 }finally{await broker.close();remove(fx)}
});
test('tampered local custody cannot become acknowledged on retry',async()=>{
 const fx=temp();const broker=await startWingCourierBroker({stateDir:fx.broker,wingCredentials:fx.auth});fx.url=broker.url;
 try{
  await pushEncryptedWingBundle(base(fx));
  openWingBundle({encryptedFile:fx.bundle,destinationDir:fx.inbox,
   receiverPrivateKeyFile:path.join(fx.fallen,'decrypt.key'),
   trustedSenderPublicKeyFile:path.join(fx.harbor,'sign.pub'),expectedFromWing:'harbor',expectedToWing:'fallen'});
  fs.appendFileSync(path.join(fx.inbox,fx.info.id,fx.names[0]),'changed bytes');
  const outcome=await pollWingInbox(pollArgs(fx));
  assert.equal(outcome.received,0);
  assert.equal(outcome.results[0].state,'HELD');
  assert.equal(JSON.parse(fs.readFileSync(path.join(fx.broker,'packages',fx.info.id,'state.json'))).state,'READY');
 }finally{await broker.close();remove(fx)}
});

test('queue capacity binds reserved bytes and package count before ciphertext uploads',async()=>{
 const fx=temp();
 const server=await startWingCourierBroker({stateDir:fx.broker,wingCredentials:fx.auth,
  maxBlobBytes:fx.info.bytes+1,maxStoredBytes:fx.info.bytes+1,maxPackages:1});
 fx.url=server.url;
 try{
  await pushEncryptedWingBundle(base(fx));
  const res=await fetch(fx.url+'/v1/envelopes',{
   method:'POST',
   headers:{authorization:'Bearer '+fx.auth[0].sendToken,'content-type':'application/json'},
   body:JSON.stringify({id:crypto.randomBytes(16).toString('hex'),
    fromWing:'harbor',toWing:'fallen',
    ciphertextSha256:fx.info.ciphertextSha256,bytes:fx.info.bytes})
  });
  assert.equal(res.status,507);
  const body=await res.json();assert.match(body.error,/private_queue_quota_exhausted/);
  const existing=await pushEncryptedWingBundle(base(fx));
  assert.equal(existing.state,'BROKER_CIPHERTEXT_STORED','identical retry should not use new quota');
 }finally{await server.close();remove(fx)}
});

test('receiver bearer token alone cannot forge authenticated custody acknowledgement',async()=>{
 const fx=temp();const broker=await startWingCourierBroker({stateDir:fx.broker,wingCredentials:fx.auth});fx.url=broker.url;
 try{
  await pushEncryptedWingBundle(base(fx));
  const fake={schema:'evercraft.wing-courier.receiver-ack.v1',id:fx.info.id,
   fromWing:'harbor',toWing:'fallen',ciphertextSha256:fx.info.ciphertextSha256,
   receiptSha256:'b'.repeat(64),signature:Buffer.alloc(64).toString('base64')};
  const res=await fetch(fx.url+'/v1/envelopes/'+fx.info.id+'/ack',{
   method:'POST',headers:{authorization:'Bearer '+fx.auth[1].receiveToken,'content-type':'application/json'},
   body:JSON.stringify(fake)});
  assert.equal(res.status,403);
  const state=JSON.parse(fs.readFileSync(path.join(fx.broker,'packages',fx.info.id,'state.json')));
  assert.equal(state.state,'READY','unauthenticated receiver ACK must not change delivery state');
  const done=await pollWingInbox(pollArgs(fx));
  assert.equal(done.received,1);
  const final=JSON.parse(fs.readFileSync(path.join(fx.broker,'packages',fx.info.id,'state.json')));
  assert.equal(final.ack.receiverKeyVerified,true);
 }finally{await broker.close();remove(fx)}
});

test('sender sees reliable signed receipt progression without retrying media or accessing destination',async()=>{
 const fx=temp();const broker=await startWingCourierBroker({stateDir:fx.broker,wingCredentials:fx.auth});fx.url=broker.url;
 try{
  await pushEncryptedWingBundle(base(fx));
  const waiting=await readWingDeliveryStatus({baseUrl:fx.url,tokenFile:fx.sendToken,
   metaFile:fx.bundle+'.json'});
  assert.equal(waiting.stage,'BROKER_STORED_AWAITING_RECEIVER');
  assert.equal(waiting.studioProduced,false);
  const forbidden=await fetch(fx.url+'/v1/envelopes/'+fx.info.id+'/status',
   {headers:{authorization:'Bearer '+fx.auth[1].receiveToken}});
  assert.equal(forbidden.status,403,'receiver role token cannot inspect sender-only status');
  const received=await pollWingInbox(pollArgs(fx));assert.equal(received.received,1);
  const acknowledged=await readWingDeliveryStatus({baseUrl:fx.url,tokenFile:fx.sendToken,
   metaFile:fx.bundle+'.json'});
  assert.equal(acknowledged.stage,'VERIFIED_RECEIVER_ACK_RECORDED');
  assert.match(acknowledged.receiptSha256,/^[a-f0-9]{64}$/);
  assert.equal(acknowledged.customerDeliveryAuthorized,false);
  assert.equal(acknowledged.systemiaAdmitted,false);
  // forged local metadata cannot make the result claim a different package
  const fake=path.join(fx.outbox,'forged.json');
  fs.writeFileSync(fake,JSON.stringify({...fx.info,ciphertextSha256:'0'.repeat(64)}),{mode:0o600});
  await assert.rejects(readWingDeliveryStatus({baseUrl:fx.url,tokenFile:fx.sendToken,metaFile:fake}),
   /status_identity_or_state_mismatch/);
 }finally{await broker.close();remove(fx)}
});

// Exercise the existing Wing Courier reservation boundary, not a second broker.
// Disposable loopback service, synthetic opaque bytes, ephemeral signing key.
// This proves broker-managed payload accounting only, not a host disk quota.
test("queue reservation survives restart and exclusive writer recovery",async()=>{
  const {publicKey}=crypto.generateKeyPairSync("ed25519");
  const fs=await import('node:fs/promises');
  const os=await import('node:os');
  const path=await import('node:path');
  const {startWingCourierBroker}=await import('./broker.mjs');
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'saban-reservation-proof-'));
  let server;
  try{
    const pub=path.join(root,'fixture.pub');
    await fs.writeFile(pub,publicKey.export({type:'spki',format:'pem'}),{mode:0o600,flag:'wx'});
    const credentials=[
      {wing:'fixture-a',sendToken:'a'.repeat(32),receiveToken:'b'.repeat(32),allowedDestinations:['fixture-b'],ackVerifyPublicKeyFile:pub},
      {wing:'fixture-b',sendToken:'c'.repeat(32),receiveToken:'d'.repeat(32),allowedDestinations:[],ackVerifyPublicKeyFile:pub},
    ];
    const stateDir=path.join(root,'queue');
    const options={stateDir,wingCredentials:credentials,maxBlobBytes:128,maxStoredBytes:128,maxPackages:4};
    const payload=Buffer.alloc(128,0x5a);
    const hash=crypto.createHash('sha256').update(payload).digest('hex');
    const envelope=id=>({id,fromWing:'fixture-a',toWing:'fixture-b',ciphertextSha256:hash,bytes:payload.length});
    const ids=['1'.repeat(32),'2'.repeat(32),'3'.repeat(32)];
    const auth={authorization:'Bearer '+credentials[0].sendToken};
    const reserve=async id=>{
      const response=await fetch(server.url+'/v1/envelopes',{method:'POST',headers:{...auth,'content-type':'application/json'},body:JSON.stringify(envelope(id)),signal:AbortSignal.timeout(5000)});
      return {id,status:response.status,body:await response.json()};
    };
    const upload=async(id,body)=>{
      const response=await fetch(server.url+'/v1/envelopes/'+id+'/blob',{method:'PUT',headers:{...auth,'content-type':'application/octet-stream'},body,signal:AbortSignal.timeout(5000)});
      return {status:response.status,body:await response.json()};
    };
    server=await startWingCourierBroker(options);
    const writerPath=path.join(stateDir,'.wing-courier-writer-active');
    const writerIdentity=await fs.lstat(writerPath);
    assert.equal(writerIdentity.isDirectory(),true);
    await assert.rejects(startWingCourierBroker(options),/queue_writer_active_or_recovery_required/);
    assert.equal((await fs.lstat(writerPath)).ino,writerIdentity.ino);
    const simultaneous=await Promise.all(ids.slice(0,2).map(reserve));
    assert.deepEqual(simultaneous.map(x=>x.status).sort((a,b)=>a-b),[201,507]);
    const winner=simultaneous.find(x=>x.status===201).id;
    const loser=simultaneous.find(x=>x.status===507);
    assert.match(loser.body.error,/private_queue_quota_exhausted/);
    const packages=path.join(stateDir,'packages');
    const dir=path.join(packages,winner);
    assert.deepEqual(await fs.readdir(packages),[winner]);
    assert.deepEqual(await fs.readdir(dir),['state.json']);
    const retry=await reserve(winner);assert.equal(retry.status,200);assert.equal(retry.body.idempotent,true);
    const oversized=await upload(winner,Buffer.alloc(129,0x5a));
    assert.equal(oversized.status,413);assert.match(oversized.body.error,/upload_exceeds_declaration/);
    assert.deepEqual(await fs.readdir(dir),['state.json']);
    assert.equal(JSON.parse(await fs.readFile(path.join(dir,'state.json'),'utf8')).state,'STAGED');
    await server.close();server=null;
    server=await startWingCourierBroker(options);
    const afterRestart=await reserve(ids[2]);
    assert.equal(afterRestart.status,507);assert.match(afterRestart.body.error,/private_queue_quota_exhausted/);
    assert.deepEqual(await fs.readdir(packages),[winner]);
    const accepted=await upload(winner,payload);
    assert.equal(accepted.status,200);assert.equal(accepted.body.bytes,128);
    assert.deepEqual(await fs.readFile(path.join(dir,'encrypted.blob')),payload);
    assert.deepEqual((await fs.readdir(dir)).sort(),['encrypted.blob','state.json']);
    assert.equal((await reserve(loser.id)).status,507);
    await server.close();server=null;
    // Model an interrupted upload without crashing or killing a real service.
    // The restart must refuse to serve, and retain both the suspect bytes and
    // the previously committed reservation for a separate recovery review.
    const orphan=path.join(dir,'.blob-fixture.tmp');
    const orphanBytes=Buffer.alloc(17,0x42);
    await fs.writeFile(orphan,orphanBytes,{flag:'wx',mode:0o600});
    await assert.rejects(startWingCourierBroker(options),/queue_recovery_required/);
    assert.deepEqual(await fs.readFile(orphan),orphanBytes);
    assert.deepEqual(await fs.readFile(path.join(dir,'encrypted.blob')),payload);
    await fs.unlink(orphan); // test-owned fixture only, not broker auto-recovery
    // An inconsistent committed payload must also prevent startup.
    const blobPath=path.join(dir,'encrypted.blob');
    await fs.appendFile(blobPath,Buffer.from([0x42]));
    await assert.rejects(startWingCourierBroker(options),/queue_recovery_required/);
    assert.equal((await fs.stat(blobPath)).size,129);
    await fs.truncate(blobPath,128); // restore only the test-owned bytes
    // An orphan package directory with no durable reservation must not be
    // skipped by capacity accounting.
    const orphanDir=path.join(packages,ids[2]);
    await fs.mkdir(orphanDir,{mode:0o700});
    await assert.rejects(startWingCourierBroker(options),/queue_recovery_required/);
    assert.deepEqual(await fs.readdir(orphanDir),[]);
    await fs.rmdir(orphanDir);
    server=await startWingCourierBroker(options);
    assert.equal((await reserve(loser.id)).status,507);
    assert.equal((await reserve(winner)).status,200);
    assert.deepEqual(await fs.readFile(blobPath),payload);
    await Promise.all([server.close(),server.close()]);server=null;
    await assert.rejects(fs.lstat(writerPath),{code:'ENOENT'});
    // Synthetic stale lock: the broker must not steal it or modify queue bytes.
    await fs.mkdir(writerPath,{mode:0o700});
    const stale=await fs.lstat(writerPath);
    await assert.rejects(startWingCourierBroker(options),/queue_writer_active_or_recovery_required/);
    assert.equal((await fs.lstat(writerPath)).ino,stale.ino);
    assert.deepEqual(await fs.readFile(blobPath),payload);
    await fs.rmdir(writerPath); // only this test-created stale fixture
    server=await startWingCourierBroker(options);
    assert.equal((await reserve(loser.id)).status,507);
    await server.close();server=null;
    await assert.rejects(fs.lstat(writerPath),{code:'ENOENT'});
    console.log(JSON.stringify({schema:'evercraft.saban.brokered-storage-reservation-observation.v1',synthetic_only:true,
      reused_wing_courier:true,reserved_payload_bytes:128,concurrent_excess_reservation_denied:true,
      same_id_retry_idempotent:true,oversized_upload_denied:true,failed_upload_cleanup_verified:true,
      staged_reservation_survived_restart:true,exact_payload_write_verified:true,
      orphan_payload_restart_held:true,inconsistent_committed_size_restart_held:true,
      missing_reservation_restart_held:true,uncertain_bytes_preserved:true,clean_restart_capacity_preserved:true,competing_broker_start_denied:true,stale_writer_lock_preserved:true,clean_close_releases_writer:true,
      filesystem_quota_proven:false,all_writable_paths_contained:false,execution_authorized:false}));
  }finally{
    try{if(server)await server.close();}finally{await fs.rm(root,{recursive:true,force:true});}
  }
});
