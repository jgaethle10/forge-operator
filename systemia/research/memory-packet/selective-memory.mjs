import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
import { LIMITS } from './authenticated-packet.mjs';
import { encodeFullRecords,reconstructFullRecords } from './authenticated-full-record.mjs';

const schema='evercraft.research.selective-memory.v1';
const sha=b=>createHash('sha256').update(b).digest('hex');
const json=v=>Buffer.from(JSON.stringify(v),'utf8');
const fail=c=>{throw Error(c);};
const digest=d=>typeof d==='string'&&/^[a-f0-9]{64}$/.test(d);
const idValid=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(id);
const exact=(v,ks)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const modeValid=m=>m==='full'||m==='chunks';
const bound=p=>{if(typeof p!=='string'||p.length>LIMITS.units||Buffer.byteLength(p)>LIMITS.bytes)fail('payload_budget');};
const maxObject=LIMITS.bytes*6+1024; // JSON escapes plus gzip overhead; decoded record bound checked separately.
const integer=n=>Number.isSafeInteger(n)&&n>0;
const parse=raw=>{
  if(!Buffer.isBuffer(raw)||raw.length>LIMITS.artifactBytes)fail('artifact_budget');
  const s=new TextDecoder('utf-8',{fatal:true}).decode(raw),v=JSON.parse(s);
  if(!json(v).equals(raw))fail('noncanonical_json');
  return v;
};

// Research transport model: content-addressed, individually gzip-compressed
// objects behind an explicit read callback. No production storage writes.
export function buildSelective(records,mode,key){
  if(!modeValid(mode)||key?.type!=='private'||key.asymmetricKeyType!=='ed25519')fail('configuration');
  if(!Array.isArray(records)||!records.length||records.length>LIMITS.records)fail('record_budget');
  const objects=new Map(),entries=[],seen=new Set();
  for(const r of records){
    if(!exact(r,['id','payload'])||!idValid(r.id)||seen.has(r.id))fail('record_identity');
    seen.add(r.id);bound(r.payload);
    const parts=mode==='full'?[r.payload]:r.payload.split(/(?=Root mission:\s*[a-f0-9]{24})/g);
    if(parts.length>LIMITS.refs)fail('reference_budget');
    const refs=parts.map(p=>{
      const raw=json(p),compressed=gzipSync(raw),id=sha(compressed);
      if(!objects.has(id))objects.set(id,compressed);
      return {id,bytes:compressed.length,raw_bytes:raw.length};
    });
    entries.push({id:r.id,record:sha(json({id:r.id,payload:r.payload})),refs});
  }
  const manifest={schema,mode,entries},bytes=json(manifest),pin=sha(bytes);
  const header=json({manifest,signature:sign(null,bytes,key).toString('hex')});
  const objectBytes=[...objects.values()].reduce((n,v)=>n+v.length,0);
  const headerGzip=gzipSync(header);
  if(header.length>LIMITS.artifactBytes||headerGzip.length+objectBytes>LIMITS.artifactBytes||header.length+objectBytes>LIMITS.artifactBytes)fail('storage_budget');
  return {header,headerGzip,pin,objects,storedBytes:headerGzip.length+objectBytes};
}

