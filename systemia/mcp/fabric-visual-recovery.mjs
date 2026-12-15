// Visual Desk restart recovery: exact-byte custody witness + independent lease.
// This does not modify the root, serve files, render, publish or grant external authority.
// The caller must provide an independently retained, trusted inventory fingerprint.
import crypto from 'node:crypto';
import {acquireCommercialWriter} from './commercial-writer-authority.mjs';
import {VISUAL_WRITER_LOCK} from './fabric-visual-writer-admission.mjs';
import {inspectVisualCustody} from './fabric-visual-custody-inventory.mjs';

export function visualCustodyFingerprint(inventory,origin){
 if(inventory?.schema!=='evercraft.visual-custody-inventory.v1'||inventory.ok!==true||
    !Array.isArray(inventory.files)||!Array.isArray(inventory.bundles))throw Error('invalid_custody_inventory');
 const normalizedOrigin=new URL(origin).href.replace(/\/$/,'');
 const files=inventory.files.map(({path,bytes,sha256})=>({path,bytes,sha256})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
 if(files.some(f=>typeof f.path!=='string'||!Number.isSafeInteger(f.bytes)||f.bytes<0||!/^[a-f0-9]{64}$/.test(f.sha256))||
    new Set(files.map(f=>f.path)).size!==files.length)throw Error('invalid_custody_inventory');
 return crypto.createHash('sha256').update(JSON.stringify({schema:'evercraft.visual-custody-witness.v1',origin:normalizedOrigin,files})).digest('hex');
}

const held=(admission,authority,extra={})=>Object.freeze({admission,authority,canRecover:false,storageMutated:false,publicationAuthority:false,close(){},...extra});

export function openVisualRecovery({stateDir,origin,expectedFingerprint,lockOptions={},ownerUid=process.getuid()}={}){
 if(typeof expectedFingerprint!=='string'||!/^[a-f0-9]{64}$/.test(expectedFingerprint))return held('witness_required','not_requested');
 const lease=acquireCommercialWriter({lockPath:VISUAL_WRITER_LOCK,...lockOptions});
 if(!lease.acquired)return held('standby',lease.state);
 let retained=false;
 try{
  const inventory=inspectVisualCustody({stateDir,origin,ownerUid});
  if(!inventory.ok)return held('custody_rejected','released',{issues:[...inventory.issues]});
  if(!inventory.bundles.length)return held('empty_root','released');
  const fingerprint=visualCustodyFingerprint(inventory,origin);
  if(fingerprint!==expectedFingerprint)return held('witness_mismatch','released');
  const stories=inventory.indexEntries.slice().sort((a,b)=>String(b.publishedAt||'').localeCompare(String(a.publishedAt||''))||a.slug.localeCompare(b.slug));
  const index={schema:'evercraft.fabric.visual-desk-index.v1',origin:new URL(origin).href.replace(/\/$/,''),count:stories.length,stories};
  let closed=false;
  const session=Object.freeze({admission:'recovered_readonly',authority:'held',canRecover:true,storageMutated:false,publicationAuthority:false,
   fingerprint,bundleCount:stories.length,
   readIndex(){
    if(closed)throw Error('visual_recovery_closed');
    return structuredClone(index);
   },
   close(){if(!closed){closed=true;lease.release();}}
  });
  retained=true;return session;
 }catch{return held('recovery_failed','released');}
 finally{if(!retained)lease.release();}
}
