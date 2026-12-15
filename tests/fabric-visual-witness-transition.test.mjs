import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint,openVisualRecovery} from '../systemia/mcp/fabric-visual-recovery.mjs';
import {materializeVisualBundle} from '../systemia/mcp/fabric-visual-materialization.mjs';
import {verifyVisualWitnessTransition,visualWitnessSigningBytes} from '../systemia/mcp/fabric-visual-witness-transition.mjs';

const origin='https://fixture.invalid/visuals',storeId='fixture-visual-store';
const campaign=JSON.parse(fs.readFileSync(new URL('../systemia/graphics-command/campaigns/website-audit-attention.json',import.meta.url),'utf8'));
function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-witness-'));
 try{
  const auth=path.join(root,'authority');fs.mkdirSync(auth);fs.chmodSync(auth,0o755);
  const lockPath=path.join(auth,'visual.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
  const stateDir=path.join(root,'state');fs.mkdirSync(stateDir,{mode:0o700});
  fs.writeFileSync(path.join(stateDir,'index.html'),'fixture landing');
  fs.writeFileSync(path.join(stateDir,'index.json'),'{"count":0}');
  const opts={stateDir,origin,lockOptions:{lockPath,ownerUid:process.getuid()}};
  const inventory=()=>inspectVisualCustody(opts);
  const first=inventory();assert.equal(first.ok,true);
  const prior={storeId,origin,sequence:8,fingerprint:visualCustodyFingerprint(first,origin)};
  const result=materializeVisualBundle({...opts,kind:'campaign',input:campaign,expectedFingerprint:prior.fingerprint});
  assert.equal(result.status,'materialized',JSON.stringify(result));
  const before=inventory();
  const keys=crypto.generateKeyPairSync('ed25519');
  const publicKeyPem=keys.publicKey.export({type:'spki',format:'pem'});
  const body={schema:'evercraft.visual-witness-transition.v1',storeId,origin,sequence:9,
   previousFingerprint:prior.fingerprint,nextFingerprint:result.candidateFingerprint};
  const sign=(payload=body,key=keys.privateKey)=>({body:payload,signature:crypto.sign(null,visualWitnessSigningBytes(payload),key).toString('base64')});
  const approval=sign();
  const verify=overrides=>verifyVisualWitnessTransition({...opts,storeId,prior,publicKeyPem,approval,...overrides});
  return fn({opts,inventory,before,prior,body,approval,verify,sign,publicKeyPem});
 }finally{fs.rmSync(root,{recursive:true,force:true});}
}
test('signed transition verifies actual candidate without changing checkpoint or storage',()=>fixture(f=>{
 const r=f.verify();assert.equal(r.status,'authorized_candidate_verified');
 assert.equal(r.signatureVerified,true);assert.equal(r.liveCustodyMatched,true);
 assert.deepEqual(r.nextCheckpoint,{storeId,origin,sequence:9,fingerprint:f.body.nextFingerprint});
 assert.equal(r.checkpointPersisted,false);assert.equal(r.storageMutated,false);
 assert.equal(r.publicationAuthority,false);assert.equal(r.requiresLockedCheckpointCommit,true);
 assert.equal(f.prior.sequence,8);assert.deepEqual(f.inventory().files,f.before.files);
}));
test('unsigned candidate, modified signature and independently wrong key cannot authorize custody',()=>fixture(f=>{
 assert.equal(f.verify({approval:undefined}).status,'approval_invalid');
 const signature=f.approval.signature;
 const forged=(signature[0]==='A'?'B':'A')+signature.slice(1);
 assert.equal(f.verify({approval:{...f.approval,signature:forged}}).status,'signature_invalid');
 const wrong=crypto.generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'pem'});
 assert.equal(f.verify({publicKeyPem:wrong}).status,'signature_invalid');
 assert.equal(f.verify({publicKeyPem:undefined}).status,'trusted_key_required');
}));
test('signed approval cannot cross store or origin or skip sequence',()=>fixture(f=>{
 assert.equal(f.verify({approval:f.sign({...f.body,storeId:'another-store'})}).status,'scope_mismatch');
 assert.equal(f.verify({approval:f.sign({...f.body,origin:'https://another.invalid/visuals'})}).status,'scope_mismatch');
 assert.equal(f.verify({approval:f.sign({...f.body,sequence:10})}).status,'checkpoint_mismatch');
 assert.equal(f.verify({approval:f.sign({...f.body,previousFingerprint:'0'.repeat(64)})}).status,'checkpoint_mismatch');
}));
test('old approval is rejected against advanced trusted checkpoint; missing trusted prior fails closed',()=>fixture(f=>{
 const accepted=f.verify();
 assert.equal(f.verify({prior:accepted.nextCheckpoint}).status,'checkpoint_mismatch');
 assert.equal(f.verify({prior:undefined}).status,'trusted_checkpoint_required');
 assert.throws(()=>visualWitnessSigningBytes({...f.body,unexpected:true}),/transition_invalid/);
}));
test('valid signature over wrong live fingerprint or later changed asset is insufficient',()=>fixture(f=>{
 const other='a'.repeat(64);
 assert.equal(f.verify({approval:f.sign({...f.body,nextFingerprint:other})}).status,'candidate_mismatch');
 const asset=path.join(f.opts.stateDir,campaign.slug,'poster-feed.svg');
 fs.appendFileSync(asset,'<!-- fixture change -->');
 assert.equal(f.inventory().ok,true);
 assert.equal(f.verify().status,'candidate_mismatch');
 assert.match(fs.readFileSync(asset,'utf8'),/fixture change/);
}));
test('competing owner blocks witness readback and explicit release permits verification',()=>fixture(f=>{
 const s=openVisualRecovery({...f.opts,expectedFingerprint:f.body.nextFingerprint});
 try{
  assert.equal(s.canRecover,true);
  const r=f.verify();assert.equal(r.status,'standby');assert.equal(r.authority,'contended');
 }finally{s.close();}
 assert.equal(f.verify().status,'authorized_candidate_verified');
 assert.deepEqual(f.inventory().files,f.before.files);
}));