export function openSelective(header,key,expectedPin,fetchObject){
  if(!digest(expectedPin)||key?.type!=='public'||key.asymmetricKeyType!=='ed25519'||typeof fetchObject!=='function')fail('external_trust_required');
  const a=parse(header);
  if(!exact(a,['manifest','signature'])||!exact(a.manifest,['schema','mode','entries'])||a.manifest.schema!==schema||!modeValid(a.manifest.mode)||!Array.isArray(a.manifest.entries))fail('manifest_format');
  const bytes=json(a.manifest);
  if(sha(bytes)!==expectedPin||typeof a.signature!=='string'||!/^[a-f0-9]{128}$/.test(a.signature)||!verify(null,bytes,key,Buffer.from(a.signature,'hex')))fail('manifest_authentication');
  if(!a.manifest.entries.length||a.manifest.entries.length>LIMITS.records)fail('record_budget');
  const index=new Map(),descriptors=new Map();
  for(const e of a.manifest.entries){
    if(!exact(e,['id','record','refs'])||!idValid(e.id)||index.has(e.id)||!digest(e.record)||!Array.isArray(e.refs)||!e.refs.length||e.refs.length>LIMITS.refs||(a.manifest.mode==='full'&&e.refs.length!==1))fail('entry_format');
    for(const r of e.refs){
      if(!exact(r,['id','bytes','raw_bytes'])||!digest(r.id)||!integer(r.bytes)||r.bytes>maxObject||!integer(r.raw_bytes)||r.raw_bytes>maxObject)fail('reference_format');
      const prior=descriptors.get(r.id);
      if(prior&&(prior.bytes!==r.bytes||prior.raw_bytes!==r.raw_bytes))fail('descriptor_conflict');
      descriptors.set(r.id,r);
    }
    index.set(e.id,e);
  }
  if(header.length+[...descriptors.values()].reduce((n,r)=>n+r.bytes,0)>LIMITS.artifactBytes||
     [...descriptors.values()].reduce((n,r)=>n+r.raw_bytes,0)>LIMITS.artifactBytes)fail('storage_budget');
  const cache=new Map();
  let objectBytes=0,fetches=0,cacheHits=0,requested=0;
  return Object.freeze({
    read(id){
      const entry=index.get(id);if(!entry)fail('unknown_record');
      let units=0,bytes=0;const parts=[];
      for(const ref of entry.refs){
        let part;
        if(cache.has(ref.id)){part=cache.get(ref.id);cacheHits++;}
        else{
          const raw=fetchObject(ref.id,ref.bytes);
          if(!Buffer.isBuffer(raw)||raw.length!==ref.bytes||sha(raw)!==ref.id)fail('object_integrity');
          const decoded=gunzipSync(raw,{maxOutputLength:ref.raw_bytes});
          if(decoded.length!==ref.raw_bytes)fail('object_length');
          part=parse(decoded);bound(part);
          cache.set(ref.id,part);objectBytes+=raw.length;fetches++;
        }
        units+=part.length;bytes+=Buffer.byteLength(part);
        if(units>LIMITS.units||bytes>LIMITS.bytes)fail('reconstruction_budget');
        parts.push(part);
      }
      const r={id,payload:parts.join('')};
      if(sha(json(r))!==entry.record)fail('record_integrity');
      requested++;return r;
    },
    metrics(){return {header_bytes:header.length,object_bytes:objectBytes,logical_bytes:header.length+objectBytes,object_fetches:fetches,cache_hits:cacheHits,records:requested};}
  });
}

export function selectionPlan(records){
  const n=records.length;
  // Ordinal selection specified in advance, no content inspection.
  const counts=[...new Set([1,5,20,n].map(k=>Math.min(k,n)))];
  return counts.map(count=>Array.from({length:count},(_,i)=>records[Math.floor(i*n/count)].id));
}

export function selectiveBenchmark(records){
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const whole=encodeFullRecords(records,privateKey),raw=json(whole),gzip=gzipSync(raw);
  const full=buildSelective(records,'full',privateKey),chunks=buildSelective(records,'chunks',privateKey);
  const expected=new Map(records.map(r=>[r.id,r]));
  const rows=[];
  for(const ids of selectionPlan(records)){
    const restored=reconstructFullRecords(gunzipSync(gzip,{maxOutputLength:LIMITS.artifactBytes}),publicKey,whole.manifestPin);
    assert.deepEqual(restored,records);
    const row={requested:ids.length,monolithic:{logical_bytes:gzip.length,object_fetches:1,records_verified:records.length}};
    for(const [name,b] of [['indexed_full',full],['indexed_chunks',chunks]]){
      const restoredHeader=gunzipSync(b.headerGzip,{maxOutputLength:LIMITS.artifactBytes});
      assert.deepEqual(restoredHeader,b.header);
      const reader=openSelective(restoredHeader,publicKey,b.pin,id=>b.objects.get(id));
      for(const id of ids)assert.deepEqual(reader.read(id),expected.get(id));
      const m=reader.metrics();
      row[name]={...m,raw_header_bytes:m.header_bytes,header_bytes:b.headerGzip.length,logical_bytes:b.headerGzip.length+m.object_bytes};
    }
    rows.push(row);
  }
  return {label:'private-selective',records:records.length,all_exact_roundtrip:true,equally_authenticated:true,ephemeral_test_key:true,
    measurement_scope:'in-memory logical compressed bytes including gzip-compressed signed header and fetched gzip objects; no network or physical storage latency measured',
    stored_bytes:{monolithic:gzip.length,indexed_full:full.storedBytes,indexed_chunks:chunks.storedBytes},
    stored_objects:{indexed_full:full.objects.size,indexed_chunks:chunks.objects.size},queries:rows};
}
