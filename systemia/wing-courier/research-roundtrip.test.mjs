// Synthetic transport proof only. No production credentials, scientific data,
// inference, customer access, Passport grants, or resident scheduling.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {generateWingKeys,createWingBundle,hashFileSync} from './envelope.mjs';
import {startWingCourierBroker} from './broker.mjs';
import {EvercraftPassport} from '../passport/passport.mjs';
import {offerVerifiedWingReceiptToSystemia} from './intake-bridge.mjs';
import {pushEncryptedWingBundle,pollWingInbox,readWingDeliveryStatus} from './client.mjs';

test('isolated research work packet and inert result return through existing Courier',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'research-courier-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const dir=(parent,name)=>{const p=path.join(parent,name);fs.mkdirSync(p,{mode:0o700});return p};
 const write=(p,data)=>{fs.writeFileSync(p,data,{flag:'wx',mode:0o600});return p};
 const actors={};
 for(const wing of ['systemia-research','nextgen-research','harbor','fallen']){
  const home=dir(root,wing),keys=dir(home,'keys');
  generateWingKeys({dir:keys,wing});
  const send=crypto.randomBytes(32).toString('hex'),receive=crypto.randomBytes(32).toString('hex');
  actors[wing]={wing,keys,send,receive,sendFile:write(path.join(home,'send.token'),send),
   receiveFile:write(path.join(home,'receive.token'),receive),inbox:dir(home,'inbox'),
   outbox:dir(home,'outbox'),source:dir(home,'source')};
 }
 const destinations={'systemia-research':['nextgen-research'],'nextgen-research':['systemia-research'],harbor:['fallen'],fallen:['harbor']};
 const credentials=Object.values(actors).map(a=>({wing:a.wing,sendToken:a.send,receiveToken:a.receive,
  allowedDestinations:destinations[a.wing],ackVerifyPublicKeyFile:path.join(a.keys,'sign.pub')}));
 const stateDir=dir(root,'broker');
 let broker=await startWingCourierBroker({stateDir,wingCredentials:credentials,maxBlobBytes:1024*1024,maxStoredBytes:4*1024*1024,maxPackages:8});
 try{
  const prepare=(from,to,name,body,kind)=>{
   const source=write(path.join(from.source,name),JSON.stringify(body)+'\n');
   const bundle=path.join(from.outbox,name+'.wing');
   const meta=createWingBundle({sourceDir:from.source,output:bundle,
    recipientPublicKeyFile:path.join(to.keys,'decrypt.pub'),senderSigningKeyFile:path.join(from.keys,'sign.key'),
    fromWing:from.wing,toWing:to.wing,kind,filenames:[name]});
   const metaFile=write(bundle+'.json',JSON.stringify(meta));
   return {source,bundle,meta,metaFile,name};
  };
  const args=(from,p)=>({baseUrl:broker.url,tokenFile:from.sendFile,metaFile:p.metaFile,bundleFile:p.bundle});
  const receive=(from,to)=>pollWingInbox({baseUrl:broker.url,tokenFile:to.receiveFile,wing:to.wing,
   destinationDir:to.inbox,receiverPrivateKeyFile:path.join(to.keys,'decrypt.key'),
   receiverSigningKeyFile:path.join(to.keys,'sign.key'),senderVerifyPublicKeys:{[from.wing]:path.join(from.keys,'sign.pub')}});
  const deny=async(from,to,token)=>{
   const r=await fetch(broker.url+'/v1/envelopes',{method:'POST',
    headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    body:JSON.stringify({id:crypto.randomBytes(16).toString('hex'),fromWing:from,toWing:to,
     ciphertextSha256:'a'.repeat(64),bytes:200})});
   assert.equal(r.status,403);
  };
  const s=actors['systemia-research'],n=actors['nextgen-research'];
  await deny(s.wing,'fallen',s.send);
  await deny('harbor',n.wing,actors.harbor.send);
  await deny(s.wing,n.wing,actors.harbor.send);
  const request=prepare(s,n,'request.json',{schema:'synthetic.research.packet.v1',
   case:'fixture-001',question:'Synthetic transport check only',execution_authorized:false},'work_packet');
  assert.equal((await pushEncryptedWingBundle(args(s,request))).state,'BROKER_CIPHERTEXT_STORED');
  assert.equal((await readWingDeliveryStatus(args(s,request))).stage,'BROKER_STORED_AWAITING_RECEIVER');
  // Restart only the ephemeral fixture broker, proving persistent queue recovery.
  await broker.close();
  broker=await startWingCourierBroker({stateDir,wingCredentials:credentials,maxBlobBytes:1024*1024,maxStoredBytes:4*1024*1024,maxPackages:8});
  assert.equal((await receive(s,n)).received,1);
  const received=path.join(n.inbox,request.meta.id,request.name);
  assert.equal(hashFileSync(received),hashFileSync(request.source));
  const receipt=JSON.parse(fs.readFileSync(path.join(n.inbox,request.meta.id,'receipt.json'),'utf8'));
  assert.ok(Object.values(receipt.authority).every(x=>x===false));
  assert.equal((await readWingDeliveryStatus(args(s,request))).stage,'VERIFIED_RECEIVER_ACK_RECORDED');
  assert.equal((await receive(s,n)).received,0);
  const result=prepare(n,s,'result.json',{schema:'synthetic.research.result.v1',
   case:'fixture-001',request_sha256:hashFileSync(received),result:'transport_fixture_only',
   scientific_validation:false,execution_authorized:false},'result');
  assert.equal((await pushEncryptedWingBundle(args(n,result))).state,'BROKER_CIPHERTEXT_STORED');
  assert.equal((await receive(n,s)).received,1);
  const returned=path.join(s.inbox,result.meta.id,result.name);
  assert.equal(hashFileSync(returned),hashFileSync(result.source));
  assert.equal(JSON.parse(fs.readFileSync(returned,'utf8')).request_sha256,hashFileSync(request.source));
  assert.equal((await readWingDeliveryStatus(args(n,result))).stage,'VERIFIED_RECEIVER_ACK_RECORDED');
  assert.equal((await pushEncryptedWingBundle(args(n,result))).receiverAcknowledged,true);
  assert.equal((await receive(n,s)).received,0);
  // Only the genuine, locally received synthetic result is offered to Intake.
  // The independent source digest and signed broker ACK were checked above.
  const passportStateDir=dir(root,'passport'),intakeStateDir=dir(root,'intake');
  const returnedReceipt=JSON.parse(fs.readFileSync(path.join(s.inbox,result.meta.id,'receipt.json'),'utf8'));
  assert.equal(returnedReceipt.privateCustodyVerified,true);
  const offer={receipt:returnedReceipt,passportStateDir,intakeStateDir};
  assert.throws(()=>offerVerifiedWingReceiptToSystemia(offer),/intake_adapter_not_authorized/);
  const passport=new EvercraftPassport({stateDir:passportStateDir});
  passport.issueGrant({
   grant_id:'fixture_courier_adapter',idempotency_key:'fixture:adapter',
   subject_ref:'adapter:wing-courier',issuer_ref:'evercraft:identity-authority',
   product:'evercraft-intake',scopes:['intake.write.agent'],
   starts_at:'2020-01-01T00:00:00Z',ends_at:'2099-01-01T00:00:00Z',
   authority_state:'verified_identity_authority',authority_receipt_ref:'fixture:identity'
  });
  const first=offerVerifiedWingReceiptToSystemia(offer);
  assert.equal(first.intakeState,'candidate_only');
  assert.equal(first.admissionGranted,false);
  assert.equal(first.executionGranted,false);
  // Each offer reconstructs the Intake instance from persisted state.
  const retry=offerVerifiedWingReceiptToSystemia(offer);
  assert.equal(retry.intakeState,'duplicate');
  assert.equal(retry.candidateId,first.candidateId);
  assert.throws(()=>offerVerifiedWingReceiptToSystemia({...offer,receipt:{
   ...returnedReceipt,ciphertextSha256:'0'.repeat(64)
  }}),/intake_replay_conflict/);
  assert.equal(fs.readFileSync(path.join(intakeStateDir,'candidates.jsonl'),'utf8').trim().split('\n').length,1);
  for(const a of [actors.harbor,actors.fallen])assert.deepEqual(fs.readdirSync(a.inbox),[]);
 }finally{await broker.close()}
});
