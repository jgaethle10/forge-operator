import test from 'node:test';
import assert from 'node:assert/strict';
import {runCensusPhysicalCanary} from './research-census-physical-canary.mjs';
const id='private_census_'+'a'.repeat(32),unit='evercraft-census-attempt-'+'a'.repeat(32)+'.service';
const h=c=>'sha256:'+c.repeat(64),sourceRoot='/tmp/evercraft-source';
function fixture(){
 const commands=[];
 const prior={status:'allocation_cgroup_observed',observation:{compute_lease_id:id,unit,source_read_only_path:sourceRoot,
  network_namespace:{dev:'1',ino:'2'},network_isolation_verified:true,cgroup_hierarchy_read_only:true,
  descendant_escape_controls_verified:true,source_checkout_read_only:true,restrict_address_families:'none',
  system_call_architectures:'native',restrict_namespaces:'yes',private_mounts:true,stdio_null:true,
  system_call_filter_verified:true,processes:[{pid:123,start:456},{pid:124,start:457}],
  process_controls:[{pid:123,security:{no_new_privileges:true,capabilities_effective_zero:true,capabilities_permitted_zero:true,capabilities_ambient_zero:true,seccomp_mode:2}},
   {pid:124,security:{no_new_privileges:true,capabilities_effective_zero:true,capabilities_permitted_zero:true,capabilities_ambient_zero:true,seccomp_mode:2}}]},observation_ref:h('1'),resource_limits_observed:true};
 const cleanup={status:'allocation_cgroup_empty_observed',observation:{compute_lease_id:id,allocation_observation_ref:h('1'),
  descendant_escape_controls_verified:true,descendant_escape_excluded:true,observed_process_count:2},
  observation_ref:h('2'),cgroup_subtree_empty:true,processes_gone:true,
  descendant_escape_controls_verified:true,descendant_escape_excluded:true};
 const options={authorize:true,hostname:'NextGen',platform:'linux',newId:()=>id,sourceRoot,
  invoke:(file,args)=>{commands.push({file,args});return true;},observe:()=>prior,observeCleanup:()=>cleanup};
 return {commands,options,prior,cleanup};
}
test('inert canary denies implicit authorization and non-owner host',()=>{
 const f=fixture();
 for(const x of [{authorize:false},{hostname:'elsewhere'},{platform:'win32'},{newId:()=>'/tmp/injected'}])
  assert.equal(runCensusPhysicalCanary({...f.options,...x}).status,'held');
 assert.equal(f.commands.length,0);
});
test('fixed owned systemd lifecycle requests ceilings and independently checks cleanup',()=>{
 const f=fixture(),r=runCensusPhysicalCanary(f.options);
 assert.equal(r.status,'inert_attempt_lifecycle_observed');
 assert.equal(r.capacity_reserved,false);assert.equal(r.capacity_released,false);assert.equal(r.scanner_executed,false);
 assert.equal(r.network_namespace_separated,true);assert.equal(r.network_isolation_verified,true);
 assert.equal(r.descendant_escape_excluded,true);assert.equal(r.descendant_escape_controls_verified,true);
 assert.equal(r.cgroup_hierarchy_read_only_verified,true);
 assert.equal(r.source_checkout_read_only_verified,true);
 assert.equal(f.commands.length,2);
 assert.equal(f.commands[0].file,'/usr/bin/systemd-run');
 assert.deepEqual(f.commands[0].args.slice(-4),['--','/bin/sh','-c','/usr/bin/sleep 120 & wait']);
 for(const x of ['--property=PrivateNetwork=yes','--property=ProtectSystem=strict','--property=ProtectHome=read-only',
  '--property=RestrictAddressFamilies=none','--property=SystemCallArchitectures=native',
  '--property=SystemCallFilter=~@network-io @mount io_uring_setup','--property=RestrictNamespaces=yes',
  '--property=PrivateMounts=yes','--property=StandardInput=null','--property=StandardOutput=null','--property=StandardError=null',
  '--property=ReadOnlyPaths=/sys/fs/cgroup',
  '--property=ReadOnlyPaths='+sourceRoot,
  '--property=MemoryMax=536870912','--property=CPUQuota=75%','--property=TasksMax=32','--property=RuntimeMaxSec=120s','--property=KillMode=control-group'])
  assert.ok(f.commands[0].args.includes(x));
 assert.deepEqual(f.commands[1],{file:'/usr/bin/systemctl',args:['--user','stop',unit]});
});
test('unconfirmed start or active observation never issues a stop command',()=>{
 const f=fixture();let called=0;
 assert.equal(runCensusPhysicalCanary({...f.options,invoke:()=>{called++;return false;}}).reason,'start_not_confirmed');
 assert.equal(called,1);
 assert.equal(runCensusPhysicalCanary({...f.options,observe:()=>({status:'held'})}).reason,'active_observation_unverified');
 assert.equal(f.commands.length,1);
});
test('replaced invocation is held without stopping another unit',()=>{
 const f=fixture();let n=0;
 assert.equal(runCensusPhysicalCanary({...f.options,observe:()=>({...f.prior,observation_ref:++n===1?h('1'):h('3')})}).reason,'invocation_changed');
 assert.equal(f.commands.length,1);
});
test('stop or cleanup ambiguity remains held without retries',()=>{
 const f=fixture();let n=0;
 assert.equal(runCensusPhysicalCanary({...f.options,invoke:()=>++n===1}).reason,'stop_not_confirmed');
 assert.equal(n,2);
 const g=fixture();assert.equal(runCensusPhysicalCanary({...g.options,observeCleanup:()=>({...g.cleanup,cgroup_subtree_empty:false})}).reason,'cleanup_not_confirmed');
 const h2=fixture();assert.equal(runCensusPhysicalCanary({...h2.options,observeCleanup:()=>({...h2.cleanup,descendant_escape_controls_verified:false})}).reason,'cleanup_not_confirmed');
 const child=fixture();assert.equal(runCensusPhysicalCanary({...child.options,observeCleanup:()=>({...child.cleanup,processes_gone:false})}).reason,'cleanup_not_confirmed');
 assert.equal(g.commands.length,2);assert.equal(h2.commands.length,2);
});

