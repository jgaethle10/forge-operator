// Internal Compute lease lifecycle for a single owner-admitted Census attempt.
// No HTTP registration, scanner invocation, new scheduler, or physical proof.
import {randomBytes} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {CENSUS} from '../execution-gate/research-census-admission.mjs';
export const CENSUS_PRIVATE_WORKLOAD='systemia.research-census.private.v1';
const hash=x=>typeof x==='string'&&/^sha256:[a-f0-9]{64}$/.test(x);
const keys=['lease_id','request_fingerprint','mission_key','goal_key','work_key','attempt_key','attempt','node','source_sha','root_manifest_sha256'];
const match=(expected,actual)=>Object.entries(expected).every(([k,v])=>actual?.[k]===v);
const fail=()=>{throw Error('census_private_capacity_held');};
export function createCensusPrivateLease({leases,nodeId,zeroCost,bindings,isClosing=()=>false,now=Date.now}={}){
 if(bindings==null)return null;
 if(!(leases instanceof Map)||nodeId!=='evercraft-node002-nextgen'||zeroCost!==true||
 ['verifyAdmission','reservePhysical','finalizePhysical'].some(k=>typeof bindings[k]!=='function'))fail();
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
     (outcome.state==='completed'&&proof.verification_receipt_ref!==outcome.receipt_ref))fail();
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
     finalize:async outcome=>{
      if(!outcome||!['completed','unknown','not_dispatched'].includes(outcome.state)||
       (outcome.state==='completed'&&!hash(outcome.receipt_ref)))fail();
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
