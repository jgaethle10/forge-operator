import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {syntheticResult,runSyntheticResearchReturn} from './research-synthetic-return.mjs';
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const challenge={schema:'evercraft.research.synthetic-sum-challenge.v1',mission:'SYNTHETIC-RETURN-001',nonce:'a'.repeat(64),values:[17,-5,31],synthetic:true,executionAuthorized:false};
test('fixed arithmetic schema rejects commands and malformed input',()=>{
 const args={requestId:'b'.repeat(32),requestSha256:'c'.repeat(64),challenge};
 assert.equal(syntheticResult(args).sum,43);
 for(const changed of [{...challenge,command:'run'},{...challenge,values:[Infinity]},{...challenge,executionAuthorized:true},{...challenge,values:Array(17).fill(1)}])assert.throws(()=>syntheticResult({...args,challenge:changed}));
});
function fixture(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'synthetic-return-'));t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const dir=p=>{fs.mkdirSync(p,{recursive:true,mode:0o700});return p};
 const write=(p,b)=>{fs.writeFileSync(p,b,{mode:0o600});return p};
 const root=dir(path.join(home,'.local/share/evercraft/research-courier'));
 const destinationDir=dir(path.join(root,'custody')),out=dir(path.join(root,'result-outbox')),conf=dir(path.join(home,'.config/evercraft'));
 const id='b'.repeat(32),cust=dir(path.join(destinationDir,id)),raw=Buffer.from(JSON.stringify(challenge));
 write(path.join(cust,'challenge.json'),raw);
 const receipt={schema:'evercraft.systemia.wing-receive-receipt.v1',id,fromWing:'systemia-research',toWing:'nextgen-research',kind:'work_packet',state:'AUTHENTICATED_BYTES_RECEIVED',privateCustodyVerified:true,assets:[{filename:'challenge.json',bytes:raw.length,sha256:sha(raw)}],authority:{execution:false,systemiaAdmission:false,production:false,payment:false,customerDelivery:false,publication:false}};
 write(path.join(cust,'receipt.json'),JSON.stringify(receipt));
 const x=crypto.generateKeyPairSync('x25519'),s=crypto.generateKeyPairSync('ed25519');
 const pub=x.publicKey.export({type:'spki',format:'pem'});
 const cfg={wing:'nextgen-research',baseUrl:'https://fabric.systemiacommandcenters.com/api/internal/wing-courier',destinationDir,receiveTokenFile:write(path.join(conf,'receive'),'r'.repeat(64)),receiverSigningKeyFile:write(path.join(conf,'sign'),s.privateKey.export({type:'pkcs8',format:'pem'}))};
 const c={schema:'evercraft.research.synthetic-return.v1',requestId:id,requestSha256:sha(raw),receiptSha256:sha(JSON.stringify(receipt)),sendTokenFile:write(path.join(conf,'send'),'s'.repeat(64)),recipientPublicKeyFile:write(path.join(conf,'peer.pub'),pub),recipientKeySha256:sha(pub)};
 const cp=write(path.join(conf,'research-result-return.json'),JSON.stringify(c));
 return {home,cfg,c,cp,out,cust};
}
test('one persisted encrypted return, then status-only until terminal ACK',async t=>{
 const f=fixture(t);let pushes=0,observes=0,id;
 const push=async a=>{pushes++;id=JSON.parse(fs.readFileSync(a.metaFile)).id;assert.ok(a.signal);return {id,state:'BROKER_CIPHERTEXT_STORED',externalCustomerSendAuthorized:false}};
 const observe=async()=>{observes++;return {id,stage:'VERIFIED_RECEIVER_ACK_RECORDED',receiptSha256:'d'.repeat(64),systemiaAdmitted:false,customerDeliveryAuthorized:false}};
 const args={...f,push,observe};
 assert.equal((await runSyntheticResearchReturn(args)).status,'returned_ciphertext');
 assert.equal((await runSyntheticResearchReturn(args)).status,'acknowledged');
 assert.equal((await runSyntheticResearchReturn(args)).status,'acknowledged');
 assert.equal(pushes,1);assert.equal(observes,1);
});
test('interrupted push retries identical sealed ciphertext; changed input holds',async t=>{
 const f=fixture(t);let first,calls=0;
 const args={...f,push:async a=>{calls++;const raw=fs.readFileSync(a.bundleFile);if(!first){first=raw;throw Error('interrupted')}assert.deepEqual(raw,first);return {id:JSON.parse(fs.readFileSync(a.metaFile)).id,state:'BROKER_CIPHERTEXT_STORED',externalCustomerSendAuthorized:false}}};
 assert.equal((await runSyntheticResearchReturn(args)).status,'held_return');
 assert.equal((await runSyntheticResearchReturn(args)).status,'returned_ciphertext');
 fs.writeFileSync(path.join(f.cust,'challenge.json'),'{}');
 assert.equal((await runSyntheticResearchReturn(args)).status,'held_return');assert.equal(calls,2);
});
test('missing opt-in and interrupted preparation cannot dispatch',async t=>{
 const f=fixture(t);let calls=0;const args={...f,push:async()=>{calls++;throw Error('unexpected')}};
 fs.unlinkSync(f.cp);assert.equal((await runSyntheticResearchReturn(args)).status,'not_admitted');
 fs.writeFileSync(f.cp,JSON.stringify(f.c),{mode:0o600});fs.mkdirSync(path.join(f.out,f.c.requestId),{mode:0o700});
 assert.equal((await runSyntheticResearchReturn(args)).status,'held_return');assert.equal(calls,0);
});
