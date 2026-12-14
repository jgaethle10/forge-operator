import {createHash,generateKeyPairSync,sign,verify} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {LIMITS} from './authenticated-packet.mjs';
import {encodeFullRecords,reconstructFullRecords} from './authenticated-full-record.mjs';
import {buildSelective,openSelective} from './selective-memory.mjs';

const schema='evercraft.research.grouped-memory.v1';
const sha=b=>createHash('sha256').update(b).digest('hex');
const json=v=>Buffer.from(JSON.stringify(v),'utf8');
const fail=c=>{throw Error(c);};
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const idValid=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const exact=(v,ks)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const positive=v=>Number.isSafeInteger(v)&&v>0;
const sizes=Object.freeze([2,5,10,20]);
const validRecord=r=>exact(r,['id','payload'])&&idValid(r.id)&&typeof r.payload==='string'&&r.payload.length<=LIMITS.units&&Buffer.byteLength(r.payload)<=LIMITS.bytes;
const recordHash=r=>sha(json({id:r.id,payload:r.payload}));
const parse=raw=>{
  if(!Buffer.isBuffer(raw)||raw.length>LIMITS.artifactBytes)fail('artifact_budget');
  const v=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));
  if(!json(v).equals(raw))fail('noncanonical_json');
  return v;
};
export function buildGrouped(records,groupSize,key){
  if(!sizes.includes(groupSize)||key?.type!=='private'||key.asymmetricKeyType!=='ed25519')fail('configuration');
  if(!Array.isArray(records)||!records.length||records.length>LIMITS.records||!records.every(validRecord)||new Set(records.map(r=>r.id)).size!==records.length)fail('records');
  const entries=[],groups=[],objects=new Map();
  for(let i=0;i<records.length;i+=groupSize){
    const rows=records.slice(i,i+groupSize).map(r=>({id:r.id,payload:r.payload}));
    const raw=json(rows),compressed=gzipSync(raw),id=sha(compressed),group=groups.length;
    groups.push({id,bytes:compressed.length,raw_bytes:raw.length,count:rows.length});
    if(objects.has(id))fail('duplicate_group');
    objects.set(id,compressed);
    for(let offset=0;offset<rows.length;offset++)entries.push({id:rows[offset].id,record:recordHash(rows[offset]),group,offset});
  }
  const manifest={schema,group_size:groupSize,groups,entries},bytes=json(manifest),pin=sha(bytes);
  const header=json({manifest,signature:sign(null,bytes,key).toString('hex')}),headerGzip=gzipSync(header);
  const storedBytes=headerGzip.length+[...objects.values()].reduce((n,b)=>n+b.length,0);
  if(storedBytes>LIMITS.artifactBytes||header.length+groups.reduce((n,g)=>n+g.raw_bytes,0)>LIMITS.artifactBytes)fail('storage_budget');
  return {header,headerGzip,pin,objects,storedBytes};
}
export function openGrouped(header,key,pin,fetchObject){
  if(!digest(pin)||key?.type!=='public'||key.asymmetricKeyType!=='ed25519'||typeof fetchObject!=='function')fail('external_trust_required');
  const a=parse(header),m=a?.manifest;
  if(!exact(a,['manifest','signature'])||!exact(m,['schema','group_size','groups','entries'])||m.schema!==schema||!sizes.includes(m.group_size)||!Array.isArray(m.entries)||!Array.isArray(m.groups))fail('manifest_format');
  const bytes=json(m);
  if(sha(bytes)!==pin||typeof a.signature!=='string'||!/^[a-f0-9]{128}$/.test(a.signature)||!verify(null,bytes,key,Buffer.from(a.signature,'hex')))fail('manifest_authentication');
  if(!m.entries.length||m.entries.length>LIMITS.records||m.groups.length!==Math.ceil(m.entries.length/m.group_size))fail('record_budget');
  const index=new Map(),groupIds=new Set(),byGroup=[];
  let rawTotal=header.length,storedTotal=header.length,position=0;
  for(let i=0;i<m.groups.length;i++){
    const g=m.groups[i],count=Math.min(m.group_size,m.entries.length-position);
    if(!exact(g,['id','bytes','raw_bytes','count'])||!digest(g.id)||groupIds.has(g.id)||!positive(g.bytes)||!positive(g.raw_bytes)||g.count!==count||g.raw_bytes>count*(LIMITS.bytes*6+1024)||g.bytes>LIMITS.artifactBytes)fail('group_format');
    groupIds.add(g.id);rawTotal+=g.raw_bytes;storedTotal+=g.bytes;
    if(rawTotal>LIMITS.artifactBytes||storedTotal>LIMITS.artifactBytes)fail('storage_budget');
    const entries=[];
    for(let offset=0;offset<count;offset++){
      const e=m.entries[position++];
      if(!exact(e,['id','record','group','offset'])||!idValid(e.id)||index.has(e.id)||!digest(e.record)||e.group!==i||e.offset!==offset)fail('entry_format');
      index.set(e.id,e);entries.push(e);
    }
    byGroup.push(entries);
  }
  const cache=new Map(),verifiedIds=new Set(),requestedIds=new Set();
  let objectBytes=0,fetches=0,hits=0;
  return Object.freeze({
    read(id){
      const e=index.get(id);if(!e)fail('unknown_record');
      if(!cache.has(e.group)){
        const g=m.groups[e.group],raw=fetchObject(g.id,g.bytes);
        if(!Buffer.isBuffer(raw)||raw.length!==g.bytes||sha(raw)!==g.id)fail('object_integrity');
        const decoded=gunzipSync(raw,{maxOutputLength:g.raw_bytes});
        if(decoded.length!==g.raw_bytes)fail('object_length');
        const rows=parse(decoded);
        if(!Array.isArray(rows)||rows.length!==g.count)fail('group_count');
        for(let i=0;i<rows.length;i++){
          const r=rows[i],entry=byGroup[e.group][i];
          if(!validRecord(r)||r.id!==entry.id||recordHash(r)!==entry.record)fail('record_integrity');
        }
        for(const r of rows)verifiedIds.add(r.id);
        cache.set(e.group,rows);objectBytes+=raw.length;fetches++;
      }else hits++;
      requestedIds.add(id);
      return {...cache.get(e.group)[e.offset]};
    },
    metrics(){return {object_bytes:objectBytes,object_fetches:fetches,cache_hits:hits,distinct_requested:requestedIds.size,distinct_verified:verifiedIds.size};}
  });
}
const plan=(records,count,pattern)=>{
  const n=records.length,k=Math.min(count,n);
  return Array.from({length:k},(_,i)=>records[pattern==='clustered'?i:Math.floor(i*n/k)].id);
};
const diff=(after,before,k)=>after[k]-before[k];
export function groupedBenchmark(records){
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const mono=encodeFullRecords(records,privateKey),monoGzip=gzipSync(json(mono));
  assert.deepEqual(reconstructFullRecords(gunzipSync(monoGzip,{maxOutputLength:LIMITS.artifactBytes}),publicKey,mono.manifestPin),records);
  const variants=new Map();
  const indexed=buildSelective(records,'full',privateKey);
  variants.set('indexed_1',{...indexed,open:openSelective});
  for(const n of sizes)variants.set('group_'+n,{...buildGrouped(records,n,privateKey),open:openGrouped});
  const expected=new Map(records.map(r=>[r.id,r])),stored={monolithic:monoGzip.length},objects={monolithic:1};
  for(const [name,b] of variants){stored[name]=b.storedBytes;objects[name]=b.objects.size;}
  const queries=[];
  const counts=[...new Set([1,5,20,records.length].map(n=>Math.min(n,records.length)))];
  for(const pattern of ['spread','clustered'])for(const count of counts){
    const ids=plan(records,count,pattern);
    const row={pattern,requested:count,layouts:{monolithic:{cold_bytes:monoGzip.length,warm_repeat_bytes:0,object_fetches:1,distinct_verified:records.length}}};
    for(const [name,b] of variants){
      const raw=gunzipSync(b.headerGzip,{maxOutputLength:LIMITS.artifactBytes});
      assert.deepEqual(raw,b.header);
      const reader=b.open(raw,publicKey,b.pin,id=>b.objects.get(id));
      for(const id of ids)assert.deepEqual(reader.read(id),expected.get(id));
      const first=reader.metrics();
      for(const id of ids)assert.deepEqual(reader.read(id),expected.get(id));
      const again=reader.metrics();
      row.layouts[name]={cold_bytes:b.headerGzip.length+first.object_bytes,warm_repeat_bytes:diff(again,first,'object_bytes'),object_fetches:first.object_fetches,distinct_verified:first.distinct_verified??count,header_bytes:b.headerGzip.length};
    }
    queries.push(row);
  }
  return {label:'private-grouped',records:records.length,all_exact_roundtrip:true,equally_authenticated:true,ephemeral_test_key:true,measurement_scope:'logical compressed bytes; complete signed header; cold independent queries and exact warm repeats with unbounded-per-packet cache; no actual disk/network latency',stored_bytes:stored,stored_objects:objects,queries};
}
