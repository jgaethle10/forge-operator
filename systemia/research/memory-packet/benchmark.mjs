import { openSync, readSync, closeSync, fstatSync } from 'node:fs';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { encode, reconstruct, LIMITS } from './authenticated-packet.mjs';
import { encodeFullRecords, reconstructFullRecords } from './authenticated-full-record.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
function readBounded(path) {
  const fd = openSync(path, 'r');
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
// Both formats carry an Ed25519-signed manifest and independently checked
// manifest pin. Compare raw JSON and gzip of those equally authenticated artifacts.
function bench(label, input) {
  if (!Array.isArray(input) || !input.length || input.length > LIMITS.records) throw Error('input_record_budget');
  const records = input.map(({id,payload})=>({id,payload}));
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const t0=performance.now();
  const full=encodeFullRecords(records,privateKey);
  const fullRaw=Buffer.from(JSON.stringify(full));
  const t1=performance.now();
  const packet=encode(records,privateKey);
  const packetRaw=Buffer.from(JSON.stringify(packet));
  const t2=performance.now();
  const fullRestored=reconstructFullRecords(fullRaw,publicKey,full.manifestPin);
  const t3=performance.now();
  const packetRestored=reconstruct(packetRaw,publicKey,packet.manifestPin);
  const t4=performance.now();
  assert.deepEqual(fullRestored,records);
  assert.deepEqual(packetRestored,records);
  const fullGzip=gzipSync(fullRaw),packetGzip=gzipSync(packetRaw);
  const pct=(a,b)=>Number(((a-b)/a*100).toFixed(3));
  return {label,records:records.length,both_exact_roundtrip:true,
    equally_authenticated:true,ephemeral_test_key:true,
    full_record_bytes:fullRaw.length,deduplicated_packet_bytes:packetRaw.length,
    raw_size_reduction_pct:pct(fullRaw.length,packetRaw.length),
    full_record_gzip_bytes:fullGzip.length,deduplicated_packet_gzip_bytes:packetGzip.length,
    gzip_size_reduction_pct:pct(fullGzip.length,packetGzip.length),
    unique_chunks:Object.keys(packet.dict).length,
    references:packet.packets.reduce((n,p)=>n+p.refs.length,0),
    full_encode_ms:Number((t1-t0).toFixed(3)),
    deduplicated_encode_ms:Number((t2-t1).toFixed(3)),
    full_reconstruct_ms:Number((t3-t2).toFixed(3)),
    deduplicated_reconstruct_ms:Number((t4-t3).toFixed(3)),
    process_lifetime_max_rss_kib:process.resourceUsage().maxRSS};
}
try {
  const args=process.argv.slice(2);
  if (args.length===1 && args[0]==='--synthetic') {
    console.log(JSON.stringify([bench('shared-segment-control',synthetic(true)),bench('unique-segment-control',synthetic(false))],null,2));
  } else if (args.length===2 && args[0]==='--private-input') {
    console.log(JSON.stringify(bench('private-cohort',readBounded(args[1])),null,2));
  } else throw Error('usage');
} catch {
  // Do not emit source snippets, paths, private payloads or keys, even on failure.
  console.error('Benchmark rejected input or failed exact reconstruction.');
  process.exitCode=1;
}
