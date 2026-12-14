import { generateKeyPairSync, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { encode, reconstruct, LIMITS } from './authenticated-packet.mjs';
import { encodeFullRecords, reconstructFullRecords } from './authenticated-full-record.mjs';
import { encodeCompact, reconstructCompact } from './compact-index-packet.mjs';

const codecs={
  full:[encodeFullRecords,reconstructFullRecords],
  string:[encode,reconstruct],
  compact:[encodeCompact,reconstructCompact],
};
export const CODECS=Object.freeze(Object.keys(codecs));
const ms=n=>Number(n.toFixed(3));
const fail=code=>{throw Error(code);};
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const finite=n=>Number.isFinite(n)&&n>=0;

function procMemory(){
  try{
    const status=readFileSync('/proc/self/status','utf8');
    const value=name=>{
      const match=status.match(new RegExp('^'+name+':\\s+(\\d+)\\s+kB$','m'));
      return match?Number(match[1]):null;
    };
    return {vm_hwm_kib:value('VmHWM'),vm_rss_kib:value('VmRSS')};
  }catch{return {vm_hwm_kib:null,vm_rss_kib:null};}
}
function cgroupIdentity(){
  try{
    const entries=readFileSync('/proc/self/cgroup','utf8').split('\n').filter(s=>s.startsWith('0::/'));
    return entries.length===1?createHash('sha256').update(entries[0].slice(3)).digest('hex'):null;
  }catch{return null;}
}

// One codec per fresh process. Timed phases exclude input parsing and key
// generation, but include serialization, decompression, and signature checking
// where indicated. Ephemeral signing keys are intentionally not persisted.
export function benchmarkOne(codec,records){
  if(!Object.hasOwn(codecs,codec))fail('unknown_codec');
  if(!Array.isArray(records)||!records.length||records.length>LIMITS.records||
     !records.every(r=>r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).length===2&&Object.hasOwn(r,'id')&&Object.hasOwn(r,'payload')&&typeof r.id==='string'&&typeof r.payload==='string'))fail('invalid_records');
  const [encoder,decoder]=codecs[codec];
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const before=process.resourceUsage();
  const t0=performance.now();
  const artifact=encoder(records,privateKey);
  const raw=Buffer.from(JSON.stringify(artifact),'utf8');
  const t1=performance.now();
  const compressed=gzipSync(raw);
  const t2=performance.now();
  const recovered=gunzipSync(compressed,{maxOutputLength:LIMITS.artifactBytes});
  const t3=performance.now();
  assert.deepEqual(recovered,raw);
  const restored=decoder(recovered,publicKey,artifact.manifestPin);
  const t4=performance.now();
  assert.deepEqual(restored,records);
  const after=process.resourceUsage();
  return {
    label:'private-'+codec,codec,records:records.length,
    all_exact_roundtrip:true,equally_authenticated:true,ephemeral_test_key:true,
    gzip_exact_roundtrip:true,raw_bytes:raw.length,gzip_bytes:compressed.length,
    encode_ms:ms(t1-t0),gzip_ms:ms(t2-t1),gunzip_ms:ms(t3-t2),
    reconstruct_ms:ms(t4-t3),total_decode_ms:ms(t4-t2),
    phase_cpu_usec:after.userCPUTime+after.systemCPUTime-before.userCPUTime-before.systemCPUTime,
    process_lifetime_max_rss_kib:after.maxRSS,...procMemory(),
    worker_cgroup_path_sha256:cgroupIdentity(),
  };
}

// Each format appears twice in each ordinal position. Each trial is a
// separate Saban-admitted service, not a parallel worker or a hidden retry.
export function balancedPlan(){
  return [
    ['full','string','compact'],['full','compact','string'],
    ['string','full','compact'],['string','compact','full'],
    ['compact','full','string'],['compact','string','full'],
  ].flatMap((order,round)=>order.map((codec,position)=>({round:round+1,position:position+1,codec})));
}
const stats=values=>{
  if(!values.length||!values.every(finite))fail('invalid_measurement');
  const sorted=[...values].sort((a,b)=>a-b),mid=Math.floor(sorted.length/2);
  return {min:sorted[0],median:ms(sorted.length%2?sorted[mid]:(sorted[mid-1]+sorted[mid])/2),max:sorted.at(-1)};
};

