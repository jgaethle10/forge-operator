import test from 'node:test';
import assert from 'node:assert/strict';
import {observeCensusProbeCgroup} from './research-census-cgroup-observer.mjs';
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
