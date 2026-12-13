import { openSync, readSync, closeSync, fstatSync } from 'node:fs';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { encode, reconstruct, LIMITS } from './authenticated-packet.mjs';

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
function bench(label, input) {
  if (!Array.isArray(input) || !input.length || input.length > LIMITS.records) throw Error('input_record_budget');
  const records = input.map(({id,payload})=>({id,payload}));
  const baseline = Buffer.from(JSON.stringify(records));
  if (baseline.length > LIMITS.artifactBytes) throw Error('baseline_budget');
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const t0=performance.now();
  const artifact=encode(records,privateKey);
  const raw=Buffer.from(JSON.stringify(artifact));
  const t1=performance.now();
  const restored=reconstruct(raw,publicKey,artifact.manifestPin);
  const t2=performance.now();
  assert.deepEqual(restored,records);
  return {label,records:records.length,exact_roundtrip:true,baseline_bytes:baseline.length,
    packet_bytes:raw.length,baseline_gzip_bytes:gzipSync(baseline).length,packet_gzip_bytes:gzipSync(raw).length,
    unique_chunks:Object.keys(artifact.dict).length,references:artifact.packets.reduce((n,p)=>n+p.refs.length,0),
    encode_and_serialize_ms:Number((t1-t0).toFixed(3)),reconstruct_ms:Number((t2-t1).toFixed(3)),
    process_lifetime_max_rss_kib:process.resourceUsage().maxRSS,
    signed_with_ephemeral_key:true};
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