export function summarizeTrials(trials){
  const plan=balancedPlan();
  if(!Array.isArray(trials)||trials.length!==plan.length)fail('incomplete_plan');
  const groups=Object.fromEntries(CODECS.map(c=>[c,[]])),seen=new Set();
  let expectedRecords=null,expectedInputBytes=null;
  for(let i=0;i<plan.length;i++){
    const {round,position,codec}=plan[i],entry=trials[i],r=entry?.receipt,b=r?.benchmark,m=r?.resource_observation;
    if(entry?.round!==round||entry?.position!==position||entry?.codec!==codec||
       r?.schema!=='evercraft.research.memory-packet.private-benchmark-receipt.v1'||r.status!=='verified'||r.scope!=='private_cohort'||
       b?.label!=='private-'+codec||b.codec!==codec||b.all_exact_roundtrip!==true||b.equally_authenticated!==true||b.gzip_exact_roundtrip!==true||b.ephemeral_test_key!==true||
       !integer(b.records)||b.records<1||!integer(b.raw_bytes)||!integer(b.gzip_bytes)||
       m?.network_namespace_isolated!==true||m.memory_peak_within_limit!==true||
       m.no_memory_limit_events!==true||m.no_oom_events!==true||m.no_pid_limit_events!==true||
       m.cpu_quota_usec!==100000||m.cpu_period_usec!==100000||m.memory_max_bytes!==536870912||m.memory_swap_max_bytes!==0||m.pids_max!==16||
       !/^[a-f0-9]{64}$/.test(m.cgroup_path_sha256)||m.cgroup_path_sha256!==b.worker_cgroup_path_sha256||seen.has(m.cgroup_path_sha256)||
       r.input_observation?.unchanged_during_run!==true||r.input_observation?.owner_only_permissions!==true||
       !integer(r.input_observation?.bytes)||r.controls?.private_payloads_in_receipt!==false||
       r.controls?.signing_keys_in_receipt!==false||r.controls?.external_network!==false||
       r.controls?.source_archive_write!==false||r.controls?.production_mutation!==false||
       r.controls?.external_cash_spend_usd!==0)fail('trial_not_verified');
    expectedRecords??=b.records;expectedInputBytes??=r.input_observation.bytes;
    if(b.records!==expectedRecords||r.input_observation.bytes!==expectedInputBytes)fail('cohort_changed');
    seen.add(m.cgroup_path_sha256);
    groups[codec].push({...b,cgroup_peak_bytes:m.memory_peak_bytes,cgroup_cpu_usec:m.cpu_usage_usec,cgroup_throttled_usec:m.cpu_throttled_usec});
  }
  const metrics=['raw_bytes','gzip_bytes','encode_ms','gzip_ms','gunzip_ms','reconstruct_ms','total_decode_ms','phase_cpu_usec','process_lifetime_max_rss_kib','cgroup_peak_bytes','cgroup_cpu_usec','cgroup_throttled_usec'];
  const by_codec=Object.fromEntries(CODECS.map(codec=>{
    const rows=groups[codec],summary=Object.fromEntries(metrics.map(k=>[k,stats(rows.map(r=>r[k]))]));
    for(const k of ['vm_hwm_kib','vm_rss_kib'])summary[k]=rows.every(r=>finite(r[k]))?stats(rows.map(r=>r[k])):null;
    return [codec,{trials:rows.length,...summary}];
  }));
  const winner=metric=>[...CODECS].sort((a,b)=>by_codec[a][metric].median-by_codec[b][metric].median||CODECS.indexOf(a)-CODECS.indexOf(b))[0];
  return {schema:'evercraft.research.memory-packet.balanced-comparison.v1',records:expectedRecords,
    trials:trials.length,record_format_roundtrips:expectedRecords*trials.length,distinct_service_cgroups:seen.size,
    by_codec,observed_winners:{raw_size:winner('raw_bytes'),gzip_size:winner('gzip_bytes'),encode_time:winner('encode_ms'),decode_time:winner('total_decode_ms')},
    selection_scope:'observed cohort and objective only; not a predictive or production selection rule'};
}
