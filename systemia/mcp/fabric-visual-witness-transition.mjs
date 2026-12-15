// Verify an independently signed custody transition against a trusted checkpoint.
// No signing key, automatic adoption or publication authority.
// Trusted callers must supply the store binding, prior checkpoint and public key
// independently of the mutable visual store. Recheck under lock before persistence.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {acquireVisualOperationLease} from './fabric-visual-session-lease.mjs';
import {inspectVisualCustody} from './fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint} from './fabric-visual-recovery.mjs';

const SCHEMA='evercraft.visual-witness-transition.v1';
const fields=['schema','storeId','origin','sequence','previousFingerprint','nextFingerprint'];
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const store=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9._-]{0,127}$/.test(v);
const seq=v=>Number.isSafeInteger(v)&&v>=0;
function canonicalOrigin(v){
 if(typeof v!=='string'||v.length>2048)throw Error('origin_invalid');
 const u=new URL(v);
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!u.pathname.endsWith('/visuals')||u.href!==v)throw Error('origin_invalid');
 return u.href;
}
export function visualWitnessSigningBytes(body){
 if(!body||typeof body!=='object'||Array.isArray(body)||
    Object.keys(body).length!==fields.length||fields.some(k=>!Object.hasOwn(body,k))||
    body.schema!==SCHEMA||!store(body.storeId)||!seq(body.sequence)||body.sequence===0||
    !digest(body.previousFingerprint)||!digest(body.nextFingerprint)||body.previousFingerprint===body.nextFingerprint)throw Error('transition_invalid');
 canonicalOrigin(body.origin);
 return Buffer.from(JSON.stringify(fields.map(k=>body[k])),'utf8');
}
const reply=(status,extra={})=>Object.freeze({schema:'evercraft.visual-witness-verification.v1',status,
 checkpointPersisted:false,storageMutated:false,publicationAuthority:false,...extra});

function validateApproval({origin,storeId,prior,publicKeyPem,approval}){
 let body;
 try{
  canonicalOrigin(origin);
  if(!store(storeId)||!prior||prior.storeId!==storeId||prior.origin!==origin||
     !seq(prior.sequence)||prior.sequence===Number.MAX_SAFE_INTEGER||!digest(prior.fingerprint))return reply('trusted_checkpoint_required');
  if(typeof publicKeyPem!=='string'||publicKeyPem.length>4096||!publicKeyPem.startsWith('-----BEGIN PUBLIC KEY-----'))return reply('trusted_key_required');
  const key=crypto.createPublicKey(publicKeyPem);
  if(key.asymmetricKeyType!=='ed25519')return reply('trusted_key_required');
  if(!approval||typeof approval!=='object'||Object.keys(approval).length!==2||
     !Object.hasOwn(approval,'body')||!Object.hasOwn(approval,'signature'))return reply('approval_invalid');
  body=approval.body;
  const bytes=visualWitnessSigningBytes(body);
  if(body.storeId!==storeId||body.origin!==origin)return reply('scope_mismatch');
  if(body.sequence!==prior.sequence+1||body.previousFingerprint!==prior.fingerprint)return reply('checkpoint_mismatch');
  if(typeof approval.signature!=='string'||!/^[A-Za-z0-9+/]{86}==$/.test(approval.signature))return reply('signature_invalid');
  const signature=Buffer.from(approval.signature,'base64');
  if(signature.length!==64||signature.toString('base64')!==approval.signature||
     !crypto.verify(null,bytes,key,signature))return reply('signature_invalid');
 }catch{return reply('approval_invalid');}
 return {body};
}
function verifyLive({stateDir,origin,storeId,ownerUid},body){
 try{
  const inventory=inspectVisualCustody({stateDir,origin,ownerUid});
  if(!inventory.ok||!inventory.bundles.length)return reply('custody_rejected');
  if(visualCustodyFingerprint(inventory,origin)!==body.nextFingerprint)return reply('candidate_mismatch');
  // Verification is a point-in-time receipt, not a durable compare-and-swap.
  return reply('authorized_candidate_verified',{
   nextCheckpoint:Object.freeze({storeId,origin,sequence:body.sequence,fingerprint:body.nextFingerprint}),
   signatureVerified:true,liveCustodyMatched:true,requiresLockedCheckpointCommit:true
  });
 }catch{return reply('custody_rejected');}
}

export function verifyVisualWitnessTransition(options={}){
 const validated=validateApproval(options);
 if(!validated.body)return validated;
 const lease=acquireVisualOperationLease(options);
 if(!lease.acquired)return reply('standby',{authority:lease.state});
 try{return verifyLive({...options,ownerUid:options.ownerUid??process.getuid()},validated.body);}
 finally{lease.release();}
}

