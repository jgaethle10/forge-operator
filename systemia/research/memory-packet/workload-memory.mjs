import {generateKeyPairSync} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {LIMITS} from './authenticated-packet.mjs';
import {encodeFullRecords,reconstructFullRecords} from './authenticated-full-record.mjs';
import {buildSelective,openSelective} from './selective-memory.mjs';
import {buildGrouped,openGrouped} from './grouped-memory.mjs';

const fail=c=>{throw Error(c);};
const capacities=Object.freeze([0,16384,65536]);
const groupSizes=Object.freeze([2,5,10,20]);
const profiles=Object.freeze(['sparse','local','mixed']);

// Byte-bounded compressed-object LRU. Oversize objects are served but not
// retained. Cache occupancy counts compressed buffers, not JS heap overhead.
export class ByteCache{
  constructor(capacity){
    if(!Number.isSafeInteger(capacity)||capacity<0||capacity>LIMITS.artifactBytes)fail('cache_capacity');
    this.capacity=capacity;this.entries=new Map();this.used=0;this.peak=0;
    this.hits=0;this.misses=0;this.bytes=0;this.evictions=0;
  }
  get(id,load){
    if(this.entries.has(id)){
      const v=this.entries.get(id);this.entries.delete(id);this.entries.set(id,v);this.hits++;return v;
    }
    const v=load();
    if(!Buffer.isBuffer(v)||!v.length||v.length>LIMITS.artifactBytes)fail('cache_object');
    this.misses++;this.bytes+=v.length;
    if(v.length<=this.capacity){
      while(this.used+v.length>this.capacity){
        const k=this.entries.keys().next().value,old=this.entries.get(k);
        this.entries.delete(k);this.used-=old.length;this.evictions++;
      }
      this.entries.set(id,v);this.used+=v.length;this.peak=Math.max(this.peak,this.used);
    }
    return v;
  }
  metrics(){return {logical_bytes:this.bytes,cache_hits:this.hits,object_fetches:this.misses,evictions:this.evictions,cache_peak_bytes:this.peak};}
}
function rng(seed){
  let x=seed>>>0;
  return n=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return Math.floor(x/4294967296*n);};
}
// Explicitly synthetic query traces; no fitting on historical content or
// held-out query seed. Cluster starts vary instead of aligning with groups.
export function makeTrace(n,profile,seed,count=24){
  if(!Number.isSafeInteger(n)||n<1||n>LIMITS.records||!profiles.includes(profile)||
     !Number.isSafeInteger(seed)||!Number.isSafeInteger(count)||count<1||count>384)fail('trace_config');
  const random=rng(seed),trace=[];
  for(let q=0;q<count;q++){
    const kind=profile==='mixed'?['sparse','local','bulk'][q%3]:profile;
    const size=Math.min(n,kind==='bulk'?n:kind==='local'?[5,10,20][q%3]:[1,3,5][q%3]);
    let positions;
    if(kind==='local'){
      const start=random(n-size+1);
      positions=Array.from({length:size},(_,i)=>start+i);
    }else if(kind==='bulk')positions=Array.from({length:n},(_,i)=>i);
    else{
      const pool=Array.from({length:n},(_,i)=>i);
      for(let i=0;i<size;i++){const j=i+random(n-i);[pool[i],pool[j]]=[pool[j],pool[i]];}
      positions=pool.slice(0,size);
    }
    trace.push(positions);
  }
  return trace;
}
const monoName='monolithic';
function layouts(records,privateKey){
  const full=encodeFullRecords(records,privateKey),gzip=gzipSync(Buffer.from(JSON.stringify(full)));
  const out=new Map([[monoName,{gzip,pin:full.manifestPin,storedBytes:gzip.length}]]);
  out.set('indexed_1',{...buildSelective(records,'full',privateKey),open:openSelective});
  for(const n of groupSizes)out.set('group_'+n,{...buildGrouped(records,n,privateKey),open:openGrouped});
  return out;
}
export function replayTrace(records,layout,key,trace,capacity,checkpoints=[]){
  const snapshots={};let completed=0;
  const cache=new ByteCache(capacity);
  let requested=0;
  for(const positions of trace){
    if(!Array.isArray(positions)||!positions.length||positions.length>records.length||
       new Set(positions).size!==positions.length||positions.some(i=>!Number.isSafeInteger(i)||i<0||i>=records.length))fail('trace_positions');
    if(layout.gzip){
      // Every query authenticates the complete cached or fetched archive.
      const bytes=cache.get('archive',()=>layout.gzip);
      const restored=reconstructFullRecords(gunzipSync(bytes,{maxOutputLength:LIMITS.artifactBytes}),key,layout.pin);
      for(const i of positions)assert.deepEqual(restored[i],records[i]);
    }else{
      const header=cache.get('header',()=>layout.headerGzip);
      const decoded=gunzipSync(header,{maxOutputLength:LIMITS.artifactBytes});
      // Query-local decoded cache is discarded after the query. Only
      // compressed buffers persist in the finite cross-query LRU.
      const reader=layout.open(decoded,key,layout.pin,id=>cache.get('obj:'+id,()=>layout.objects.get(id)));
      for(const i of positions)assert.deepEqual(reader.read(records[i].id),records[i]);
    }
    requested+=positions.length;
    completed++;
    if(checkpoints.includes(completed))snapshots[completed]={queries:completed,requested_records:requested,...cache.metrics()};
  }
  return checkpoints.length?snapshots:{queries:trace.length,requested_records:requested,...cache.metrics()};
}
const objective=(stored,traffic)=>stored+traffic;
export function chooseLayout(rows){
  if(!Array.isArray(rows)||!rows.length||rows.some(r=>typeof r.name!=='string'||!Number.isSafeInteger(r.stored_bytes)||r.stored_bytes<1||!Number.isSafeInteger(r.train?.logical_bytes)||r.train.logical_bytes<0))fail('selection_input');
  return [...rows].sort((a,b)=>objective(a.stored_bytes,a.train.logical_bytes)-objective(b.stored_bytes,b.train.logical_bytes)||a.name.localeCompare(b.name))[0].name;
}
export function workloadBenchmark(records){
  if(!Array.isArray(records)||!records.length||records.length>LIMITS.records)fail('records');
  const {privateKey,publicKey}=generateKeyPairSync('ed25519'),variants=layouts(records,privateKey);
  const cases=[];
  for(const profile of profiles)for(const capacity of capacities){
    const train=makeTrace(records.length,profile,0x13579bdf),test=makeTrace(records.length,profile,0x2468ace0);
    const rows=[];
    for(const [name,layout] of variants){
      rows.push({name,stored_bytes:layout.storedBytes,train:replayTrace(records,layout,publicKey,train,capacity),test:replayTrace(records,layout,publicKey,test,capacity)});
    }
    const selected=chooseLayout(rows),chosen=rows.find(r=>r.name===selected);
    const oracle=[...rows].sort((a,b)=>objective(a.stored_bytes,a.test.logical_bytes)-objective(b.stored_bytes,b.test.logical_bytes)||a.name.localeCompare(b.name))[0];
    const baseline=rows.find(r=>r.name===monoName);
    const chosenCost=objective(chosen.stored_bytes,chosen.test.logical_bytes),oracleCost=objective(oracle.stored_bytes,oracle.test.logical_bytes),baseCost=objective(baseline.stored_bytes,baseline.test.logical_bytes);
    cases.push({profile,cache_capacity_bytes:capacity,selected_on_train:selected,test_oracle:oracle.name,selected_test_cost:chosenCost,oracle_test_cost:oracleCost,baseline_test_cost:baseCost,
      regret_bytes:chosenCost-oracleCost,savings_vs_monolithic_bytes:baseCost-chosenCost,layouts:rows});
  }
  return {label:'private-workload',records:records.length,all_exact_roundtrip:true,equally_authenticated:true,ephemeral_test_key:true,
    measurement_scope:'synthetic ordinal traces over actual corpus; compressed header and object fetch bytes; finite compressed cross-query LRU; excludes decoded working memory, disk/network overhead and latency',
    objective:'stored bytes once plus logical fetch bytes across 24 queries; equal byte weights; no migration or cost calibration',
    train_seed:0x13579bdf,test_seed:0x2468ace0,queries_per_split:24,cases};
}


