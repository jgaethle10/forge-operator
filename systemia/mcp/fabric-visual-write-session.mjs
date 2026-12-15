// One materialization + independently signed checkpoint advancement per session.
// Trusted in-process caller only. No HTTP exposure, signer, publication or
// automatic recovery of an uncheckpointed candidate. Continuous kernel lock
// spans both operations and the interval while awaiting independent approval.
import {acquireVisualSessionLease} from './fabric-visual-session-lease.mjs';
import {materializeVisualBundle} from './fabric-visual-materialization.mjs';
import {verifyVisualWriteCheckpoint,commitVisualWitnessTransition} from './fabric-visual-witness-transition.mjs';

const reply=(status,extra={})=>Object.freeze({schema:'evercraft.visual-write-session.v1',status,publicationAuthority:false,...extra});
const denied=(status,extra={})=>reply(status,{canWrite:false,...extra,close(){}});

export function openVisualWriteSession({stateDir,origin,storeId,prior,publicKeyPem,checkpointPath,lockOptions={},
 ownerUid=process.getuid(),checkpointOwnerUid=process.getuid()}={}){
 let anchor;
 try{anchor=Object.freeze(structuredClone(prior));}catch{return denied('trusted_checkpoint_required');}
 const sessionLease=acquireVisualSessionLease({stateDir,origin,lockOptions});
 if(!sessionLease.acquired)return denied('standby',{authority:sessionLease.state});
 let retained=false;
 try{
  const binding={stateDir,origin,storeId,prior:anchor,publicKeyPem,checkpointPath,ownerUid,checkpointOwnerUid,sessionLease};
  const preflight=verifyVisualWriteCheckpoint(binding);
  if(preflight.status!=='checkpoint_matched')return denied(preflight.status);
  let phase='ready',candidate=null,busy=false;
  const current=()=>reply(phase,{canWrite:phase==='ready',authority:phase==='closed'?'released':'held',
   priorFingerprint:anchor.fingerprint,candidateFingerprint:candidate?.candidateFingerprint??null,
   requiresReconciliation:phase==='reconciliation_required'});
  const check=(fingerprint=anchor.fingerprint)=>verifyVisualWriteCheckpoint({...binding,expectedFingerprint:fingerprint}).status==='checkpoint_matched';
  const session=Object.freeze({
   status:'admitted',get canWrite(){return phase==='ready'&&!busy;},publicationAuthority:false,
   state:current,
   materialize({kind,input}={}){
    if(busy||phase!=='ready')return reply('operation_not_admitted',{phase});
    // Story identity must not depend on an implicit render-time timestamp.
    if(kind==='story'&&(typeof input?.publishedAt!=='string'||!input.publishedAt.trim()))return reply('story_timestamp_required');
    busy=true;
    try{
     if(!check()){phase='reconciliation_required';return reply(phase);}
     const result=materializeVisualBundle({stateDir,origin,kind,input,expectedFingerprint:anchor.fingerprint,ownerUid,sessionLease});
     if(result.status==='materialized'){
      candidate=Object.freeze({...result});
      phase=check(candidate.candidateFingerprint)?'awaiting_signed_approval':'reconciliation_required';
     }else if(result.status==='committed_needs_reconciliation'||!check())phase='reconciliation_required';
     return reply(phase,{materialization:result});
    }catch{phase='reconciliation_required';return reply(phase);}
    finally{busy=false;}
   },
   commit(approval){
    if(busy||phase!=='awaiting_signed_approval')return reply('operation_not_admitted',{phase});
    let signed;
    try{signed=structuredClone(approval);}catch{return reply('approval_invalid');}
    if(signed?.body?.nextFingerprint!==candidate.candidateFingerprint)return reply('candidate_approval_mismatch');
    busy=true;
    try{
     if(!check(candidate.candidateFingerprint)){phase='reconciliation_required';return reply(phase);}
     const result=commitVisualWitnessTransition({...binding,approval:signed});
     if(result.status==='checkpoint_committed')phase='committed';
     else if(result.status==='checkpoint_commit_uncertain'||!check(candidate.candidateFingerprint))phase='reconciliation_required';
     return reply(phase,{checkpoint:result});
    }catch{phase='reconciliation_required';return reply(phase);}
    finally{busy=false;}
   },
   close(){
    if(busy)throw Error('visual_write_session_busy');
    if(phase==='closed')return;
    sessionLease.close();phase='closed';
   }
  });
  retained=true;return session;
 }catch{return denied('session_open_failed');}
 finally{if(!retained)sessionLease.close();}
}
