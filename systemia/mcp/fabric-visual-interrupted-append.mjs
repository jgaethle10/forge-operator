// Explicit recovery of one interrupted append-only Visual transaction.
// A signed next fingerprint alone does not prove preservation of prior bytes.
// Trusted caller supplies the independently retained complete prior file list,
// prior checkpoint and signer key. No rendering, deletion or automatic adoption.
import {acquireVisualSessionLease} from './fabric-visual-session-lease.mjs';
import {inspectVisualCustody} from './fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint} from './fabric-visual-recovery.mjs';
import {verifyVisualWriteCheckpoint,commitVisualWitnessTransition,confirmRenamedVisualCheckpoint} from './fabric-visual-witness-transition.mjs';

const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const slug=v=>/^[a-z0-9-]{1,96}$/.test(v);
const leaf=v=>/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,159}$/.test(v);
const reply=(status,extra={})=>Object.freeze({schema:'evercraft.visual-interrupted-append-reconciliation.v1',status,
 checkpointPersisted:false,storageMutated:false,publicationAuthority:false,...extra});
function validPath(p){
 if(typeof p!=='string')return false;
 if(p==='index.html'||p==='index.json')return true;
 const parts=p.split('/');
 return parts.length===2&&slug(parts[0])&&leaf(parts[1]);
}
function priorMap(files,origin,prior){
 if(!Array.isArray(files)||files.length<2||files.length>4096||!digest(prior?.fingerprint))return null;
 const map=new Map();let bytes=0;
 for(const f of files){
  if(!f||Object.keys(f).length!==3||!validPath(f.path)||!Number.isSafeInteger(f.bytes)||f.bytes<0||
   f.bytes>32*1024*1024||!digest(f.sha256)||map.has(f.path))return null;
  bytes+=f.bytes;if(bytes>512*1024*1024)return null;
  map.set(f.path,f);
 }
 if(!map.has('index.html')||!map.has('index.json'))return null;
 const fingerprint=visualCustodyFingerprint({schema:'evercraft.visual-custody-inventory.v1',ok:true,files,bundles:[]},origin);
 return fingerprint===prior.fingerprint?map:null;
}
function reconcile(options={},confirmOnly=false){
 let prior,priorFiles,approval;
 try{prior=structuredClone(options.prior);priorFiles=structuredClone(options.priorFiles);approval=structuredClone(options.approval);}
 catch{return reply('trusted_prior_inventory_required');}
 const {stateDir,origin,storeId,publicKeyPem,checkpointPath,lockOptions={},ownerUid=process.getuid(),checkpointOwnerUid=process.getuid()}=options;
 let previous;
 try{previous=priorMap(priorFiles,origin,prior);}catch{return reply('trusted_prior_inventory_required');}
 if(!previous)return reply('trusted_prior_inventory_required');
 const sessionLease=acquireVisualSessionLease({stateDir,origin,lockOptions});
 if(!sessionLease.acquired)return reply('standby',{authority:sessionLease.state});
 try{
  const live=inspectVisualCustody({stateDir,origin,ownerUid});
  if(!live.ok)return reply('custody_rejected');
  const current=new Map(live.files.map(f=>[f.path,f]));
  for(const [p,f] of previous){
   const next=current.get(p);
   if(!next||next.bytes!==f.bytes||next.sha256!==f.sha256)return reply('prior_bytes_not_preserved');
  }
  const additions=live.files.filter(f=>!previous.has(f.path));
  if(!additions.length)return reply('no_interrupted_append');
  const roots=new Set(additions.map(f=>f.path.split('/')[0]));
  if(roots.size!==1||additions.some(f=>!f.path.includes('/')))return reply('append_scope_invalid');
  const [newSlug]=roots;
  if([...previous.keys()].some(p=>p.startsWith(newSlug+'/')))return reply('append_scope_invalid');
  const bundle=live.bundles.find(b=>b.slug===newSlug);
  if(!bundle||bundle.files!==additions.length)return reply('append_scope_invalid');
  const fingerprint=visualCustodyFingerprint(live,origin);
  const binding={stateDir,origin,storeId,prior,publicKeyPem,checkpointPath,ownerUid,checkpointOwnerUid,sessionLease};
  if(!confirmOnly){
   const check=verifyVisualWriteCheckpoint({...binding,expectedFingerprint:fingerprint});
   if(check.status!=='checkpoint_matched')return reply(check.status);
  }
  if(approval?.body?.nextFingerprint!==fingerprint)return reply('exact_candidate_approval_required');
  // Both paths revalidate exact signed live bytes under continuous custody.
  // Confirmation is explicit and cannot fall back to a new checkpoint write.
  const committed=confirmOnly?confirmRenamedVisualCheckpoint({...binding,approval}):commitVisualWitnessTransition({...binding,approval});
  if(committed.status!==(confirmOnly?'renamed_checkpoint_confirmed':'checkpoint_committed'))return reply(committed.status,{requiresReconciliation:committed.requiresReconciliation===true});
  return reply(confirmOnly?'interrupted_append_checkpoint_confirmed':'interrupted_append_reconciled',{checkpointPersisted:true,priorBytesPreserved:true,checkpointRewritten:!confirmOnly,
   addedBundleCount:1,addedFileCount:additions.length,nextCheckpoint:committed.nextCheckpoint,
   independentSignatureVerified:true,requiresIndependentSuccessorRetention:true});
 }catch{return reply('reconciliation_failed');}
 finally{sessionLease.close();}
}

export function reconcileInterruptedVisualAppend(options={}){
 return reconcile(options,false);
}
export function confirmInterruptedVisualAppendCheckpoint(options={}){
 return reconcile(options,true);
}
