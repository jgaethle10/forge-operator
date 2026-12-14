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
 const g='/user.slice/user-1000.slice/user@1000.service/app.slice/'+u,l='/sys/fs/cgroup'+g,pid=987654,child=987655;
 const s={Id:u,LoadState:'loaded',ActiveState:'active',MainPID:String(pid),ControlGroup:g,InvocationID:'b'.repeat(32),
  KillMode:'control-group',Delegate:'no',NoNewPrivileges:'yes',PrivateNetwork:'yes',
  ProtectSystem:'strict',ProtectHome:'read-only',RestrictAddressFamilies:'none',
  ReadOnlyPaths:'/sys/fs/cgroup',SystemCallArchitectures:'native',SystemCallFilter:'~@network-io @mount io_uring_setup',
  RestrictNamespaces:'yes',PrivateMounts:'yes',StandardInput:'null',StandardOutput:'null',StandardError:'null'};
 const f=new Map([['/proc/sys/kernel/random/boot_id','12345678-1234-1234-1234-123456789abc'],
  ['/proc/'+pid+'/stat',pid+' (attempt) '+['S',...Array(18).fill('0'),'123456'].join(' ')],
  ['/proc/'+pid+'/status','NoNewPrivs:\t1\nSeccomp:\t2\nCapEff:\t0000000000000000\nCapPrm:\t0000000000000000\nCapAmb:\t0000000000000000\n'],
  ['/proc/'+child+'/status','NoNewPrivs:\t1\nSeccomp:\t2\nCapEff:\t0000000000000000\nCapPrm:\t0000000000000000\nCapAmb:\t0000000000000000\n'],
  ['/proc/'+child+'/stat',child+' (sleep) '+['S',...Array(18).fill('0'),'123457'].join(' ')],
  ['/proc/'+pid+'/cgroup','0::'+g],['/proc/'+child+'/cgroup','0::'+g],[l+'/cgroup.procs',pid+'\n'+child+'\n'],['/proc/'+pid+'/status',
  'Name:\tattempt\nNoNewPrivs:\t1\nSeccomp:\t2\nCapEff:\t0000000000000000\nCapPrm:\t0000000000000000\nCapAmb:\t0000000000000000\n'],
  ['/proc/'+pid+'/net/dev','Inter-| Receive | Transmit\n face |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed\n    lo: 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0\n'],
  ['/proc/'+pid+'/net/route','Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\tMTU\tWindow\tIRTT\n'],
  ['/proc/'+pid+'/net/ipv6_route',''],['/proc/'+pid+'/mountinfo',
  '1 0 0:1 / / ro,relatime - ext4 /dev/root ro\n2 1 0:2 / /sys/fs/cgroup ro,relatime - cgroup2 cgroup rw\n3 1 0:3 / /tmp/evercraft-source ro,relatime - tmpfs tmpfs ro\n'],
  [l+'/memory.max','536870912'],[l+'/pids.max','32'],[l+'/cpu.max','75000 100000'],
  [l+'/cgroup.events','populated 1\nfrozen 0']]);
 let inode=123n,missing=false;
 return {computeLeaseId,s,f,leaf:l,read:p=>{if(!f.has(p))throw Error('missing');return f.get(p);},show:()=>({...s}),
  nsStat:p=>({dev:1n,ino:p==='/proc/self/ns/net'?1n:p==='/proc/self/ns/mnt'?2n:p.endsWith('/ns/net')?3n:4n}),
  stat:p=>{assert.equal(p,l);if(missing)throw Object.assign(Error('missing'),{code:'ENOENT'});
   return {dev:1n,ino:inode,isDirectory:()=>true,isSymbolicLink:()=>false};},
  stopped:()=>{s.ActiveState='inactive';s.MainPID='0';s.InvocationID='';s.ControlGroup='';f.set(l+'/cgroup.events','populated 0');
   f.set(l+'/cgroup.procs','');f.set('/proc/'+pid+'/stat',pid+' (attempt) '+['Z',...Array(18).fill('0'),'123456'].join(' '));
   f.set('/proc/'+child+'/stat',child+' (sleep) '+['Z',...Array(18).fill('0'),'123457'].join(' '));},
  replaceLeaf:()=>{inode++;},removeLeaf:()=>{missing=true;}};
}
test('attempt observation binds exact private lease, invocation, boot and kernel leaf',()=>{
 const f=allocationFixture(),p=observeCensusAllocationCgroup({...f,sourceRoot:'/tmp/evercraft-source'});
 assert.equal(p.status,'allocation_cgroup_observed');assert.equal(p.capacity_reserved,false);
 assert.equal(p.observation.compute_lease_id,f.computeLeaseId);assert.match(p.observation_ref,/^sha256:[a-f0-9]{64}$/);
 for(const [k,v] of [['KillMode','process'],['Delegate','yes'],['NoNewPrivileges','no'],['PrivateNetwork','no'],
  ['ProtectSystem','full'],['ProtectHome','yes'],['RestrictAddressFamilies','AF_UNIX AF_INET'],
  ['RestrictAddressFamilies','AF_UNIX'],['SystemCallArchitectures','x86'],['SystemCallFilter','~@network-io'],['SystemCallFilter','@network-io @mount io_uring_setup'],
  ['ReadOnlyPaths','/tmp/evercraft-source'],['RestrictNamespaces','no'],['PrivateMounts','no'],['StandardOutput','journal']]){
  const g=allocationFixture();g.s[k]=v;assert.equal(observeCensusAllocationCgroup({...g,sourceRoot:'/tmp/evercraft-source'}).status,'held');
 }
});
test('network and cgroup escape controls reject host routes, extra interfaces, writable cgroups and missing seccomp',()=>{
 const cases=[
  f=>f.f.set('/proc/987654/net/dev',f.f.get('/proc/987654/net/dev')+' eth0: 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0\n'),
  f=>f.f.set('/proc/987654/net/route',f.f.get('/proc/987654/net/route')+'eth0\t00000000\t00000000\t0001\t0\t0\t0\t00000000\t0\t0\t0\n'),
  f=>f.f.set('/proc/987654/net/ipv6_route','00000000000000000000000000000000 00 00000000000000000000000000000000 00 00000000000000000000000000000000 00000001 00000000 00000000 00000001 eth0\n'),
  f=>f.f.set('/proc/987654/mountinfo',f.f.get('/proc/987654/mountinfo').replace('/sys/fs/cgroup ro,relatime','/sys/fs/cgroup rw,relatime')),
  f=>f.f.set('/proc/987654/status',f.f.get('/proc/987654/status').replace('CapEff:\t0000000000000000','CapEff:\t0000000000000001')),
  f=>f.f.set('/proc/987654/status',f.f.get('/proc/987654/status').replace('Seccomp:\t2','Seccomp:\t0')),
  f=>f.f.set('/proc/987655/status',f.f.get('/proc/987655/status').replace('NoNewPrivs:\t1','NoNewPrivs:\t0'))
 ];
 for(const mutate of cases){const f=allocationFixture();mutate(f);assert.equal(observeCensusAllocationCgroup({...f,sourceRoot:'/tmp/evercraft-source'}).status,'held');}
});
test('allocation observer rejects a child outside the main network namespace',()=>{
 const f=allocationFixture();
 const result=observeCensusAllocationCgroup({...f,sourceRoot:'/tmp/evercraft-source',nsStat:p=>{
  if(p==='/proc/self/ns/net')return {dev:1n,ino:1n};
  if(p==='/proc/self/ns/mnt')return {dev:1n,ino:2n};
  if(p==='/proc/987655/ns/net')return {dev:1n,ino:5n};
  return {dev:1n,ino:p.endsWith('/ns/net')?3n:4n};
 }});
 assert.equal(result.status,'held');
});
test('allocation observer requires a live second process in the exact cgroup',()=>{
 const single=allocationFixture();single.f.set(single.leaf+'/cgroup.procs','987654\n');
 assert.equal(observeCensusAllocationCgroup({...single,sourceRoot:'/tmp/evercraft-source'}).status,'held');
 const escaped=allocationFixture();escaped.f.set('/proc/987655/cgroup','0::/other');
 assert.equal(observeCensusAllocationCgroup({...escaped,sourceRoot:'/tmp/evercraft-source'}).status,'held');
});
test('cleanup requires stable stopped invocation and empty or collected exact cgroup',()=>{
 for(const removed of [false,true]){
  const f=allocationFixture(),prior=observeCensusAllocationCgroup({...f,sourceRoot:'/tmp/evercraft-source'});
  assert.equal(observeCensusAllocationCleanup({...f,prior}).status,'held');
  f.stopped();if(removed)f.removeLeaf();
  const result=observeCensusAllocationCleanup({...f,prior});
  assert.equal(result.status,'allocation_cgroup_empty_observed');
  assert.equal(result.observation.leaf_state,removed?'absent':'empty');
  assert.equal(result.capacity_released,false);assert.equal(result.descendant_escape_excluded,true);
   assert.equal(result.descendant_escape_controls_verified,true);
   assert.equal(result.processes_gone,true);
   assert.equal(result.observation.observed_process_count,2);
 }
});
test('cleanup refuses remaining descendants, replacement inode, reboot and invocation mismatch',()=>{
 for(const change of [f=>f.f.set(f.leaf+'/cgroup.events','populated 1'),f=>f.replaceLeaf(),
  f=>f.f.set('/proc/sys/kernel/random/boot_id','87654321-1234-1234-1234-123456789abc'),f=>f.s.InvocationID='c'.repeat(32),
  f=>f.f.set('/proc/987655/stat','987655 (sleep) '+['S',...Array(18).fill('0'),'123457'].join(' '))]){
  const f=allocationFixture(),prior=observeCensusAllocationCgroup({...f,sourceRoot:'/tmp/evercraft-source'});f.stopped();change(f);
  assert.equal(observeCensusAllocationCleanup({...f,prior}).status,'held');
 }
});
test('cleanup rejects changed evidence and inconsistent manager observations',()=>{
 const f=allocationFixture(),prior=observeCensusAllocationCgroup({...f,sourceRoot:'/tmp/evercraft-source'});f.stopped();
 assert.equal(observeCensusAllocationCleanup({...f,prior:{...prior,observation:{...prior.observation,pid:1}}}).status,'held');
 let calls=0;
 assert.equal(observeCensusAllocationCleanup({...f,prior,show:()=>({...f.s,ActiveState:++calls===1?'inactive':'active'})}).status,'held');
});

