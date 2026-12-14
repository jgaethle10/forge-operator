#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { LIMITS } from './authenticated-packet.mjs';
import { CODECS } from './codec-trial.mjs';
import { placementConfig, validatePlacementStudy } from './workload-memory.mjs';
import { resolveMemoryPacketResourcePolicy } from './resource-policy.mjs';
import { readCgroupV2Metrics } from './cgroup-v2-observer.mjs';

const MODULE_FILE=fileURLToPath(import.meta.url);
const MODULE_DIR=path.dirname(MODULE_FILE);
const BENCHMARK_FILE=path.join(MODULE_DIR,'benchmark.mjs');
const fail=code=>{throw new Error(code);};

function privateInputIdentity(inputPath){
  const absolute=path.resolve(String(inputPath||''));
  let stat;
  try{stat=fs.lstatSync(absolute);}catch{fail('private_input_unavailable');}
  if(stat.isSymbolicLink()||!stat.isFile())fail('private_input_must_be_regular_file');
  if(typeof process.getuid==='function'&&stat.uid!==process.getuid())fail('private_input_owner_mismatch');
  if((stat.mode&0o077)!==0)fail('private_input_permissions_must_be_owner_only');
  if(stat.size<2||stat.size>LIMITS.artifactBytes)fail('private_input_size_budget');
  return {
    path:fs.realpathSync(absolute),
    identity:{dev:stat.dev,ino:stat.ino,size:stat.size,mtimeMs:stat.mtimeMs},
  };
}

function privateReceiptPath(receiptPath,inputPath){
  const requested=path.resolve(String(receiptPath||''));
  if(!receiptPath||requested===inputPath)fail('receipt_path_invalid');
  const parent=path.dirname(requested);
  fs.mkdirSync(parent,{recursive:true,mode:0o700});
  const realParent=fs.realpathSync(parent);
  const parentStat=fs.statSync(realParent);
  if(!parentStat.isDirectory())fail('receipt_parent_not_directory');
  if(typeof process.getuid==='function'&&parentStat.uid!==process.getuid())fail('receipt_parent_owner_mismatch');
  if((parentStat.mode&0o022)!==0)fail('receipt_parent_must_not_be_group_or_world_writable');
  const resolved=path.join(realParent,path.basename(requested));
  if(fs.existsSync(resolved))fail('receipt_already_exists');
  return resolved;
}

function parseJsonOutput(stdout,expectedLabel){
  try{
    const value=JSON.parse(String(stdout||'').trim());
    if(!value||typeof value!=='object'||Array.isArray(value))fail('benchmark_output_invalid');
    if(value.label!==expectedLabel||value.all_exact_roundtrip!==true||value.equally_authenticated!==true||
       !Number.isSafeInteger(value.records)||value.records<1)fail('benchmark_exact_roundtrip_not_verified');
    const codec=CODECS.find(c=>expectedLabel==='private-'+c);
    if(codec&&(value.codec!==codec||value.gzip_exact_roundtrip!==true||value.ephemeral_test_key!==true||!Number.isSafeInteger(value.raw_bytes)||value.raw_bytes<1||!Number.isSafeInteger(value.gzip_bytes)||value.gzip_bytes<1))fail('codec_output_invalid');
    if(expectedLabel==='private-selective'&&(value.ephemeral_test_key!==true||!Array.isArray(value.queries)||!value.queries.length||value.queries.at(-1).requested!==value.records||value.queries.some(q=>q.indexed_full?.records!==q.requested||q.indexed_chunks?.records!==q.requested)))fail('selective_output_invalid');
    if(expectedLabel==='private-grouped'&&(value.ephemeral_test_key!==true||!Array.isArray(value.queries)||!value.queries.length||!value.queries.some(q=>q.requested===value.records)||value.queries.some(q=>!q.layouts||Object.values(q.layouts).some(l=>!Number.isSafeInteger(l.cold_bytes)||l.cold_bytes<1||l.warm_repeat_bytes!==0||l.distinct_verified<q.requested))))fail('grouped_output_invalid');
    if(expectedLabel==='private-workload'&&(value.ephemeral_test_key!==true||!Array.isArray(value.cases)||value.cases.length!==9||value.queries_per_split!==24||value.cases.some(c=>!Array.isArray(c.layouts)||c.layouts.length!==6||!Number.isSafeInteger(c.regret_bytes)||c.regret_bytes<0||c.layouts.some(l=>['train','test'].some(p=>l[p]?.queries!==24||!Number.isSafeInteger(l[p]?.logical_bytes)||l[p].logical_bytes<0||l[p].cache_peak_bytes>c.cache_capacity_bytes)))))fail('workload_output_invalid');
    if(expectedLabel.startsWith('private-placement-'))validatePlacementStudy(value,expectedLabel);
    return value;
  }catch{fail('benchmark_output_invalid');}
}