test('canary refuses observations that do not prove isolated network namespace and read-only checkout',()=>{
 const f=fixture();
 assert.equal(runCensusPhysicalCanary({...f.options,observe:()=>({...f.prior,observation:{...f.prior.observation,source_checkout_read_only:false}})}).reason,'active_observation_unverified');
 const n=fixture();assert.equal(runCensusPhysicalCanary({...n.options,observe:()=>({...n.prior,observation:{...n.prior.observation,network_isolation_verified:false}})}).reason,'active_observation_unverified');
 const c=fixture();assert.equal(runCensusPhysicalCanary({...c.options,observe:()=>({...c.prior,observation:{...c.prior.observation,cgroup_hierarchy_read_only:false}})}).reason,'active_observation_unverified');
 const g=fixture();
 assert.equal(runCensusPhysicalCanary({...g.options,observe:()=>({...g.prior,observation:{...g.prior.observation,source_read_only_path:'/wrong'}})}).reason,'active_observation_unverified');
});

test('held observer returns bounded diagnostic and unit without attempting a stop',()=>{
 const f=fixture();
 const result=runCensusPhysicalCanary({...f.options,observe:()=>({
  status:'held',reason:'allocation_cgroup_unverified',failed_check:'checkout_read_only_mount'
 })});
 assert.equal(result.reason,'active_observation_unverified');
 assert.equal(result.unit,unit);
 assert.equal(result.observer_failed_check,'checkout_read_only_mount');
 assert.equal(result.observer_reason,'allocation_cgroup_unverified');
 assert.equal(result.start_confirmed,true);
 assert.equal(f.commands.length,1);
});
