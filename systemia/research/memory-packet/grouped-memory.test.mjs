import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign} from 'node:crypto';
import {buildGrouped,openGrouped,groupedBenchmark} from './grouped-memory.mjs';
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const records=Array.from({length:23},(_,i)=>({id:'r-'+i,payload:'shared context '.repeat(70)+'unique '+i+' 🚀'}));
for(const size of [2,5,10,20])test('group '+size+' exact partial and tail retrieval',()=>{
  const b=buildGrouped(records,size,privateKey);
  const reader=openGrouped(b.header,publicKey,b.pin,id=>b.objects.get(id));
  assert.deepEqual(reader.read(records[0].id),records[0]);
  assert.equal(reader.metrics().distinct_verified,size);
  assert.equal(reader.metrics().object_fetches,1);
  assert.deepEqual(reader.read(records[1].id),records[1]);
  assert.equal(reader.metrics().object_fetches,1);
  assert.equal(reader.metrics().cache_hits,1);
  for(const r of records)assert.deepEqual(reader.read(r.id),r);
  assert.equal(reader.metrics().distinct_verified,records.length);
  assert.equal(reader.metrics().object_fetches,Math.ceil(records.length/size));
  assert.equal(reader.metrics().object_bytes+b.headerGzip.length,b.storedBytes);
});
test('wrong trust anchors and malformed requests fail closed',()=>{
  const b=buildGrouped(records,5,privateKey);
  const fetch=id=>b.objects.get(id);
  assert.throws(()=>openGrouped(b.header,publicKey,'0'.repeat(64),fetch),/manifest_authentication/);
  assert.throws(()=>openGrouped(b.header,generateKeyPairSync('ed25519').publicKey,b.pin,fetch),/manifest_authentication/);
  assert.throws(()=>openGrouped(b.header,publicKey,b.pin,fetch).read('absent'),/unknown_record/);
  assert.throws(()=>buildGrouped(records,3,privateKey),/configuration/);
});
test('corrupt or missing object cannot return a record',()=>{
  const b=buildGrouped(records,5,privateKey);
  const bad=openGrouped(b.header,publicKey,b.pin,id=>{const x=Buffer.from(b.objects.get(id));x[0]^=1;return x;});
  assert.throws(()=>bad.read(records[0].id),/object_integrity/);
  assert.throws(()=>openGrouped(b.header,publicKey,b.pin,()=>undefined).read(records[0].id),/object_integrity/);
});
test('signed but substituted group digest and invalid offset rejected',()=>{
  const b=buildGrouped(records,5,privateKey);
  const h=JSON.parse(b.header);
  const repin=()=>{
    const bytes=Buffer.from(JSON.stringify(h.manifest));
    h.signature=sign(null,bytes,privateKey).toString('hex');
    return [Buffer.from(JSON.stringify(h)),createHash('sha256').update(bytes).digest('hex')];
  };
  h.manifest.entries[0].offset=1;
  let [header,pin]=repin();
  assert.throws(()=>openGrouped(header,publicKey,pin,id=>b.objects.get(id)),/entry_format/);
  h.manifest.entries[0].offset=0;
  h.manifest.entries[1].record='0'.repeat(64);
  [header,pin]=repin();
  assert.throws(()=>openGrouped(header,publicKey,pin,id=>b.objects.get(id)).read(records[0].id),/record_integrity/);
});
test('locality and complete retrieval accounting, warm repeats fetch nothing',()=>{
  const b=groupedBenchmark(records);
  assert.equal(b.queries.length,8);
  assert.equal(b.all_exact_roundtrip,true);
  const full=b.queries.find(q=>q.requested===records.length);
  for(const [name,layout] of Object.entries(full.layouts)){
    assert.equal(layout.cold_bytes,b.stored_bytes[name]);
    assert.equal(layout.warm_repeat_bytes,0);
    assert.equal(layout.distinct_verified,records.length);
  }
  const spread=b.queries.find(q=>q.pattern==='spread'&&q.requested===5);
  const clustered=b.queries.find(q=>q.pattern==='clustered'&&q.requested===5);
  assert.ok(spread.layouts.group_5.object_fetches>clustered.layouts.group_5.object_fetches);
  assert.equal(clustered.layouts.group_5.distinct_verified,5);
  assert.ok(!JSON.stringify(b).includes(records[0].payload));
});
