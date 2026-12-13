import test from 'node:test';
import assert from 'node:assert/strict';
import {observeCensusProbeCgroup,observeCensusAllocationCgroup,observeCensusAllocationCleanup} from './research-census-cgroup-observer.mjs';
const unit='evercraft-census-probe-'+ 'a'.repeat(32)+'.service';
const group='/user.slice/user-1000.slice/user@1000.service/app.slice/'+unit;
const leaf='/sys/fs/cgroup'+group;
function fixture(){
 const pid=987654,s={Id:unit,LoadState:'loaded',ActiveState:'active',MainPID:String(pid),ControlGroup:group,InvocationID:'b'.repeat(32)};
 const f=new Map([['/proc/'+pid+'/stat',pid+' (probe) '+['S',...Array(18).fill('0'),'123456'].join(' ')],
 ['/proc/'+pid+'/cgroup','0::'+group+'\n'],[leaf+'/memory.max','536870912\n'],[leaf+'/pids.max','32\n'],[leaf+'/cpu.max','75000 100000\n'],[leaf+'/cgroup.events','populated 1\nfrozen 0\n']]);
 const read=p=>{if(!f.has(p))throw Error('missing');return f.get(p)};
 return {s,f,read,show:()=>({...s}),unit};
}
test('independent observer verifies exact active service and kernel controls only',()=>{
 const r=observeCensusProbeCgroup(fixture());assert.equal(r.status,'probe_cgroup_observed');
 assert.equal(r.allocation_reserved,false);assert.equal(r.execution_authorized,false);assert.equal(r.descendant_cleanup_verified,false);
});
test('reject unbounded, expanded or missing controllers',()=>{
 for(const [key,value] of [['memory.max','max'],['memory.max','1073741824'],['pids.max','64'],['cpu.max','100000 100000'],['cpu.max','max 100000'],['cgroup.events','populated 0']]){
  const f=fixture();f.f.set(leaf+'/'+key,value);assert.equal(observeCensusProbeCgroup(f).status,'held');
 }
 const f=fixture();f.f.delete(leaf+'/memory.max');assert.equal(observeCensusProbeCgroup(f).status,'held');
});
test('reject incorrect unit leaf, process membership and inactive service',()=>{
 for(const mutate of [f=>f.s.ControlGroup=group+'/other',f=>f.f.set('/proc/987654/cgroup','0::/other'),f=>f.s.ActiveState='inactive',f=>f.s.ControlGroup='/../'+unit]){
  const f=fixture();mutate(f);assert.equal(observeCensusProbeCgroup(f).status,'held');
 }
});
test('reject invocation or process identity change across observation',()=>{
 const f=fixture();let i=0;assert.equal(observeCensusProbeCgroup({...f,show:()=>({...f.s,InvocationID:++i===1?'b'.repeat(32):'c'.repeat(32)})}).status,'held');
 const g=fixture();let n=0;assert.equal(observeCensusProbeCgroup({...g,read:p=>p.endsWith('/stat')&&++n===2?g.read(p).replace('123456','123457'):g.read(p)}).status,'held');
});

function allocationFixture(){
 const computeLeaseId='private_census_'+'a'.repeat(32),u='evercraft-census-attempt-'+'a'.repeat(32)+'.service';
 const g='/user.slice/user-1000.slice/user@1000.service/app.slice/'+u,l='/sys/fs/cgroup'+g,pid=987654;
 const s={Id:u,LoadState:'loaded',ActiveState:'active',MainPID:String(pid),ControlGroup:g,InvocationID:'b'.repeat(32),
  KillMode:'control-group',Delegate:'no',NoNewPrivileges:'yes'};
 const f=new Map([['/proc/sys/kernel/random/boot_id','12345678-1234-1234-1234-123456789abc'],
  ['/proc/'+pid+'/stat',pid+' (attempt) '+['S',...Array(18).fill('0'),'123456'].join(' ')],
  ['/proc/'+pid+'/cgroup','0::'+g],[l+'/memory.max','536870912'],[l+'/pids.max','32'],[l+'/cpu.max','75000 100000'],
  [l+'/cgroup.events','populated 1\nfrozen 0']]);
 let inode=123n,missing=false;
 return {computeLeaseId,s,f,leaf:l,read:p=>{if(!f.has(p))throw Error('missing');return f.get(p);},show:()=>({...s}),
  stat:p=>{assert.equal(p,l);if(missing)throw Object.assign(Error('missing'),{code:'ENOENT'});
   return {dev:1n,ino:inode,isDirectory:()=>true,isSymbolicLink:()=>false};},
  stopped:()=>{s.ActiveState='inactive';s.MainPID='0';s.InvocationID='';s.ControlGroup='';f.set(l+'/cgroup.events','populated 0');},
  replaceLeaf:()=>{inode++;},removeLeaf:()=>{missing=true;}};
}
test('attempt observation binds exact private lease, invocation, boot and kernel leaf',()=>{
 const f=allocationFixture(),p=observeCensusAllocationCgroup(f);
 assert.equal(p.status,'allocation_cgroup_observed');assert.equal(p.capacity_reserved,false);
 assert.equal(p.observation.compute_lease_id,f.computeLeaseId);assert.match(p.observation_ref,/^sha256:[a-f0-9]{64}$/);
 for(const [k,v] of [['KillMode','process'],['Delegate','yes'],['NoNewPrivileges','no']]){
  const g=allocationFixture();g.s[k]=v;assert.equal(observeCensusAllocationCgroup(g).status,'held');
 }
});
test('cleanup requires stable stopped invocation and empty or collected exact cgroup',()=>{
 for(const removed of [false,true]){
  const f=allocationFixture(),prior=observeCensusAllocationCgroup(f);
  assert.equal(observeCensusAllocationCleanup({...f,prior}).status,'held');
  f.stopped();if(removed)f.removeLeaf();
  const result=observeCensusAllocationCleanup({...f,prior});
  assert.equal(result.status,'allocation_cgroup_empty_observed');
  assert.equal(result.observation.leaf_state,removed?'absent':'empty');
  assert.equal(result.capacity_released,false);assert.equal(result.descendant_escape_excluded,false);
 }
});
test('cleanup refuses remaining descendants, replacement inode, reboot and invocation mismatch',()=>{
 for(const change of [f=>f.f.set(f.leaf+'/cgroup.events','populated 1'),f=>f.replaceLeaf(),
  f=>f.f.set('/proc/sys/kernel/random/boot_id','87654321-1234-1234-1234-123456789abc'),f=>f.s.InvocationID='c'.repeat(32)]){
  const f=allocationFixture(),prior=observeCensusAllocationCgroup(f);f.stopped();change(f);
  assert.equal(observeCensusAllocationCleanup({...f,prior}).status,'held');
 }
});
test('cleanup rejects changed evidence and inconsistent manager observations',()=>{
 const f=allocationFixture(),prior=observeCensusAllocationCgroup(f);f.stopped();
 assert.equal(observeCensusAllocationCleanup({...f,prior:{...prior,observation:{...prior.observation,pid:1}}}).status,'held');
 let calls=0;
 assert.equal(observeCensusAllocationCleanup({...f,prior,show:()=>({...f.s,ActiveState:++calls===1?'inactive':'active'})}).status,'held');
});
