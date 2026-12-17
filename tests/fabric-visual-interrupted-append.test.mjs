import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint,openVisualRecovery} from '../systemia/mcp/fabric-visual-recovery.mjs';
import {visualWitnessSigningBytes} from '../systemia/mcp/fabric-visual-witness-transition.mjs';
import {acquireVisualSessionLease} from '../systemia/mcp/fabric-visual-session-lease.mjs';
import {reconcileInterruptedVisualAppend,confirmInterruptedVisualAppendCheckpoint} from '../systemia/mcp/fabric-visual-interrupted-append.mjs';
const origin='https://fixture.invalid/visuals',storeId='fixture-interrupted';
function bundle(root,slug){
 const dir=path.join(root,slug);fs.mkdirSync(dir,{mode:0o700});
 const core={offer:'Fixture',product:'Fixture',schema:'evercraft.commercial-attention-campaign.v1',slug,truthState:'synthetic_visualization'};
 const digest=crypto.createHash('sha256').update(JSON.stringify(core)).digest('hex');
 const assets=Object.fromEntries(['feed','social','square','story','site','motion'].map(k=>[k,origin+'/'+slug+'/fixture.asset']));
 fs.writeFileSync(path.join(dir,'fixture.asset'),'fixture '+slug);
 fs.writeFileSync(path.join(dir,'campaign.json'),JSON.stringify({...core,digest}));
 fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({schema:'evercraft.commercial-visual.manifest.v1',slug,campaignDigest:digest,publicationAuthority:false,assets}));
}
function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-reconcile-'));
 try{
  const stateDir=path.join(root,'state'),auth=path.join(root,'authority'),trust=path.join(root,'trust');
  fs.mkdirSync(stateDir,{mode:0o700});fs.mkdirSync(auth,{mode:0o755});fs.chmodSync(auth,0o755);fs.mkdirSync(trust,{mode:0o700});
  const lockPath=path.join(auth,'visual.lock');fs.writeFileSync(lockPath,'',{mode:0o644});fs.chmodSync(lockPath,0o644);
  fs.writeFileSync(path.join(stateDir,'index.html'),'historical landing');
  fs.writeFileSync(path.join(stateDir,'index.json'),'historical index');
  bundle(stateDir,'old');
  const options={stateDir,origin,lockOptions:{lockPath,ownerUid:process.getuid()}};
  const inspect=()=>{const v=inspectVisualCustody(options);assert.equal(v.ok,true,JSON.stringify(v.issues));return v;};
  const priorInventory=inspect();
  const prior={storeId,origin,sequence:8,fingerprint:visualCustodyFingerprint(priorInventory,origin)};
  const checkpointPath=path.join(trust,'checkpoint.json');fs.writeFileSync(checkpointPath,JSON.stringify(prior),{mode:0o600});
  const keys=crypto.generateKeyPairSync('ed25519');
  const binding={...options,storeId,prior,priorFiles:priorInventory.files,checkpointPath,publicKeyPem:keys.publicKey.export({type:'spki',format:'pem'})};
  const sign=(fingerprint=visualCustodyFingerprint(inspect(),origin))=>{
   const body={schema:'evercraft.visual-witness-transition.v1',storeId,origin,sequence:9,previousFingerprint:prior.fingerprint,nextFingerprint:fingerprint};
   return {body,signature:crypto.sign(null,visualWitnessSigningBytes(body),keys.privateKey).toString('base64')};
  };
  const reconcile=overrides=>reconcileInterruptedVisualAppend({...binding,...overrides});
  const read=()=>JSON.parse(fs.readFileSync(checkpointPath,'utf8'));
  const external=()=>spawnSync('/usr/bin/flock',['-xn','-E','75',lockPath,'/bin/true'],{stdio:'ignore'}).status;
  // Model the durable post-rename / pre-checkpoint state; no live runtime.
  bundle(stateDir,'candidate');
  return fn({root,stateDir,options,binding,prior,priorInventory,inspect,sign,reconcile,read,external});
 }finally{fs.rmSync(root,{recursive:true,force:true});}
}
test('explicit signed recovery of a single interrupted append retains all old bytes',()=>fixture(f=>{
 const before=f.inspect();const approval=f.sign();
 const result=f.reconcile({approval});
 assert.equal(result.status,'interrupted_append_reconciled',JSON.stringify(result));
 assert.equal(result.checkpointPersisted,true);assert.equal(result.priorBytesPreserved,true);
 assert.equal(result.addedBundleCount,1);assert.equal(result.publicationAuthority,false);
 assert.deepEqual(f.inspect().files,before.files);
 assert.equal(f.read().fingerprint,approval.body.nextFingerprint);assert.equal(f.read().sequence,9);
 assert.equal(f.external(),0);
 const recovered=openVisualRecovery({...f.options,expectedFingerprint:result.nextCheckpoint.fingerprint});
 try{assert.equal(recovered.canRecover,true);assert.equal(recovered.bundleCount,2);}finally{recovered.close();}
 assert.equal(f.reconcile({approval}).status,'durable_checkpoint_mismatch');
}));
test('missing or modified prior inventory is denied even with a valid signed candidate',()=>fixture(f=>{
 const approval=f.sign();
 for(const priorFiles of [undefined,f.priorInventory.files.slice(1),[...f.priorInventory.files,f.priorInventory.files[0]]]){
  assert.equal(f.reconcile({approval,priorFiles}).status,'trusted_prior_inventory_required');
 }
 assert.deepEqual(f.read(),f.prior);assert.equal(f.external(),0);
}));
test('signed candidate cannot authorize changed historical bytes',()=>fixture(f=>{
 fs.appendFileSync(path.join(f.stateDir,'old','fixture.asset'),'changed');
 assert.equal(f.reconcile({approval:f.sign()}).status,'prior_bytes_not_preserved');
 assert.deepEqual(f.read(),f.prior);
}));
test('signed candidate cannot authorize removed historical files or root index changes',()=>fixture(f=>{
 fs.writeFileSync(path.join(f.stateDir,'index.json'),'replaced');
 assert.equal(f.reconcile({approval:f.sign()}).status,'prior_bytes_not_preserved');
 assert.deepEqual(f.read(),f.prior);
}));
test('addition inside an old bundle or multiple new bundles cannot qualify',()=>fixture(f=>{
 const extra=path.join(f.stateDir,'old','extra.asset');fs.writeFileSync(extra,'extra');
 assert.equal(f.reconcile({approval:f.sign()}).status,'append_scope_invalid');
 fs.unlinkSync(extra);bundle(f.stateDir,'second');
 assert.equal(f.reconcile({approval:f.sign()}).status,'append_scope_invalid');
 assert.deepEqual(f.read(),f.prior);
}));
test('missing exact approval and forged signature leave prior unchanged',()=>fixture(f=>{
 assert.equal(f.reconcile({}).status,'exact_candidate_approval_required');
 assert.equal(f.reconcile({approval:f.sign('a'.repeat(64))}).status,'exact_candidate_approval_required');
 const approval=f.sign();approval.signature=(approval.signature[0]==='A'?'B':'A')+approval.signature.slice(1);
 assert.equal(f.reconcile({approval}).status,'signature_invalid');
 assert.deepEqual(f.read(),f.prior);assert.equal(f.external(),0);
}));
test('contending process-local owner excludes reconciliation',()=>fixture(f=>{
 const lease=acquireVisualSessionLease(f.options);
 try{assert.equal(lease.acquired,true);assert.equal(f.external(),75);
  assert.equal(f.reconcile({approval:f.sign()}).status,'standby');assert.deepEqual(f.read(),f.prior);
 }finally{lease.close();}
 assert.equal(f.external(),0);
}));
test('no append and incomplete candidate both fail closed without deleting bytes',()=>fixture(f=>{
 const approval=f.sign();
 fs.unlinkSync(path.join(f.stateDir,'candidate','fixture.asset'));
 assert.equal(f.reconcile({approval}).status,'custody_rejected');
 assert.equal(fs.existsSync(path.join(f.stateDir,'candidate','manifest.json')),true);
 fs.rmSync(path.join(f.stateDir,'candidate'),{recursive:true});
 assert.equal(f.reconcile({approval}).status,'no_interrupted_append');
 assert.deepEqual(f.read(),f.prior);
}));