// Preregistered paired study: one profile/seed per bounded service.
export const STUDY_WINDOWS=Object.freeze([24,96,384]);
const seedPairs=[[0x51e2c301,0x9b7134ef],[0x2d3a6b81,0xe7169c03],[0x8c21f657,0x41b5da29]];
const names=['monolithic','indexed_1','group_2','group_5','group_10','group_20'];
export function placementConfig(label){
  const m=/^private-placement-(sparse|local|mixed)-([1-3])$/.exec(label);
  if(!m)fail('placement_label');
  const [train_seed,test_seed]=seedPairs[Number(m[2])-1];
  return {profile:m[1],seed_pair:Number(m[2]),train_seed,test_seed};
}
// Integer numerator for storage + expected traffic over 24 queries.
// Longer training must not implicitly change the storage/fetch tradeoff.
export function chooseNormalized(rows,window){
  if(!STUDY_WINDOWS.includes(window)||!Array.isArray(rows)||!rows.length||rows.some(r=>!Number.isSafeInteger(r.stored_bytes)||r.stored_bytes<1||!Number.isSafeInteger(r.training?.[window]?.logical_bytes)||r.training[window].logical_bytes<0))fail('placement_selection');
  const score=r=>r.stored_bytes*window+24*r.training[window].logical_bytes;
  return [...rows].sort((a,b)=>score(a)-score(b)||a.name.localeCompare(b.name))[0].name;
}
function studyDecisions(rows){
  const cost=r=>r.stored_bytes+r.test.logical_bytes;
  const oracle=[...rows].sort((a,b)=>cost(a)-cost(b)||a.name.localeCompare(b.name))[0];
  const baseline=rows.find(r=>r.name===monoName);
  return STUDY_WINDOWS.map(window=>{
    const selected=chooseNormalized(rows,window),chosen=rows.find(r=>r.name===selected);
    return {training_queries:window,selected_on_train:selected,test_oracle:oracle.name,selected_test_cost:cost(chosen),oracle_test_cost:cost(oracle),baseline_test_cost:cost(baseline),regret_bytes:cost(chosen)-cost(oracle)};
  });
}
export function placementStudy(records,label){
  if(!Array.isArray(records)||!records.length||records.length>LIMITS.records)fail('records');
  const config=placementConfig(label);
  const {privateKey,publicKey}=generateKeyPairSync('ed25519'),variants=layouts(records,privateKey);
  const train=makeTrace(records.length,config.profile,config.train_seed,384);
  const evaluation=makeTrace(records.length,config.profile,config.test_seed,24);
  const cases=capacities.map(capacity=>{
    const rows=[...variants].map(([name,layout])=>({name,stored_bytes:layout.storedBytes,
      training:replayTrace(records,layout,publicKey,train,capacity,STUDY_WINDOWS),
      test:replayTrace(records,layout,publicKey,evaluation,capacity)}));
    return {cache_capacity_bytes:capacity,layouts:rows,decisions:studyDecisions(rows)};
  });
  const report={label,...config,records:records.length,all_exact_roundtrip:true,equally_authenticated:true,ephemeral_test_key:true,
    training_windows:[...STUDY_WINDOWS],evaluation_queries:24,layout_query_executions:7344,
    objective:'stored bytes once + expected logical fetch bytes over 24 queries; equal weights',cases};
  validatePlacementStudy(report,label);
  return report;
}
export function validatePlacementStudy(report,label){
  assert.equal(report.label,label);
  for(const [k,v] of Object.entries(placementConfig(label)))assert.equal(report[k],v);
  assert.ok(Number.isSafeInteger(report.records)&&report.records>0&&report.records<=LIMITS.records);
  for(const k of ['all_exact_roundtrip','equally_authenticated','ephemeral_test_key'])assert.equal(report[k],true);
  assert.deepEqual(report.training_windows,[...STUDY_WINDOWS]);
  assert.equal(report.evaluation_queries,24);assert.equal(report.layout_query_executions,7344);
  assert.deepEqual(report.cases.map(c=>c.cache_capacity_bytes),[...capacities]);
  const metrics=(m,n,cap)=>{
    assert.equal(m.queries,n);
    for(const k of ['logical_bytes','requested_records','cache_hits','object_fetches','evictions','cache_peak_bytes'])assert.ok(Number.isSafeInteger(m[k])&&m[k]>=0);
    assert.ok(m.cache_peak_bytes<=cap);
    assert.ok(m.requested_records>=n&&m.requested_records<=n*report.records);
    if(!cap)assert.equal(m.cache_hits,0);
  };
  for(const c of report.cases){
    assert.deepEqual(c.layouts.map(r=>r.name),names);
    for(const r of c.layouts){
      assert.ok(Number.isSafeInteger(r.stored_bytes)&&r.stored_bytes>0);
      let previous=0;
      for(const n of STUDY_WINDOWS){metrics(r.training[n],n,c.cache_capacity_bytes);assert.ok(r.training[n].logical_bytes>=previous);previous=r.training[n].logical_bytes;}
      metrics(r.test,24,c.cache_capacity_bytes);
    }
    assert.deepEqual(c.decisions,studyDecisions(c.layouts));
  }
  return true;
}