function isNetworkNamespaceIsolated(hostNamespace,currentNamespace){
  return typeof hostNamespace==='string'&&hostNamespace.length>0&&
    typeof currentNamespace==='string'&&currentNamespace.length>0&&hostNamespace!==currentNamespace;
}

function assertAppliedLimits(metrics,enforcement){
  const expectedCpuQuota=Math.round(enforcement.cpu_quota_period_usec*enforcement.cpu_quota_percent/100);
  if(metrics.memory_max_bytes!==enforcement.memory_max_bytes)fail('cgroup_memory_max_not_applied');
  if(metrics.memory_swap_max_bytes!==enforcement.memory_swap_max_bytes)fail('cgroup_swap_limit_not_applied');
  if(metrics.cpu_quota_usec!==expectedCpuQuota||metrics.cpu_period_usec!==enforcement.cpu_quota_period_usec)fail('cgroup_cpu_quota_not_applied');
  if(metrics.pids_max!==enforcement.tasks_max)fail('cgroup_tasks_max_not_applied');
  if(metrics.memory_peak_bytes<=0||metrics.memory_peak_bytes>enforcement.memory_max_bytes)fail('cgroup_memory_peak_invalid');
}

function resourceOutcome(metrics,enforcement){
  const events=metrics.memory_events;
  const reasons=[];
  if(events.max>0)reasons.push('memory_max_event');
  if(events.oom>0)reasons.push('memory_oom_event');
  if(events.oom_kill>0)reasons.push('memory_oom_kill_event');
  if(metrics.memory_peak_bytes>enforcement.memory_max_bytes)reasons.push('memory_peak_exceeded');
  if(metrics.memory_swap_current_bytes>0)reasons.push('swap_usage_observed');
  if(metrics.pids_current>enforcement.tasks_max)reasons.push('task_limit_exceeded');
  if(metrics.pids_events?.max>0)reasons.push('task_limit_event');
  return {ok:reasons.length===0,reasons};
}

function atomicPrivateReceipt(file,receipt){
  const temp=file+'.'+process.pid+'.'+randomBytes(6).toString('hex')+'.tmp';
  const bytes=Buffer.from(JSON.stringify(receipt,null,2)+'\n','utf8');
  let fd;
  try{
    fd=fs.openSync(temp,'wx',0o600);
    fs.writeFileSync(fd,bytes);
    fs.fsyncSync(fd);
    fs.closeSync(fd);fd=null;
    fs.linkSync(temp,file);
    fs.unlinkSync(temp);
    const directory=fs.openSync(path.dirname(file),'r');
    try{fs.fsyncSync(directory);}finally{fs.closeSync(directory);}
  }catch(error){
    if(fd!==undefined&&fd!==null)try{fs.closeSync(fd);}catch{}
    try{fs.unlinkSync(temp);}catch{}
    throw error;
  }
}

function verifyInputUnchanged(inputPath,identity){
  const stat=fs.lstatSync(inputPath);
  return !stat.isSymbolicLink()&&stat.isFile()&&stat.dev===identity.dev&&stat.ino===identity.ino&&
    stat.size===identity.size&&stat.mtimeMs===identity.mtimeMs;
}