test('explicit confirmation recovers uncertain directory fsync without rewriting checkpoint',()=>fixture(f=>{
 const approval=f.sign();
 const original=fs.fsyncSync;
 fs.fsyncSync=fd=>{if(fs.fstatSync(fd).isDirectory())throw Error('fixture directory fsync failure');return original(fd);};
 let uncertain;
 try{uncertain=f.reconcile({approval});}finally{fs.fsyncSync=original;}
 assert.equal(uncertain.status,'checkpoint_commit_uncertain');
 assert.equal(uncertain.requiresReconciliation,true);
 assert.equal(f.read().fingerprint,approval.body.nextFingerprint);
 const st=fs.statSync(f.binding.checkpointPath),before=f.inspect().files;
 const confirmed=confirmInterruptedVisualAppendCheckpoint({...f.binding,approval});
 assert.equal(confirmed.status,'interrupted_append_checkpoint_confirmed',JSON.stringify(confirmed));
 assert.equal(confirmed.checkpointPersisted,true);assert.equal(confirmed.checkpointRewritten,false);
 assert.equal(confirmed.requiresIndependentSuccessorRetention,true);
 const after=fs.statSync(f.binding.checkpointPath);
 assert.equal(after.ino,st.ino);assert.equal(after.mtimeMs,st.mtimeMs);
 assert.deepEqual(f.inspect().files,before);assert.equal(f.external(),0);
}));
test('confirmation cannot advance an old checkpoint or auto-adopt a new candidate',()=>fixture(f=>{
 const approval=f.sign();
 assert.equal(confirmInterruptedVisualAppendCheckpoint({...f.binding,approval}).status,'renamed_checkpoint_mismatch');
 assert.deepEqual(f.read(),f.prior);assert.equal(f.external(),0);
}));
test('confirmation refuses forged signatures and unrelated on-disk successors',()=>fixture(f=>{
 const approval=f.sign();
 assert.equal(f.reconcile({approval}).status,'interrupted_append_reconciled');
 const forged=structuredClone(approval);forged.signature=(forged.signature[0]==='A'?'B':'A')+forged.signature.slice(1);
 assert.equal(confirmInterruptedVisualAppendCheckpoint({...f.binding,approval:forged}).status,'signature_invalid');
 const wrong={...f.read(),sequence:10};fs.writeFileSync(f.binding.checkpointPath,JSON.stringify(wrong));
 assert.equal(confirmInterruptedVisualAppendCheckpoint({...f.binding,approval}).status,'renamed_checkpoint_mismatch');
 assert.deepEqual(f.read(),wrong);
}));
test('confirmation still requires retained prior inventory and unmodified historical bytes',()=>fixture(f=>{
 const approval=f.sign();
 assert.equal(f.reconcile({approval}).status,'interrupted_append_reconciled');
 assert.equal(confirmInterruptedVisualAppendCheckpoint({...f.binding,approval,priorFiles:undefined}).status,'trusted_prior_inventory_required');
 fs.appendFileSync(path.join(f.stateDir,'old','fixture.asset'),'changed');
 assert.equal(confirmInterruptedVisualAppendCheckpoint({...f.binding,approval}).status,'prior_bytes_not_preserved');
 assert.equal(f.read().fingerprint,approval.body.nextFingerprint);
}));
test('repeated fsync failure remains uncertain and releases temporary reconciliation authority',()=>fixture(f=>{
 const approval=f.sign();assert.equal(f.reconcile({approval}).status,'interrupted_append_reconciled');
 const original=fs.fsyncSync;fs.fsyncSync=()=>{throw Error('fixture fsync failure');};
 try{
  const result=confirmInterruptedVisualAppendCheckpoint({...f.binding,approval});
  assert.equal(result.status,'checkpoint_confirmation_uncertain');assert.equal(result.requiresReconciliation,true);
 }finally{fs.fsyncSync=original;}
 assert.equal(f.read().fingerprint,approval.body.nextFingerprint);assert.equal(f.external(),0);
}));
