import test from 'node:test';
import assert from 'node:assert/strict';
import {CENSUS} from '../execution-gate/research-census-admission.mjs';
import {createCensusPrivateLease,CENSUS_PRIVATE_WORKLOAD} from './research-census-private-lease.mjs';
const h=c=>'sha256:'+c.repeat(64);
const id='census_'+'a'.repeat(64);
const input={lease_id:id,request_fingerprint:h('b'),mission_key:id,goal_key:id,work_key:CENSUS.capability,
 attempt_key:id+':attempt:1',attempt:1,node:CENSUS.node,source_sha:'c'.repeat(40),root_manifest_sha256:h('d'),budget:CENSUS.budget};
function fixture({admit=true,cleanup=true}={}){
 const leases=new Map();let now=1000000,reservations=0,finalizations=0,closing=false;
 const binding=createCensusPrivateLease({leases,nodeId:'evercraft-node002-nextgen',zeroCost:true,
  now:()=>now,isClosing:()=>closing,bindings:{verifyAdmission:async()=>admit,
  reservePhysical:async x=>{reservations++;return {...x,approved:true,resource_limits_enforced:true,
   network_disabled:true,source_read_only:true,zero_spend:true,allocation_receipt_ref:h('1'),
   expires_at:new Date(now+180000).toISOString()};},
  finalizePhysical:async x=>{finalizations++;return {...x,capacity_released:cleanup,
   descendant_cleanup_verified:true,cleanup_receipt_ref:h('2'),verification_receipt_ref:x.outcome.receipt_ref};}}});
 return {leases,binding,advance:()=>now+=180001,shutdown:()=>{closing=true;return binding.close();},
  counts:()=>[reservations,finalizations]};
}
test('default off and exact owned node only',()=>{
 assert.equal(createCensusPrivateLease(),null);
 assert.throws(()=>createCensusPrivateLease({leases:new Map(),nodeId:'other',zeroCost:true,bindings:{}}));
});
test('existing Compute lease map fences simultaneous reservation and releases only on matched proof',async()=>{
 const f=fixture();const first=f.binding.reserve(input);
 await assert.rejects(f.binding.reserve(input));
 const allocation=await first;
 const [entry]=f.leases.values();assert.equal(entry.workload_class,CENSUS_PRIVATE_WORKLOAD);
 assert.equal(entry.token_hash,undefined);assert.deepEqual(f.counts(),[1,0]);
 const proof=await allocation.finalize({state:'completed',receipt_ref:h('3')});
 assert.equal(proof.cleanup_receipt_ref,h('2'));assert.equal(f.leases.size,0);
 await assert.rejects(allocation.finalize({state:'completed',receipt_ref:h('3')}));
 assert.deepEqual(f.counts(),[1,1]);
});
test('denied identity and altered budget never reserve',async()=>{
 const f=fixture({admit:false});await assert.rejects(f.binding.reserve(input));
 await assert.rejects(f.binding.reserve({...input,budget:{...CENSUS.budget,max_tasks:99}}));
 assert.deepEqual(f.counts(),[0,0]);assert.equal(f.leases.size,0);
});
test('expiry uses existing monitor callback; failed cleanup quarantines slot without replay',async()=>{
 const f=fixture({cleanup:false});const a=await f.binding.reserve(input);
 f.advance();const [entry]=f.leases.values();assert.equal(f.binding.expire(entry),true);
 await assert.rejects(entry.finalization);assert.equal(entry.state,'held');
 await assert.rejects(a.finalize({state:'completed',receipt_ref:h('3')}));
 await assert.rejects(f.binding.reserve(input));await assert.rejects(f.shutdown());
 assert.deepEqual(f.counts(),[1,1]);assert.equal(f.leases.size,1);
});
test('shutdown finalizes outstanding private lease once',async()=>{
 const f=fixture();await f.binding.reserve(input);await f.shutdown();
 assert.equal(f.leases.size,0);assert.deepEqual(f.counts(),[1,1]);
 await assert.rejects(f.binding.reserve(input));
});