function runInside(inputPath,receiptPath,label,hostNetNamespace){
  if(!/^[a-z0-9_-]{1,64}$/.test(String(label||'')))fail('benchmark_label_invalid');
  const grant=resolveMemoryPacketResourcePolicy();
  const enforcement=grant.enforcement;
  const source=privateInputIdentity(inputPath);
  const receipt=path.resolve(receiptPath);
  const networkNamespace=fs.readlinkSync('/proc/self/ns/net');
  const networkIsolated=isNetworkNamespaceIsolated(hostNetNamespace,networkNamespace);
  if(!networkIsolated)fail('network_namespace_not_isolated');
  const initialMetrics=readCgroupV2Metrics();
  assertAppliedLimits(initialMetrics,enforcement);
  const child=spawnSync(process.execPath,[BENCHMARK_FILE,'--private-input',source.path,'--label',label],{
    encoding:'utf8',
    maxBuffer:4*1024*1024,
    timeout:Math.max(1000,(enforcement.runtime_max_seconds-10)*1000),
    stdio:['ignore','pipe','ignore'],
  });
  let benchmark=null;
  let benchmarkStatus='failed';
  if(!child.error&&child.status===0){
    try{
      benchmark=parseJsonOutput(child.stdout,label);
      if(CODECS.some(c=>label==='private-'+c)&&benchmark.worker_cgroup_path_sha256!==initialMetrics.cgroup_path_sha256)fail('worker_cgroup_mismatch');
      benchmarkStatus='completed';
    }
    catch{benchmarkStatus='invalid_output';}
  }else if(child.error?.code==='ETIMEDOUT'){
    benchmarkStatus='runtime_timeout';
  }else if(child.signal==='SIGKILL'){
    benchmarkStatus='child_killed';
  }
  const metrics=readCgroupV2Metrics();
  assertAppliedLimits(metrics,enforcement);
  const resource=resourceOutcome(metrics,enforcement);
  const unchanged=verifyInputUnchanged(source.path,source.identity);
  const status=benchmarkStatus!=='completed'?'benchmark_failed':
    !resource.ok?'resource_limit_hit':!unchanged?'source_changed_during_run':
    !networkIsolated?'network_namespace_not_isolated':'verified';
  const scope=label==='synthetic-preflight'?'synthetic_preflight':'private_cohort';
  const body={
    schema:'evercraft.research.memory-packet.private-benchmark-receipt.v1',
    status,
    scope,
    software_id:grant.software_id,
    saban_grant:grant,
    benchmark,
    resource_observation:{
      ...metrics,
      memory_peak_within_limit:metrics.memory_peak_bytes<=enforcement.memory_max_bytes,
      no_memory_limit_events:metrics.memory_events.max===0,
      no_oom_events:metrics.memory_events.oom===0&&metrics.memory_events.oom_kill===0,
      no_pid_limit_events:metrics.pids_events.max===0,
      resource_limit_reasons:resource.reasons,
      network_namespace_isolated:networkIsolated,
    },
    input_observation:{
      scope,
      bytes:source.identity.size,
      regular_file:true,
      owner_only_permissions:true,
      unchanged_during_run:unchanged,
      source_path_disclosed:false,
      source_digest_recorded:false,
      source_payloads_recorded:false,
    },
    controls:{
      private_payloads_in_receipt:false,
      signing_keys_in_receipt:false,
      production_mutation:false,
      source_archive_write:false,
      external_network:!networkIsolated,
      external_cash_spend_usd:0,
    },
    completed_at:new Date().toISOString(),
  };
  atomicPrivateReceipt(receipt,body);
  process.stdout.write(JSON.stringify({status,scope,records:benchmark?.records??null,
    network_namespace_isolated:networkIsolated,resource_limit_reasons:resource.reasons})+'\n');
  return status==='verified'?0:2;
}

function preflightHost(){
  let controllers='';
  try{controllers=fs.readFileSync('/sys/fs/cgroup/cgroup.controllers','utf8').trim().split(/\s+/);}
  catch{fail('cgroup_v2_unavailable');}
  for(const name of ['cpu','memory','pids'])if(!controllers.includes(name))fail('cgroup_v2_controller_missing:'+name);
  const userManager=spawnSync('systemctl',['--user','show-environment'],{stdio:'ignore',timeout:5000});
  if(userManager.error||userManager.status!==0)fail('systemd_user_manager_unavailable');
  const systemdRun=spawnSync('systemd-run',['--version'],{stdio:'ignore',timeout:5000});
  if(systemdRun.error||systemdRun.status!==0)fail('systemd_run_unavailable');
}