// The checkpoint is externally provisioned, outside the visual root. The
// independent expected prior is required even if the local checkpoint exists.
// This protects against stale callers and mismatched local state, not rollback
// of both the external anchor and local checkpoint together.
const checkpointKeys=['storeId','origin','sequence','fingerprint'];
function checkpointEqual(a,b){
 return a&&b&&Object.keys(a).length===checkpointKeys.length&&checkpointKeys.every(k=>Object.hasOwn(a,k)&&a[k]===b[k]);
}
function checkpointRead(file,stateDir,uid){
 const parent=path.dirname(file);
 const visual=fs.realpathSync(stateDir);
 if(typeof file!=='string'||!path.isAbsolute(file)||path.resolve(file)!==file||
    fs.realpathSync(file)!==file||fs.realpathSync(parent)!==parent||
    parent===visual||parent.startsWith(visual+path.sep)||visual.startsWith(parent+path.sep))throw Error('checkpoint_unsafe');
 const dir=fs.lstatSync(parent),st=fs.lstatSync(file);
 if(!dir.isDirectory()||dir.uid!==uid||(dir.mode&0o7777)!==0o700||
    !st.isFile()||st.uid!==uid||st.nlink!==1||(st.mode&0o7777)!==0o600||st.size>4096)throw Error('checkpoint_unsafe');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const before=fs.fstatSync(fd);
  if(before.dev!==st.dev||before.ino!==st.ino||before.size!==st.size||
    before.uid!==uid||before.nlink!==1||(before.mode&0o7777)!==0o600||!before.isFile())throw Error('checkpoint_changed');
  const data=fs.readFileSync(fd);
  const after=fs.fstatSync(fd);
  if(data.length!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||after.ctimeMs!==before.ctimeMs)throw Error('checkpoint_changed');
  return {value:JSON.parse(data.toString('utf8')),stat:before};
 }finally{fs.closeSync(fd);}
}

export function commitVisualWitnessTransition(options={}){
 const {checkpointPath,stateDir,origin,storeId,prior,publicKeyPem,approval,lockOptions={},sessionLease,ownerUid=process.getuid(),checkpointOwnerUid=process.getuid()}=options;
 const validated=validateApproval({origin,storeId,prior,publicKeyPem,approval});
 if(!validated.body)return validated;
 const lease=acquireVisualOperationLease({stateDir,origin,lockOptions,sessionLease});
 if(!lease.acquired)return reply('standby',{authority:lease.state});
 let temp,renamed=false;
 try{
  const old=checkpointRead(checkpointPath,stateDir,checkpointOwnerUid);
  if(!checkpointEqual(old.value,prior))return reply('durable_checkpoint_mismatch');
  const live=verifyLive({stateDir,origin,storeId,ownerUid},validated.body);
  if(live.status!=='authorized_candidate_verified')return live;
  const parent=path.dirname(checkpointPath);
  const candidate=path.join(parent,'.visual-checkpoint-'+crypto.randomBytes(16).toString('hex'));
  const fd=fs.openSync(candidate,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW,0o600);
  temp=candidate;
  try{
   fs.fchmodSync(fd,0o600);
   if(fs.fstatSync(fd).uid!==checkpointOwnerUid)throw Error('checkpoint_owner_mismatch');
   fs.writeFileSync(fd,JSON.stringify(live.nextCheckpoint)+'\n');
   fs.fsyncSync(fd);
  }finally{fs.closeSync(fd);}
  const current=checkpointRead(checkpointPath,stateDir,checkpointOwnerUid);
  if(!checkpointEqual(current.value,prior)||current.stat.ino!==old.stat.ino||current.stat.dev!==old.stat.dev)return reply('durable_checkpoint_mismatch');
  const recheck=verifyLive({stateDir,origin,storeId,ownerUid},validated.body);
  if(recheck.status!=='authorized_candidate_verified')return recheck;
  fs.renameSync(temp,checkpointPath);renamed=true;temp=undefined;
  const dirFd=fs.openSync(parent,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);
  try{fs.fsyncSync(dirFd);}finally{fs.closeSync(dirFd);}
  const confirmed=checkpointRead(checkpointPath,stateDir,checkpointOwnerUid);
  if(!checkpointEqual(confirmed.value,live.nextCheckpoint))return reply('checkpoint_commit_uncertain',{requiresReconciliation:true});
  return reply('checkpoint_committed',{checkpointPersisted:true,nextCheckpoint:live.nextCheckpoint,
   signatureVerified:true,liveCustodyMatched:true,requiresLockedCheckpointCommit:false});
 }catch{return reply(renamed?'checkpoint_commit_uncertain':'checkpoint_commit_failed',renamed?{requiresReconciliation:true}:{});}
 finally{try{if(temp)fs.unlinkSync(temp);}finally{lease.release();}}
}

