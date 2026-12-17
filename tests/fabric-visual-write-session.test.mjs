import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint,openVisualRecovery} from '../systemia/mcp/fabric-visual-recovery.mjs';
import {materializeVisualBundle} from '../systemia/mcp/fabric-visual-materialization.mjs';
import {commitVisualWitnessTransition,visualWitnessSigningBytes} from '../systemia/mcp/fabric-visual-witness-transition.mjs';
import {acquireVisualSessionLease,acquireVisualOperationLease} from '../systemia/mcp/fabric-visual-session-lease.mjs';
import {openVisualWriteSession} from '../systemia/mcp/fabric-visual-write-session.mjs';
const origin='https://fixture.invalid/visuals',storeId='fixture-write-store';
const campaign=JSON.parse(fs.readFileSync(new URL('../systemia/graphics-command/campaigns/website-audit-attention.json',import.meta.url),'utf8'));
function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-write-session-')),sessions=[];
 try{
  const auth=path.join(root,'authority');fs.mkdirSync(auth);fs.chmodSync(auth,0o755);
  const lockPath=path.join(auth,'visual.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
  const stateDir=path.join(root,'state');fs.mkdirSync(stateDir,{mode:0o700});
  fs.writeFileSync(path.join(stateDir,'index.html'),'historical landing');
  fs.writeFileSync(path.join(stateDir,'index.json'),'{"count":0}');
  const opts={stateDir,origin,lockOptions:{lockPath,ownerUid:process.getuid()}};
  const inventory=()=>inspectVisualCustody(opts);
  const first=inventory();assert.equal(first.ok,true);
  const seed=materializeVisualBundle({...opts,kind:'campaign',input:{...campaign,id:'historical-fixture',slug:'historical-fixture'},expectedFingerprint:visualCustodyFingerprint(first,origin)});
  assert.equal(seed.status,'materialized',JSON.stringify(seed));
  const before=inventory();
  const prior={storeId,origin,sequence:8,fingerprint:seed.candidateFingerprint};
  const trustDir=path.join(root,'trusted');fs.mkdirSync(trustDir,{mode:0o700});
  const checkpointPath=path.join(trustDir,'checkpoint.json');fs.writeFileSync(checkpointPath,JSON.stringify(prior),{mode:0o600});
  const keys=crypto.generateKeyPairSync('ed25519');
  const publicKeyPem=keys.publicKey.export({type:'spki',format:'pem'});
  const trust={...opts,storeId,prior,checkpointPath,publicKeyPem};
  const open=overrides=>{const s=openVisualWriteSession({...trust,...overrides});sessions.push(s);return s;};
  const sign=(nextFingerprint,overrides={})=>{
   const body={schema:'evercraft.visual-witness-transition.v1',storeId,origin,sequence:9,previousFingerprint:prior.fingerprint,nextFingerprint,...overrides};
   return {body,signature:crypto.sign(null,visualWitnessSigningBytes(body),keys.privateKey).toString('base64')};
  };
  const readCheckpoint=()=>JSON.parse(fs.readFileSync(checkpointPath,'utf8'));
  const external=()=>spawnSync('/usr/bin/flock',['--exclusive','--nonblock','--conflict-exit-code','75',lockPath,'true']).status;
  const write=s=>{const m=s.materialize({kind:'campaign',input:campaign});assert.equal(m.status,'awaiting_signed_approval',JSON.stringify(m));return m.materialization.candidateFingerprint;};
  return fn({root,opts,trust,prior,before,inventory,open,sign,readCheckpoint,external,write,checkpointPath});
 }finally{for(const s of sessions)s.close();fs.rmSync(root,{recursive:true,force:true});}
}
test('one writer retains kernel custody through actual rendering, independent signature, checkpoint commit and explicit close',()=>fixture(f=>{
 const s=f.open();assert.equal(s.status,'admitted');assert.equal(f.external(),75);
 const next=f.write(s);assert.equal(f.external(),75);
 assert.deepEqual(f.readCheckpoint(),f.prior);
 assert.deepEqual(f.inventory().files.filter(x=>!x.path.startsWith(campaign.slug+'/')),f.before.files);
 const competing=f.open();assert.equal(competing.status,'standby');
 assert.equal(commitVisualWitnessTransition({...f.trust,approval:f.sign(next)}).status,'standby');
 assert.equal(s.materialize({kind:'campaign',input:campaign}).status,'operation_not_admitted');
 const committed=s.commit(f.sign(next));assert.equal(committed.status,'committed');
 assert.equal(committed.checkpoint.status,'checkpoint_committed');
 assert.deepEqual(f.readCheckpoint(),{...f.prior,sequence:9,fingerprint:next});
 assert.equal(f.external(),75);assert.equal(s.state().canWrite,false);
 assert.equal(s.commit(f.sign(next)).status,'operation_not_admitted');
 s.close();assert.equal(f.external(),0);
 assert.equal(f.open().status,'durable_checkpoint_mismatch');
 // Fixture simulates independent retention of the approved successor checkpoint.
 const successor=f.open({prior:committed.checkpoint.nextCheckpoint});
 assert.equal(successor.status,'admitted');assert.equal(successor.materialize({kind:'campaign',input:campaign}).materialization.status,'deduped');
}));
test('wrong or missing trust cannot open or provision a write session',()=>fixture(f=>{
 assert.equal(f.open({prior:undefined}).status,'trusted_checkpoint_required');
 assert.equal(f.open({publicKeyPem:undefined}).status,'trusted_key_required');
 assert.equal(f.open({checkpointPath:path.join(f.root,'absent.json')}).status,'checkpoint_read_failed');
 assert.equal(fs.existsSync(path.join(f.root,'absent.json')),false);
 assert.equal(f.open({prior:{...f.prior,fingerprint:'0'.repeat(64)}}).status,'durable_checkpoint_mismatch');
 assert.equal(f.external(),0);assert.deepEqual(f.inventory().files,f.before.files);
}));
test('forged or wrong candidate authorization cannot advance the checkpoint; explicit correct signature can',()=>fixture(f=>{
 const s=f.open(),next=f.write(s);
 assert.equal(s.commit(undefined).status,'candidate_approval_mismatch');
 assert.equal(s.commit(f.sign('a'.repeat(64))).status,'candidate_approval_mismatch');
 const a=f.sign(next);a.signature=(a.signature[0]==='A'?'B':'A')+a.signature.slice(1);
 const denied=s.commit(a);assert.equal(denied.status,'awaiting_signed_approval');assert.equal(denied.checkpoint.status,'signature_invalid');
 assert.deepEqual(f.readCheckpoint(),f.prior);assert.equal(f.external(),75);
 assert.equal(s.commit(f.sign(next)).status,'committed');
}));
test('changed live bytes after rendering latch reconciliation rather than advancing trusted state',()=>fixture(f=>{
 const s=f.open(),next=f.write(s);
 fs.appendFileSync(path.join(f.opts.stateDir,campaign.slug,'poster-feed.svg'),'<!-- changed -->');
 assert.equal(s.commit(f.sign(next)).status,'reconciliation_required');
 assert.equal(s.state().requiresReconciliation,true);assert.deepEqual(f.readCheckpoint(),f.prior);
 assert.equal(s.commit(f.sign(next)).status,'operation_not_admitted');
 assert.equal(f.external(),75);
}));
test('closed uncheckpointed session cannot reopen using stale anchor or admit recovery',()=>fixture(f=>{
 const s=f.open();f.write(s);s.close();
 assert.equal(f.external(),0);assert.equal(s.state().authority,'released');
 assert.equal(s.materialize({kind:'campaign',input:campaign}).status,'operation_not_admitted');
 assert.equal(f.open().status,'candidate_mismatch');
 const recovery=openVisualRecovery({...f.opts,expectedFingerprint:f.prior.fingerprint});
 try{assert.equal(recovery.canRecover,false);assert.equal(recovery.admission,'witness_mismatch');}finally{recovery.close();}
 assert.deepEqual(f.readCheckpoint(),f.prior);
}));
test('operation lease rejects fabricated, cross-scope, busy and closed session capabilities',()=>fixture(f=>{
 const fake=materializeVisualBundle({...f.opts,kind:'campaign',input:campaign,expectedFingerprint:f.prior.fingerprint,sessionLease:{acquired:true}});
 assert.equal(fake.authority,'session_lease_invalid');
 const sessionLease=acquireVisualSessionLease(f.opts);
 try{
  assert.equal(sessionLease.acquired,true);
  assert.equal(acquireVisualOperationLease({...f.opts,stateDir:path.join(f.root,'alternate'),sessionLease}).state,'session_lease_invalid');
  const op=acquireVisualOperationLease({...f.opts,sessionLease});
  try{
   assert.equal(op.acquired,true);assert.equal(acquireVisualOperationLease({...f.opts,sessionLease}).state,'session_lease_busy');
   assert.throws(()=>sessionLease.close(),/visual_session_operation_active/);assert.equal(f.external(),75);
  }finally{op.release();}
  assert.equal(f.external(),75);
 }finally{sessionLease.close();}
 assert.equal(acquireVisualOperationLease({...f.opts,sessionLease}).state,'session_lease_invalid');
 assert.equal(f.external(),0);assert.deepEqual(f.inventory().files,f.before.files);
}));
test('uncertain checkpoint fsync latches reconciliation and retains ownership',()=>fixture(f=>{
 const s=f.open(),next=f.write(s);
 const original=fs.fsyncSync;
 fs.fsyncSync=fd=>{if(fs.fstatSync(fd).isDirectory())throw Error('fixture directory fsync failure');return original(fd);};
 let result;try{result=s.commit(f.sign(next));}finally{fs.fsyncSync=original;}
 assert.equal(result.status,'reconciliation_required');assert.equal(result.checkpoint.status,'checkpoint_commit_uncertain');
 assert.equal(f.readCheckpoint().fingerprint,next);assert.equal(f.external(),75);
 assert.equal(s.commit(f.sign(next)).status,'operation_not_admitted');
}));