test('attempt observer requires separate network and mount namespaces plus read-only checkout mount',()=>{
 const f=allocationFixture(),good=observeCensusAllocationCgroup({...f,sourceRoot:'/tmp/evercraft-source'});
 assert.equal(good.status,'allocation_cgroup_observed');
 assert.equal(good.observation.source_checkout_read_only,true);
 assert.equal(good.observation.restrict_address_families,'none');
 assert.equal(good.observation.network_isolation_verified,true);
 assert.equal(good.observation.cgroup_hierarchy_read_only,true);
 assert.equal(good.observation.descendant_escape_controls_verified,true);
 assert.equal(good.observation.process_controls.length,2);
 assert.ok(good.observation.process_controls.every(p=>p.security.seccomp_mode===2&&p.security.no_new_privileges&&p.security.capabilities_effective_zero));
 assert.equal(good.observation.restrict_namespaces,'yes');
 assert.equal(good.observation.private_mounts,true);
 assert.equal(good.observation.stdio_null,true);
 assert.equal(good.observation.system_call_filter_verified,true);
 assert.equal(observeCensusAllocationCgroup({...f,sourceRoot:'/tmp/elsewhere',read:p=>{
  if(p.endsWith('/mountinfo'))return '1 0 0:1 / / ro - ext4 root ro\n2 1 0:2 / /tmp rw - tmpfs tmpfs rw\n3 2 0:3 / /tmp/evercraft-source ro - tmpfs tmpfs ro\n';
  return f.read(p);
 }}).status,'held');
 assert.equal(observeCensusAllocationCgroup({...f,sourceRoot:'/tmp/evercraft-source',nsStat:p=>({dev:1n,ino:p.endsWith('/ns/net')?1n:2n})}).status,'held');
 assert.equal(observeCensusAllocationCgroup({...f,sourceRoot:'/tmp/evercraft-source',read:p=>{
  if(p.endsWith('/mountinfo'))return '1 0 0:1 / / rw - ext4 root rw\n2 1 0:2 / /tmp/evercraft-source ro - tmpfs tmpfs ro\n';
  return f.read(p);
 }}).status,'held');
});