// Check both the independently retained checkpoint and local checkpoint under
// the same scoped lease as the upcoming write. This does not authorize a write.
export function verifyVisualWriteCheckpoint({stateDir,origin,storeId,prior,publicKeyPem,checkpointPath,
 lockOptions={},sessionLease,ownerUid=process.getuid(),checkpointOwnerUid=process.getuid(),expectedFingerprint=prior?.fingerprint}={}){
 try{
  canonicalOrigin(origin);
  if(!store(storeId)||!prior||prior.storeId!==storeId||prior.origin!==origin||
     !seq(prior.sequence)||prior.sequence===Number.MAX_SAFE_INTEGER||!digest(prior.fingerprint)||!digest(expectedFingerprint))return reply('trusted_checkpoint_required');
  if(typeof publicKeyPem!=='string'||publicKeyPem.length>4096||!publicKeyPem.startsWith('-----BEGIN PUBLIC KEY-----')||
    crypto.createPublicKey(publicKeyPem).asymmetricKeyType!=='ed25519')return reply('trusted_key_required');
 }catch{return reply('trust_invalid');}
 const lease=acquireVisualOperationLease({stateDir,origin,lockOptions,sessionLease});
 if(!lease.acquired)return reply('standby',{authority:lease.state});
 try{
  const current=checkpointRead(checkpointPath,stateDir,checkpointOwnerUid);
  if(!checkpointEqual(current.value,prior))return reply('durable_checkpoint_mismatch');
  const inventory=inspectVisualCustody({stateDir,origin,ownerUid});
  if(!inventory.ok)return reply('custody_rejected');
  if(!inventory.files.some(f=>f.path==='index.html')||!inventory.files.some(f=>f.path==='index.json'))return reply('root_not_initialized');
  if(visualCustodyFingerprint(inventory,origin)!==expectedFingerprint)return reply('candidate_mismatch');
  return reply('checkpoint_matched');
 }catch{return reply('checkpoint_read_failed');}
 finally{lease.release();}
}

// Explicitly confirm an already-renamed signed checkpoint after uncertainty.
// Never replaces, creates or rolls back a checkpoint. The caller must retain
// the original trusted prior and signed approval outside the mutable store.
export function confirmRenamedVisualCheckpoint(options={}){
 const {checkpointPath,stateDir,origin,storeId,prior,publicKeyPem,approval,lockOptions={},sessionLease,ownerUid=process.getuid(),checkpointOwnerUid=process.getuid()}=options;
 const validated=validateApproval({origin,storeId,prior,publicKeyPem,approval});
 if(!validated.body)return validated;
 const lease=acquireVisualOperationLease({stateDir,origin,lockOptions,sessionLease});
 if(!lease.acquired)return reply('standby',{authority:lease.state});
 try{
  const live=verifyLive({stateDir,origin,storeId,ownerUid},validated.body);
  if(live.status!=='authorized_candidate_verified')return live;
  const old=checkpointRead(checkpointPath,stateDir,checkpointOwnerUid);
  if(!checkpointEqual(old.value,live.nextCheckpoint))return reply('renamed_checkpoint_mismatch');
  const sameFile=st=>st.dev===old.stat.dev&&st.ino===old.stat.ino&&st.size===old.stat.size&&st.uid===old.stat.uid&&st.nlink===1&&st.isFile()&&(st.mode&0o7777)===0o600&&st.mtimeMs===old.stat.mtimeMs&&st.ctimeMs===old.stat.ctimeMs;
  const parent=path.dirname(checkpointPath);
  const dir=fs.lstatSync(parent);
  const dirFd=fs.openSync(parent,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);
  try{
   const pinned=fs.fstatSync(dirFd);
   if(pinned.dev!==dir.dev||pinned.ino!==dir.ino||pinned.uid!==checkpointOwnerUid||(pinned.mode&0o7777)!==0o700)return reply('checkpoint_confirmation_uncertain',{requiresReconciliation:true});
   const fd=fs.openSync(checkpointPath,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
   try{
    if(!sameFile(fs.fstatSync(fd)))return reply('checkpoint_confirmation_uncertain',{requiresReconciliation:true});
    fs.fsyncSync(fd);
    if(!sameFile(fs.fstatSync(fd)))return reply('checkpoint_confirmation_uncertain',{requiresReconciliation:true});
   }finally{fs.closeSync(fd);}
   fs.fsyncSync(dirFd);
   const currentDir=fs.lstatSync(parent);
   if(currentDir.dev!==pinned.dev||currentDir.ino!==pinned.ino||currentDir.uid!==checkpointOwnerUid||(currentDir.mode&0o7777)!==0o700)return reply('checkpoint_confirmation_uncertain',{requiresReconciliation:true});
   const confirmed=checkpointRead(checkpointPath,stateDir,checkpointOwnerUid);
   if(!sameFile(confirmed.stat)||!checkpointEqual(confirmed.value,live.nextCheckpoint))return reply('checkpoint_confirmation_uncertain',{requiresReconciliation:true});
   const recheck=verifyLive({stateDir,origin,storeId,ownerUid},validated.body);
   if(recheck.status!=='authorized_candidate_verified')return reply('checkpoint_confirmation_uncertain',{requiresReconciliation:true});
   return reply('renamed_checkpoint_confirmed',{checkpointPersisted:true,nextCheckpoint:live.nextCheckpoint,
    signatureVerified:true,liveCustodyMatched:true,checkpointRewritten:false,requiresLockedCheckpointCommit:false});
  }finally{fs.closeSync(dirFd);}
 }catch{return reply('checkpoint_confirmation_uncertain',{requiresReconciliation:true});}
 finally{lease.release();}
}