function runOuter({input,receipt,label='private-cohort'}){
  const grant=resolveMemoryPacketResourcePolicy();
  const source=privateInputIdentity(input);
  const receiptFile=privateReceiptPath(receipt,source.path);
  preflightHost();
  const e=grant.enforcement;
  const hostNetNamespace=fs.readlinkSync('/proc/self/ns/net');
  const unit='evercraft-memory-packet-'+process.pid+'-'+randomBytes(6).toString('hex');
  const args=[
    '--user','--wait','--collect','--pipe','--unit='+unit,
    '--property=MemoryMax='+e.memory_max_bytes,
    '--property=MemorySwapMax='+e.memory_swap_max_bytes,
    '--property=CPUQuota='+e.cpu_quota_percent+'%',
    '--property=CPUQuotaPeriodSec='+e.cpu_quota_period_usec+'us',
    '--property=TasksMax='+e.tasks_max,
    '--property=RuntimeMaxSec='+e.runtime_max_seconds+'s',
    '--property=NoNewPrivileges=yes',
    '--property=PrivateNetwork=yes',
    '--property=ProtectSystem=strict',
    '--property=ProtectHome=read-only',
    '--property=ReadOnlyPaths='+source.path,
    '--property=ReadWritePaths='+path.dirname(receiptFile),
    '--property=UMask=0077',
    '--property=WorkingDirectory='+MODULE_DIR,
    '--',
    '/usr/bin/env','-i','PATH=/usr/bin:/bin','HOME=/nonexistent','LANG=C.UTF-8','TZ=UTC',
    process.execPath,MODULE_FILE,'--inside',source.path,receiptFile,label,hostNetNamespace,
  ];
  const launched=spawnSync('systemd-run',args,{
    encoding:'utf8',
    maxBuffer:1024*1024,
    timeout:(e.runtime_max_seconds+30)*1000,
    stdio:['ignore','pipe','ignore'],
  });
  if(launched.error?.code==='ETIMEDOUT'){
    spawnSync('systemctl',['--user','stop',unit+'.service'],{stdio:'ignore',timeout:5000});
  }
  if(!fs.existsSync(receiptFile)){
    process.stderr.write('Bounded private benchmark did not produce a receipt; resource enforcement or execution failed.\n');
    return 1;
  }
  const st=fs.lstatSync(receiptFile);
  if(st.isSymbolicLink()||!st.isFile()||(st.mode&0o077)!==0)fail('receipt_permissions_invalid');
  const result=JSON.parse(fs.readFileSync(receiptFile,'utf8'));
  const serviceSucceeded=launched.status===0&&!launched.error;
  const finalStatus=serviceSucceeded?result.status:(result.status==='verified'?'service_exit_not_zero':result.status);
  process.stdout.write(JSON.stringify({
    status:finalStatus,
    scope:result.scope,
    receipt:receiptFile,
    network_namespace_isolated:result.resource_observation?.network_namespace_isolated===true,
    private_input_path_disclosed:false,
    private_payloads_disclosed:false,
    systemd_run_exit_status:launched.status??null,
  })+'\n');
  return finalStatus==='verified'?0:2;
}

function runSyntheticPreflight({receipt}){
  if(!receipt)fail('usage');
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-memory-packet-preflight-'));
  try{
    fs.chmodSync(directory,0o700);
    const input=path.join(directory,'synthetic-preflight.json');
    const records=[
      {id:'preflight-001',payload:'Root mission: 0123456789abcdef01234567 synthetic resource-control check.'},
      {id:'preflight-002',payload:'Root mission: fedcba9876543210fedcba98 exact reconstruction check.'},
    ];
    fs.writeFileSync(input,JSON.stringify(records),{flag:'wx',mode:0o600});
    return runOuter({input,receipt,label:'synthetic-preflight'});
  }finally{
    fs.rmSync(directory,{recursive:true,force:true});
  }
}

function parseArgs(argv){
  const get=name=>{const index=argv.indexOf(name);return index>=0?argv[index+1]||'': '';};
  const codec=get('--codec');
  if(argv.includes('--codec')&&!CODECS.includes(codec))fail('unknown_codec');
  const selective=argv.includes('--selective');
  const grouped=argv.includes('--grouped');
  const workload=argv.includes('--workload');
  const placement=argv.includes('--placement-study')?'private-placement-'+get('--placement-study'):'';
  if(placement)placementConfig(placement);
  if(Number(selective)+Number(grouped)+Number(workload)+Number(Boolean(codec))+Number(Boolean(placement))>1)fail('conflicting_modes');
  return {input:get('--private-input'),receipt:get('--receipt'),preflight:argv.includes('--preflight'),codec,selective,grouped,workload,placement};
}

function main(){
  try{
    if(process.argv[2]==='--inside'){
      const code=runInside(process.argv[3],process.argv[4],process.argv[5],process.argv[6]);
      process.exitCode=code;
      return;
    }
    const args=parseArgs(process.argv.slice(2));
    if(args.preflight){
      if(args.input||args.codec||args.selective||args.grouped||args.workload||args.placement)fail('preflight_must_not_accept_private_input');
      process.exitCode=runSyntheticPreflight(args);
      return;
    }
    if(!args.input||!args.receipt)fail('usage');
    process.exitCode=runOuter({...args,label:args.placement?args.placement:args.workload?'private-workload':args.grouped?'private-grouped':args.selective?'private-selective':args.codec?'private-'+args.codec:'private-cohort'});
  }catch{
    process.stderr.write('Bounded private benchmark rejected its input, admission, or resource environment. No private payload was emitted.\n');
    process.exitCode=1;
  }
}

if(process.argv[1]&&path.resolve(process.argv[1])===MODULE_FILE)main();

export { assertAppliedLimits, isNetworkNamespaceIsolated, parseJsonOutput, privateInputIdentity, resourceOutcome };