test('read-only checkout follows its most-specific covering mount and rejects writable overrides',()=>{
 const f=allocationFixture(),nested='/tmp/evercraft-source/nested';
 const inherited=observeCensusAllocationCgroup({...f,sourceRoot:nested,read:p=>{
  if(p.endsWith('/mountinfo'))return '1 0 0:1 / / ro - ext4 root ro\n2 1 0:2 / /sys/fs/cgroup ro - cgroup2 cgroup rw\n3 1 0:3 / /tmp/evercraft-source ro - tmpfs tmpfs ro\n';
  return f.read(p);
 }});
 assert.equal(inherited.status,'allocation_cgroup_observed');
 const writable=observeCensusAllocationCgroup({...f,sourceRoot:nested,read:p=>{
  if(p.endsWith('/mountinfo'))return '1 0 0:1 / / ro - ext4 root ro\n2 1 0:2 / /sys/fs/cgroup ro - cgroup2 cgroup rw\n3 1 0:3 / /tmp/evercraft-source rw - tmpfs tmpfs rw\n';
  return f.read(p);
 }});
 assert.equal(writable.status,'held');
 assert.equal(writable.failed_check,'checkout_read_only_mount');
});
test('observer exposes only a bounded failed-check label when policy is unverified',()=>{
 const f=allocationFixture();f.s.PrivateNetwork='no';
 const result=observeCensusAllocationCgroup({...f,sourceRoot:'/tmp/evercraft-source'});
 assert.equal(result.status,'held');
 assert.equal(result.failed_check,'systemd_sandbox_policy');
 assert.equal(Object.hasOwn(result,'error'),false);
});
