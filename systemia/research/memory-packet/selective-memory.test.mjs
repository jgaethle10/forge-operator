import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync,createHash,sign } from 'node:crypto';
import { buildSelective,openSelective,selectionPlan,selectiveBenchmark } from './selective-memory.mjs';

const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const shared='Root mission: 0123456789abcdef01234567 repeated shared context';
const records=Array.from({length:25},(_,i)=>({id:'record-'+i,payload:shared+'Root mission: '+i.toString(16).padStart(24,'0')+' unique '+i}));
for(const mode of ['full','chunks']){
  test(mode+' retrieves only requested authenticated records',()=>{
    const b=buildSelective(records,mode,privateKey);
    let calls=0;
    const reader=openSelective(b.header,publicKey,b.pin,id=>{calls++;return b.objects.get(id);});
    assert.deepEqual(reader.read(records[7].id),records[7]);
    assert.equal(calls,mode==='full'?1:2);
    assert.equal(reader.metrics().records,1);
    assert.equal(reader.metrics().logical_bytes,reader.metrics().header_bytes+reader.metrics().object_bytes);
    assert.ok(reader.metrics().object_fetches<b.objects.size);
    assert.throws(()=>reader.read('unknown'),/unknown_record/);
  });
  test(mode+' rejects corrupted requested object and missing object',()=>{
    const b=buildSelective(records,mode,privateKey);
    const corrupt=openSelective(b.header,publicKey,b.pin,id=>{const v=Buffer.from(b.objects.get(id));v[0]^=1;return v;});
    assert.throws(()=>corrupt.read(records[0].id),/object_integrity/);
    assert.throws(()=>openSelective(b.header,publicKey,b.pin,()=>undefined).read(records[0].id),/object_integrity/);
  });
}
test('wrong external key, wrong pin, tampered manifest and BOM rejected',()=>{
  const b=buildSelective(records,'chunks',privateKey),other=generateKeyPairSync('ed25519').publicKey;
  const fetch=id=>b.objects.get(id);
  assert.throws(()=>openSelective(b.header,other,b.pin,fetch),/manifest_authentication/);
  assert.throws(()=>openSelective(b.header,publicKey,'0'.repeat(64),fetch),/manifest_authentication/);
  const h=JSON.parse(b.header);h.manifest.entries[0].id='substitute';
  assert.throws(()=>openSelective(Buffer.from(JSON.stringify(h)),publicKey,b.pin,fetch),/manifest_authentication/);
  assert.throws(()=>openSelective(Buffer.concat([Buffer.from([239,187,191]),b.header]),publicKey,b.pin,fetch),/noncanonical_json/);
});
test('signed but misbound object cannot substitute a different record',()=>{
  const b=buildSelective(records,'full',privateKey),h=JSON.parse(b.header);
  h.manifest.entries[0].refs=h.manifest.entries[1].refs;
  const bytes=Buffer.from(JSON.stringify(h.manifest));
  h.signature=sign(null,bytes,privateKey).toString('hex');
  const pin=createHash('sha256').update(bytes).digest('hex');
  const reader=openSelective(Buffer.from(JSON.stringify(h)),publicKey,pin,id=>b.objects.get(id));
  assert.throws(()=>reader.read(records[0].id),/record_integrity/);
});
test('cache reuses shared objects while unrelated corruption remains outside selective verification scope',()=>{
  const b=buildSelective(records,'chunks',privateKey),header=JSON.parse(b.header);
  const unrelated=header.manifest.entries[24].refs.at(-1).id;
  const reader=openSelective(b.header,publicKey,b.pin,id=>id===unrelated?Buffer.alloc(0):b.objects.get(id));
  assert.deepEqual(reader.read(records[0].id),records[0]);
  assert.deepEqual(reader.read(records[1].id),records[1]);
  assert.equal(reader.metrics().object_fetches,3);
  assert.equal(reader.metrics().cache_hits,1);
  assert.throws(()=>reader.read(records[24].id),/object_integrity/);
});
test('fixed ordinal queries and all-record validation include header overhead',()=>{
  assert.deepEqual(selectionPlan(records).map(x=>x.length),[1,5,20,25]);
  const r=selectiveBenchmark(records);
  assert.equal(r.all_exact_roundtrip,true);
  assert.equal(r.queries.at(-1).indexed_chunks.records,25);
  assert.equal(r.queries.at(-1).indexed_full.logical_bytes,r.stored_bytes.indexed_full);
  assert.equal(r.queries.at(-1).indexed_chunks.logical_bytes,r.stored_bytes.indexed_chunks);
  assert.ok(r.queries[0].indexed_chunks.logical_bytes<r.stored_bytes.indexed_chunks);
  assert.ok(!JSON.stringify(r).includes(shared));
});
