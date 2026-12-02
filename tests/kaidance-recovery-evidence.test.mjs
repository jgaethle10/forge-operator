import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {generateKeyPairSync,sign} from 'node:crypto';
import {runCompanyHeartbeat} from '../systemia/organism/kaidance-company-heartbeat-runner.mjs';

test('existing company tick observes signed scoped recovery without authorizing work',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kaidance-recovery-fixture-'));
 try{
  const now=new Date('2026-01-01T00:00:00Z'),schema='evercraft.systemia.recovery-observation.v1';
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const payload=Buffer.from(JSON.stringify({audience:schema,receipt:{
   schema,observed_at:now.toISOString(),evidence_kind:'owner_verified_rehearsal',
   production_connections:0,production_cutover:false,
   scope:{discovered_sqlite:3,restored_sqlite:1,organism_files:5,organism_directories:2},
   local_integrity:true,encrypted:true,independent_device:true,destination_checksum:true,
   independent_decryption:true,isolated_restore:true,
   static_read_queries:{candidates:2,prepared:2,executed:1,compile_only:1,unresolved:0}
  }}));
  const recoveryEvidence={payload,signature:sign(null,payload,privateKey),
   trustedPublicKey:publicKey,maxAgeMs:600000};
  const tick=(offset,evidence)=>runCompanyHeartbeat({root:'.',outDir:dir,
   now:new Date(+now+offset),proveWorlds:false,recoveryEvidence:evidence});
  const first=tick(0,recoveryEvidence);
  assert.equal(first.report.recovery_evidence.status,'scoped_recovery_observed');
  assert.equal(first.report.recovery_evidence.receipt_authenticity,'trusted_signer_signature_verified');
  assert.equal(first.report.recovery_evidence.release_authorized,false);
  assert.equal(first.report.recovery_evidence.application_semantics,'unverified');
  assert.equal(first.queue.execution_authorized,false);
  assert.equal(tick(0,recoveryEvidence).duplicate,true);
  const held=tick(300000,{...recoveryEvidence,signature:Buffer.alloc(64)});
  assert.equal(held.report.recovery_evidence.reason,'invalid_receipt_signature');
  assert.equal(held.report.recovery_evidence.release_authorized,false);
  const stale=tick(900000,recoveryEvidence);
  assert.equal(stale.report.recovery_evidence.reason,'stale_or_invalid_observation');
  const disconnected=tick(1200000,null);
  assert.equal(disconnected.report.recovery_evidence.status,'not_connected');
  assert.equal(disconnected.report.recovery_evidence.release_authorized,false);
  const saved=JSON.parse(fs.readFileSync(path.join(dir,'latest.json'),'utf8'));
  assert.deepEqual(saved.recovery_evidence,disconnected.report.recovery_evidence);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
