// Internal Compute lease lifecycle for a single owner-admitted Census attempt.
// No HTTP registration, scanner invocation, new scheduler, or physical proof.
import {randomBytes} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {CENSUS,isCensusLease} from '../execution-gate/research-census-admission.mjs';
import {EvercraftExecutionGate,requestFingerprint} from '../execution-gate/gate.mjs';
export const CENSUS_PRIVATE_WORKLOAD='systemia.research-census.private.v1';
const hash=x=>typeof x==='string'&&/^sha256:[a-f0-9]{64}$/.test(x);
const keys=['lease_id','request_fingerprint','mission_key','goal_key','work_key','attempt_key','attempt','node','source_sha','root_manifest_sha256'];
const match=(expected,actual)=>Object.entries(expected).every(([k,v])=>actual?.[k]===v);
const fail=()=>{throw Error('census_private_capacity_held');};
// Owner-provisioned private persistent directory. Never erase an uncertain
// marker on startup, even if its PID is gone or its lease time has elapsed.
function createRestartFence(root){
 if(typeof process.getuid!=='function'||typeof root!=='string'||!path.isAbsolute(root))fail();
 const verifyRoot=()=>{
  const s=fs.lstatSync(root);
  if(!s.isDirectory()||s.uid!==process.getuid()||(s.mode&0o077)||fs.realpathSync(root)!==root)fail();
  return s;
 };
 const original=verifyRoot();
 const checkRoot=()=>{const s=verifyRoot();if(s.dev!==original.dev||s.ino!==original.ino)fail();};
 const file=path.join(root,'census-allocation.active.json');
 const syncRoot=()=>{const fd=fs.openSync(root,fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}};
 return {
  claim(entry){
   checkRoot();
   const fd=fs.openSync(file,fs.constants.O_WRONLY|fs.constants.O_CREAT|fs.constants.O_EXCL|fs.constants.O_NOFOLLOW,0o600);
   try{
    const body=JSON.stringify({schema:'evercraft.compute.census-restart-fence.v1',compute_lease_id:entry.id,
     identity:entry.identity,created_at:new Date().toISOString()})+'\n';
    fs.writeFileSync(fd,body,'utf8');fs.fsyncSync(fd);
    const stat=fs.fstatSync(fd);entry.fence={dev:stat.dev,ino:stat.ino,body};
   }finally{fs.closeSync(fd);}
   syncRoot();
  },
  release(entry){
   checkRoot();
   const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
   try{
    const s=fs.fstatSync(fd),f=entry.fence;
    if(!f||!s.isFile()||s.uid!==process.getuid()||s.nlink!==1||(s.mode&0o077)||s.size>8192||
     s.dev!==f.dev||s.ino!==f.ino||fs.readFileSync(fd,'utf8')!==f.body)fail();
    const current=fs.lstatSync(file);
    if(current.dev!==s.dev||current.ino!==s.ino)fail();
    fs.unlinkSync(file);syncRoot();
   }finally{fs.closeSync(fd);}
  }
 };
}
// Read the actual Gate record immediately before invoking the owned worker.
// No authorization flags or receipts supplied by the caller are trusted.
export function createCensusComputeStartVerifier(gate){
 if(!(gate instanceof EvercraftExecutionGate))fail();
 return ({allocation_receipt_ref,...identity})=>{
  try{
   const lease=gate.getLease(identity.lease_id);
   if(!hash(allocation_receipt_ref)||!isCensusLease(lease,{actor:lease?.actor_ref,leaseId:identity.lease_id,fingerprint:identity.request_fingerprint})||
    lease.state!=='started'||!hash(lease.meter_commit_receipt)||!hash(lease.permit_consumption_receipt)||
    lease.start_evidence_ref!==requestFingerprint({request:{...identity,allocation:allocation_receipt_ref}}))return false;
   const auth=gate.passport.authorize({subject_ref:lease.actor_ref,product:CENSUS.product,scope:CENSUS.scope,resource_ref:CENSUS.resource});
   return auth.decision==='allow'&&auth.grant_id===lease.authorization_grant_id;
  }catch{return false;}
 };
}
export function createCensusPrivateLease({leases,nodeId,zeroCost,bindings,isClosing=()=>false,now=Date.now}={}){
 if(bindings==null)return null;
 if(!(leases instanceof Map)||nodeId!=='evercraft-node002-nextgen'||zeroCost!==true||
 ['verifyAdmission','reservePhysical','runPhysical','finalizePhysical','verifyStart'].some(k=>typeof bindings[k]!=='function'))fail();
 const restartFence=createRestartFence(bindings.privateStateDir);
 function entries(){return [...leases.values()].filter(x=>x.workload_class===CENSUS_PRIVATE_WORKLOAD);}
 async function finish(entry,outcome){
  if(entry.finalization)return entry.finalization;
  entry.state='finalizing';
  entry.finalization=(async()=>{
   try{
    const proof=await bindings.finalizePhysical({...entry.identity,compute_lease_id:entry.id,
     allocation_receipt_ref:entry.allocation_ref??null,outcome});
    if(!match({...entry.identity,compute_lease_id:entry.id},proof)||
     proof.allocation_receipt_ref!==(entry.allocation_ref??null)||
     proof.capacity_released!==true||proof.descendant_cleanup_verified!==true||
     !hash(proof.cleanup_receipt_ref)||
     (outcome.state==='completed'&&(proof.verification_receipt_ref!==outcome.receipt_ref||
      proof.cleanup_receipt_ref===outcome.receipt_ref||proof.cleanup_receipt_ref===entry.outputReceipt)))fail();
    restartFence.release(entry);
    leases.delete(entry.id);entry.state='released';return proof;
   }catch{entry.state='held';fail();}
  })();
  return entry.finalization;
 }
 async function reserve(input){
  if(!input||Object.keys(input).length!==keys.length+1||!keys.every(k=>Object.hasOwn(input,k))||
   !isDeepStrictEqual(input.budget,CENSUS.budget)||input.node!==CENSUS.node||input.attempt!==1||
   !/^census_[a-f0-9]{64}$/.test(input.lease_id||'')||input.mission_key!==input.lease_id||
   input.goal_key!==input.lease_id||input.work_key!==CENSUS.capability||
   input.attempt_key!==input.lease_id+':attempt:1'||!hash(input.request_fingerprint)||
   !hash(input.root_manifest_sha256)||!/^[a-f0-9]{40}$/.test(input.source_sha||'')||
   isClosing()||entries().length)fail();
  const identity=Object.freeze(Object.fromEntries(keys.map(k=>[k,input[k]])));
  const id='private_census_'+randomBytes(16).toString('hex');
  // Insert synchronously before any external await. Same Compute lease map,
  // no bearer token or publicly advertised workload. One commissioning slot.
  const entry={id,identity,workload_class:CENSUS_PRIVATE_WORKLOAD,state:'pending',expires_at:Infinity};
  leases.set(id,entry);
  entry.pending=(async()=>{
   let attempted=false;
   try{
    if(await bindings.verifyAdmission({...identity})!==true||isClosing())fail();
    // Persist the inter-process fence before invoking the physical supervisor.
    // If a write is interrupted the marker remains held for owner reconciliation.
    restartFence.claim(entry);
    attempted=true;
    const allocation=await bindings.reservePhysical({...identity,compute_lease_id:id,budget:CENSUS.budget});
    if(hash(allocation?.allocation_receipt_ref))entry.allocation_ref=allocation.allocation_receipt_ref;
    const expires=Date.parse(allocation?.expires_at);
    if(!match({...identity,compute_lease_id:id},allocation)||
     !isDeepStrictEqual(allocation.budget,CENSUS.budget)||!entry.allocation_ref||
     !Number.isFinite(expires)||expires<now()+CENSUS.budget.wall_seconds*1000||
     !['approved','resource_limits_enforced','network_disabled','source_read_only','zero_spend'].every(k=>allocation[k]===true)||
     isClosing())fail();
    entry.expires_at=expires;entry.state='reserved';
    return {...identity,budget:CENSUS.budget,approved:true,resource_limits_enforced:true,
     network_disabled:true,source_read_only:true,zero_spend:true,
     allocation_receipt_ref:entry.allocation_ref,expires_at:allocation.expires_at,
     run:async()=>{
      if(entry.state!=='reserved'||entry.dispatched||isClosing()||
       now()+CENSUS.budget.wall_seconds*1000>entry.expires_at||
       bindings.verifyStart({...identity,allocation_receipt_ref:entry.allocation_ref})!==true)fail();
      // Claim before the first await. A transport error is not proof of no execution.
      entry.dispatched=true;
      const output=await bindings.runPhysical({...identity,compute_lease_id:id,budget:CENSUS.budget,
       allocation_receipt_ref:entry.allocation_ref});
      if(entry.state!=='reserved'||isClosing()||now()>=entry.expires_at||
       !match({...identity,compute_lease_id:id},output)||!hash(output.receipt_ref)||
       !hash(output.output_sha256)||!hash(output.input_manifest_sha256))fail();
      entry.outputReceipt=output.receipt_ref;
      return {...identity,receipt_ref:output.receipt_ref,output_sha256:output.output_sha256,input_manifest_sha256:output.input_manifest_sha256};
     },
     finalize:async outcome=>{
      if(!outcome||!['completed','unknown','not_dispatched'].includes(outcome.state)||
       (outcome.state==='completed'&&(!hash(outcome.receipt_ref)||!entry.outputReceipt)))fail();
      if(entry.state!=='reserved')fail();
      if(now()>=entry.expires_at){await finish(entry,{state:'unknown'});fail();}
      return finish(entry,outcome);
     }};
   }catch{
    if(attempted){try{await finish(entry,{state:'unknown'});}catch{}}
    else leases.delete(id);
    fail();
   }
  })();
  return entry.pending;
 }
 function expire(entry){
  if(entry.workload_class!==CENSUS_PRIVATE_WORKLOAD)return false;
  if(entry.state==='reserved'&&entry.expires_at<=now())void finish(entry,{state:'unknown'}).catch(()=>{});
  return true;
 }
 async function close(){
  await Promise.allSettled(entries().map(e=>e.pending));
  await Promise.allSettled(entries().map(e=>e.state==='reserved'?finish(e,{state:'unknown'}):e.finalization));
  if(entries().length)fail();
 }
 return Object.freeze({reserve,expire,close});
}
