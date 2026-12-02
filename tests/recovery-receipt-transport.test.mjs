import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPairSync} from 'node:crypto';
import {publishOwnerRecoveryReceipt,readRecoveryTransport} from '../systemia/organism/recovery-receipt-transport.mjs';
import {reconcileRecoveryObservation} from '../systemia/organism/recovery-observation-watermark.mjs';

test('owner-attested transport publishes private no-overwrite receipt and verifies through consumer',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'recovery-transport-fixture-'));
 try{
  const nowMs=Date.parse('2026-01-01T00:00:00Z'),maxAgeMs=600000;
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const file=name=>path.join(dir,name);
  const write=(name,bytes)=>fs.writeFileSync(file(name),bytes,{mode:0o600,flag:'wx'});
  write('key.pem',privateKey.export({type:'pkcs8',format:'pem'}));
  write('trust.pem',publicKey.export({type:'spki',format:'pem'}));
  const observation={schema:'evercraft.systemia.recovery-observation.v1',
   observed_at:new Date(nowMs).toISOString(),evidence_kind:'owner_verified_rehearsal',
   production_connections:0,production_cutover:false,
   scope:{discovered_sqlite:3,restored_sqlite:1,organism_files:5,organism_directories:2},
   local_integrity:true,encrypted:true,independent_device:true,destination_checksum:true,
   independent_decryption:true,isolated_restore:true,
   static_read_queries:{candidates:2,prepared:2,executed:1,compile_only:1,unresolved:0},
   unexpected_private_field:'fixture-not-for-transport'};
  write('observation.json',JSON.stringify(observation));
  const options={observationFile:file('observation.json'),privateKeyFile:file('key.pem'),
   outputFile:file('receipt.json'),sequence:1,nowMs,maxAgeMs};
  publishOwnerRecoveryReceipt(options);
  const input={receiptFile:options.outputFile,publicKeyFile:file('trust.pem'),maxAgeMs};
  const evidence=readRecoveryTransport(input);
  const first=reconcileRecoveryObservation(evidence,null,nowMs);
  assert.equal(first.summary.status,'scoped_recovery_observed');
  assert.equal(first.summary.new_observation,true);
  assert.equal(first.summary.release_authorized,false);
  assert.equal(JSON.parse(evidence.payload).receipt.unexpected_private_field,undefined);
  assert.equal(fs.statSync(options.outputFile).mode&0o777,0o600);
  const original=fs.readFileSync(options.outputFile);
  assert.throws(()=>publishOwnerRecoveryReceipt(options));
  assert.deepEqual(fs.readFileSync(options.outputFile),original);
  assert.throws(()=>publishOwnerRecoveryReceipt({...options,outputFile:file('stale.json'),nowMs:nowMs+maxAgeMs+1}));
  assert.equal(fs.existsSync(file('stale.json')),false);
  fs.symlinkSync(options.outputFile,file('link.json'));
  assert.throws(()=>readRecoveryTransport({...input,receiptFile:file('link.json')}));
  fs.chmodSync(options.outputFile,0o644);
  assert.throws(()=>readRecoveryTransport(input));
  fs.chmodSync(options.outputFile,0o600);
  assert.equal(reconcileRecoveryObservation(readRecoveryTransport(input),first.watermark,nowMs+1).summary.new_observation,false);
  assert.equal(reconcileRecoveryObservation(readRecoveryTransport(input),first.watermark,nowMs+maxAgeMs+1).summary.status,'hold');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
