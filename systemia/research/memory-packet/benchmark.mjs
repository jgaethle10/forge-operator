import { constants, openSync, readSync, closeSync, fstatSync } from 'node:fs';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { benchmarkOne, CODECS } from './codec-trial.mjs';
import { selectiveBenchmark } from './selective-memory.mjs';
import { groupedBenchmark } from './grouped-memory.mjs';
import { workloadBenchmark, placementStudy } from './workload-memory.mjs';
import { encode, reconstruct, LIMITS } from './authenticated-packet.mjs';
import { encodeFullRecords, reconstructFullRecords } from './authenticated-full-record.mjs';
import { encodeCompact, reconstructCompact } from './compact-index-packet.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
const exactRecord = record => record !== null && typeof record === 'object' && !Array.isArray(record) && Object.keys(record).length === 2 && Object.hasOwn(record,'id') && Object.hasOwn(record,'payload') && typeof record.id === 'string' && typeof record.payload === 'string';
function readBounded(path) {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
  try {
    const s = fstatSync(fd);
    if (!s.isFile() || s.size > LIMITS.artifactBytes) throw Error('input_file_budget');
    const buf = Buffer.alloc(s.size + 1);
    let offset = 0;
    while (offset < buf.length) {
      const n = readSync(fd, buf, offset, buf.length - offset, null);
      if (!n) break;
      offset += n;
    }
    if (offset !== s.size) throw Error('input_size_changed');
    return JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(buf.subarray(0,offset)));
  } finally { closeSync(fd); }
}
function synthetic(shared) {
  return Array.from({length:300}, (_,i) => ({
    id:'sample-'+i,
    payload:'Header '+i+' '+Array.from({length:7},(_,j)=>{
      const seed=shared ? 'shared-'+j : i+'-'+j;
      return 'Root mission: '+hash(seed).slice(0,24)+' '+Array.from({length:20},(_,k)=>hash(seed+'-'+k)).join(' ')+' ';
    }).join('')
  }));
}
// Approximate the observed 100-record private cohort's structure without
// copying its historical payloads: 713 refs, 205 unique chunks, 508 repeats.
function historicalLike() {
  const large=[],small=[];
  for(let i=0;i<200;i++){
    const body=Array.from({length:67},(_,j)=>hash('archive-'+i+'-'+j)).join('');
    large.push('Root mission: '+i.toString(16).padStart(24,'0')+' '+body);
  }
  for(let i=0;i<5;i++) small.push('Root mission: '+(200+i).toString(16).padStart(24,'0')+' '+hash('shared-short-'+i));
  const records=[];
  for(let i=0;i<100;i++){
    const n=i<13?8:7,parts=[large[2*i],large[2*i+1]];
    for(let j=0;j<n-2;j++) parts.push(small[(i+j)%5]);
    records.push({id:'archive-shape-'+i,payload:parts.join('')});
  }
  if(records.reduce((n,r)=>n+r.payload.split(/(?=Root mission:\s*[a-f0-9]{24})/g).length,0)!==713) throw Error('synthetic_shape_invalid');
  return records;
}
// All three formats use the same signed ordered manifest, external pin,
// Ed25519 key type and per-record integrity checks.
function bench(label, input) {
  if (!Array.isArray(input) || !input.length || input.length > LIMITS.records) throw Error('input_record_budget');
  if (!input.every(exactRecord)) throw Error('input_record_schema');
  const records = input.map(record=>({id:record.id,payload:record.payload}));
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const t0=performance.now();
  const full=encodeFullRecords(records,privateKey);
  const fullRaw=Buffer.from(JSON.stringify(full));
  const t1=performance.now();
  const packet=encode(records,privateKey);
  const packetRaw=Buffer.from(JSON.stringify(packet));
  const t2=performance.now();
  const compact=encodeCompact(records,privateKey);
  const compactRaw=Buffer.from(JSON.stringify(compact));
  const t3=performance.now();
  const fullRestored=reconstructFullRecords(fullRaw,publicKey,full.manifestPin);
  const t4=performance.now();
  const packetRestored=reconstruct(packetRaw,publicKey,packet.manifestPin);
  const t5=performance.now();
  const compactRestored=reconstructCompact(compactRaw,publicKey,compact.manifestPin);
  const t6=performance.now();
  assert.deepEqual(fullRestored,records);
  assert.deepEqual(packetRestored,records);
  assert.deepEqual(compactRestored,records);
  const fullGzip=gzipSync(fullRaw),packetGzip=gzipSync(packetRaw),compactGzip=gzipSync(compactRaw);
  const pct=(a,b)=>Number(((a-b)/a*100).toFixed(3));
  return {label,records:records.length,all_exact_roundtrip:true,equally_authenticated:true,ephemeral_test_key:true,
    full_record_bytes:fullRaw.length,string_hash_packet_bytes:packetRaw.length,compact_index_packet_bytes:compactRaw.length,
    string_hash_raw_savings_pct:pct(fullRaw.length,packetRaw.length),
    compact_index_raw_savings_pct:pct(fullRaw.length,compactRaw.length),
    full_record_gzip_bytes:fullGzip.length,string_hash_packet_gzip_bytes:packetGzip.length,compact_index_packet_gzip_bytes:compactGzip.length,
    string_hash_gzip_savings_pct:pct(fullGzip.length,packetGzip.length),
    compact_index_gzip_savings_pct:pct(fullGzip.length,compactGzip.length),
    unique_chunks:compact.chunks.length,references:compact.packets.reduce((n,p)=>n+p.refs.length,0),
    full_encode_ms:Number((t1-t0).toFixed(3)),string_hash_encode_ms:Number((t2-t1).toFixed(3)),compact_index_encode_ms:Number((t3-t2).toFixed(3)),
    full_reconstruct_ms:Number((t4-t3).toFixed(3)),string_hash_reconstruct_ms:Number((t5-t4).toFixed(3)),compact_index_reconstruct_ms:Number((t6-t5).toFixed(3)),
    process_lifetime_max_rss_kib:process.resourceUsage().maxRSS};
}
try {
  const args=process.argv.slice(2);
  if (args.length===1 && args[0]==='--synthetic') {
    console.log(JSON.stringify([bench('shared-segment-control',synthetic(true)),bench('unique-segment-control',synthetic(false)),bench('historical-like-structure',historicalLike())],null,2));
  } else if (args.length===2 && args[0]==='--private-input') {
    console.log(JSON.stringify(bench('private-cohort',readBounded(args[1])),null,2));
  } else if (args.length===4 && args[0]==='--private-input' && args[2]==='--label' && /^[a-z0-9_-]{1,64}$/.test(args[3])) {
    const codec=CODECS.find(c=>args[3]==='private-'+c);
    const records=readBounded(args[1]);
    console.log(JSON.stringify(args[3].startsWith('private-placement-')?placementStudy(records,args[3]):args[3]==='private-workload'?workloadBenchmark(records):args[3]==='private-grouped'?groupedBenchmark(records):args[3]==='private-selective'?selectiveBenchmark(records):codec?benchmarkOne(codec,records):bench(args[3],records),null,2));
  } else throw Error('usage');
} catch {
  // Do not emit source snippets, paths, private payloads or keys, even on failure.
  console.error('Benchmark rejected input or failed exact reconstruction.');
  process.exitCode=1;
}
