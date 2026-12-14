import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {CENSUS} from '../execution-gate/research-census-admission.mjs';
import {createCensusPrivateLease,CENSUS_PRIVATE_WORKLOAD} from './research-census-private-lease.mjs';
const h=c=>'sha256:'+c.repeat(64);
const id='census_'+'a'.repeat(64);
const input={lease_id:id,request_fingerprint:h('b'),mission_key:id,goal_key:id,work_key:CENSUS.capability,
 attempt_key:id+':attempt:1',attempt:1,node:CENSUS.node,source_sha:'c'.repeat(40),root_manifest_sha256:h('d'),budget:CENSUS.budget};
function fixture(t,{admit=true,cleanup=true,privateStateDir,start=true,runError=false}={}){
 const dir=privateStateDir??fs.mkdtempSync(path.join(os.tmpdir(),'census-restart-fence-'));
 if(!privateStateDir)t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const leases=new Map();let now=1000000,reservations=0,finalizations=0,closing=false,runs=0;
 const binding=createCensusPrivateLease({leases,nodeId:'evercraft-node002-nextgen',zeroCost:true,
  now:()=>now,isClosing:()=>closing,bindings:{privateStateDir:dir,verifyAdmission:async()=>admit,
  reservePhysical:async x=>{reservations++;return {...x,approved:true,resource_limits_enforced:true,
   network_disabled:true,source_read_only:true,zero_spend:true,allocation_receipt_ref:h('1'),
   expires_at:new Date(now+180000).toISOString()};},
  verifyStart:()=>start,
  runPhysical:async x=>{runs++;if(runError)throw Error('fixture unknown worker');return {...x,receipt_ref:h('4'),output_sha256:h('5'),input_manifest_sha256:h('6')};},
  finalizePhysical:async x=>{finalizations++;return {...x,capacity_released:cleanup,
   descendant_cleanup_verified:true,cleanup_receipt_ref:h('2'),verification_receipt_ref:x.outcome.receipt_ref};}}});
 return {leases,binding,dir,advance:()=>now+=180001,shutdown:()=>{closing=true;return binding.close();},
  runs:()=>runs,counts:()=>[reservations,finalizations]};
}
test('default off and exact owned node only',()=>{
 assert.equal(createCensusPrivateLease(),null);
 assert.throws(()=>createCensusPrivateLease({leases:new Map(),nodeId:'other',zeroCost:true,bindings:{}}));
});
test('existing Compute lease map fences simultaneous reservation and releases only on matched proof',async t=>{
 const f=fixture(t);const first=f.binding.reserve(input);
 await assert.rejects(f.binding.reserve(input));
 const allocation=await first;
 const [entry]=f.leases.values();assert.equal(entry.workload_class,CENSUS_PRIVATE_WORKLOAD);
 assert.equal(entry.token_hash,undefined);assert.deepEqual(f.counts(),[1,0]);
 await allocation.run();
 const proof=await allocation.finalize({state:'completed',receipt_ref:h('3')});
 assert.equal(proof.cleanup_receipt_ref,h('2'));assert.equal(f.leases.size,0);
 await assert.rejects(allocation.finalize({state:'completed',receipt_ref:h('3')}));
 assert.deepEqual(f.counts(),[1,1]);
});
test('denied identity and altered budget never reserve',async t=>{
 const f=fixture(t,{admit:false});await assert.rejects(f.binding.reserve(input));
 await assert.rejects(f.binding.reserve({...input,budget:{...CENSUS.budget,max_tasks:99}}));
 assert.deepEqual(f.counts(),[0,0]);assert.equal(f.leases.size,0);
});
test('expiry uses existing monitor callback; failed cleanup quarantines slot without replay',async t=>{
 const f=fixture(t,{cleanup:false});const a=await f.binding.reserve(input);
 f.advance();const [entry]=f.leases.values();assert.equal(f.binding.expire(entry),true);
 await assert.rejects(entry.finalization);assert.equal(entry.state,'held');
 await assert.rejects(a.finalize({state:'completed',receipt_ref:h('3')}));
 await assert.rejects(f.binding.reserve(input));await assert.rejects(f.shutdown());
 assert.deepEqual(f.counts(),[1,1]);assert.equal(f.leases.size,1);
});
test('shutdown finalizes outstanding private lease once',async t=>{
 const f=fixture(t);await f.binding.reserve(input);await f.shutdown();
 assert.equal(f.leases.size,0);assert.deepEqual(f.counts(),[1,1]);
 await assert.rejects(f.binding.reserve(input));
});

test('persistent fence survives runtime replacement and blocks new physical reservation',async t=>{
 const first=fixture(t,{cleanup:false});const a=await first.binding.reserve(input);
 const second=fixture(t,{privateStateDir:first.dir});
 await assert.rejects(second.binding.reserve(input));
 assert.deepEqual(second.counts(),[0,0]);
 await assert.rejects(a.finalize({state:'unknown'}));
 assert.equal(fs.readdirSync(first.dir).length,1);
 await assert.rejects(second.binding.reserve(input));
 assert.deepEqual(second.counts(),[0,0]);
});
test('two Compute instances contend for the same durable slot; verified release frees it',async t=>{
 const a=fixture(t),b=fixture(t,{privateStateDir:a.dir});
 const results=await Promise.allSettled([a.binding.reserve(input),b.binding.reserve(input)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.equal(a.counts()[0]+b.counts()[0],1);
 const allocation=results.find(r=>r.status==='fulfilled').value;await allocation.run();
 await allocation.finalize({state:'completed',receipt_ref:h('3')});
 assert.deepEqual(fs.readdirSync(a.dir),[]);
 const next=await b.binding.reserve(input);await next.finalize({state:'not_dispatched'});
});
test('malformed marker is never removed or interpreted as permission',async t=>{
 const f=fixture(t);const file=path.join(f.dir,'census-allocation.active.json');
 fs.writeFileSync(file,'partial',{mode:0o600});
 await assert.rejects(f.binding.reserve(input));assert.deepEqual(f.counts(),[0,0]);
 assert.equal(fs.readFileSync(file,'utf8'),'partial');
});
test('unsafe private state directory is rejected',t=>{
 const f=fixture(t);fs.chmodSync(f.dir,0o755);
 assert.throws(()=>fixture(t,{privateStateDir:f.dir}));
});

test('worker requires verified Gate start and a live allocation',async t=>{
 const f=fixture(t,{start:false}),a=await f.binding.reserve(input);
 await assert.rejects(a.run());assert.equal(f.runs(),0);
 await assert.rejects(a.finalize({state:'completed',receipt_ref:h('3')}));
 await a.finalize({state:'not_dispatched'});await assert.rejects(a.run());
});
test('worker invocation is single-use even when physical execution outcome is unknown',async t=>{
 const f=fixture(t,{runError:true}),a=await f.binding.reserve(input);
 await assert.rejects(a.run());await assert.rejects(a.run());assert.equal(f.runs(),1);
 await assert.rejects(a.finalize({state:'completed',receipt_ref:h('3')}));
 await a.finalize({state:'unknown'});
});
test('concurrent worker calls invoke only the admitted physical binding once',async t=>{
 const f=fixture(t),a=await f.binding.reserve(input);
 const result=await Promise.allSettled([a.run(),a.run()]);
 assert.equal(result.filter(x=>x.status==='fulfilled').length,1);assert.equal(f.runs(),1);
 await a.finalize({state:'completed',receipt_ref:h('3')});
});
