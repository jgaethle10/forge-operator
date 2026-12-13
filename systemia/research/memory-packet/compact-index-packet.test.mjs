import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { encodeCompact, reconstructCompact } from './compact-index-packet.mjs';
import { LIMITS } from './authenticated-packet.mjs';
const trusted=generateKeyPairSync('ed25519'),attacker=generateKeyPairSync('ed25519');
const a={id:'a',payload:'Root mission: 0123456789abcdef01234567 shared'};
const b={id:'b',payload:'Root mission: 0123456789abcdef01234567 shared'};
const c={id:'c',payload:'Root mission: fedcba9876543210fedcba98 unique'};
const encode=records=>encodeCompact(records,trusted.privateKey);
const raw=x=>Buffer.from(JSON.stringify(x));
const read=(x,pin=x.manifestPin,key=trusted.publicKey)=>reconstructCompact(raw(x),key,pin);
test('exact roundtrip and shared chunk index',()=>{const x=encode([a,b,c]);assert.deepEqual(read(x),[a,b,c]);assert.equal(x.chunks.length,2);assert.deepEqual(x.packets.map(p=>p.refs),[[0],[0],[1]]);});
test('out-of-range reference rejected',()=>{const x=encode([a]);x.packets[0].refs[0]=99;assert.throws(()=>read(x),/missing_reference/);});
test('boolean and fractional references rejected',()=>{for(const index of [true,0.5,'0']){const x=encode([a]);x.packets[0].refs[0]=index;assert.throws(()=>read(x),/missing_reference/);}});
test('wrong valid chunk index fails reconstructed record digest',()=>{const x=encode([a,c]);x.packets[0].refs[0]=x.packets[1].refs[0];assert.throws(()=>read(x),/record_digest/);});
test('altered chunk rejected by SHA-256',()=>{const x=encode([a]);x.chunks[0].payload='altered';assert.throws(()=>read(x),/chunk_digest/);});
test('duplicate digest entries rejected',()=>{const x=encode([a,c]);x.chunks[1].sha256=x.chunks[0].sha256;assert.throws(()=>read(x),/duplicate_chunk/);});
test('unused chunk rejected',()=>{const x=encode([a]);x.chunks.push({sha256:'0'.repeat(64),payload:'unused'});assert.throws(()=>read(x),/chunk_digest|unused_chunk/);});
test('attacker signing key rejected',()=>{const x=encodeCompact([a],attacker.privateKey);assert.throws(()=>read(x),/manifest_signature/);});
test('wrong independent pin rejected',()=>{const x=encode([a]);assert.throws(()=>read(x,'0'.repeat(64)),/manifest_pin/);});
test('missing independent pin rejected',()=>{const x=encode([a]);assert.throws(()=>reconstructCompact(raw(x),trusted.publicKey,null),/external_pin_required/);});
test('altered packet identity rejected',()=>{const x=encode([a]);x.packets[0].id='other';assert.throws(()=>read(x),/record_identity|record_digest/);});
test('duplicate record IDs rejected at encode',()=>assert.throws(()=>encode([a,a]),/record_identity/));
test('16 references accepted and 17 rejected',()=>{const marker='Root mission: 0123456789abcdef01234567 ';const good=encode([{id:'many',payload:marker.repeat(16)}]);assert.equal(read(good)[0].payload,marker.repeat(16));assert.throws(()=>encode([{id:'many',payload:marker.repeat(17)}]),/reference_budget/);});
test('UTF-16 reconstruction limit enforced',()=>{const payload='界'.repeat(LIMITS.units);const x=encode([{id:'wide',payload}]);assert.equal(read(x)[0].payload,payload);const y=encode([{id:'small',payload:'x'}]);y.packets[0].refs=Array(17).fill(0);assert.throws(()=>read(y),/reference_budget/);});
test('artifact byte limit enforced before parse',()=>assert.throws(()=>reconstructCompact(Buffer.alloc(LIMITS.artifactBytes+1),trusted.publicKey,'0'.repeat(64)),/artifact_budget/));
test('invalid UTF-8 rejected',()=>assert.throws(()=>reconstructCompact(Buffer.from([0xff]),trusted.publicKey,'0'.repeat(64))));

test('noncanonical whitespace JSON rejected',()=>{const x=encode([a]);assert.throws(()=>reconstructCompact(Buffer.from(JSON.stringify(x,null,2)),trusted.publicKey,x.manifestPin),/noncanonical_json/);});
test('duplicate JSON keys rejected before semantic interpretation',()=>{const x=encode([a]);const source=raw(x).toString('utf8').replace('"chunks":[','"chunks":[],"chunks":[');assert.throws(()=>reconstructCompact(Buffer.from(source),trusted.publicKey,x.manifestPin),/noncanonical_json/);});
test('unknown top-level fields rejected',()=>{const x=encode([a]);x.extra='ignored';assert.throws(()=>read(x),/format|noncanonical_json/);});
test('unknown chunk fields rejected',()=>{const x=encode([a]);x.chunks[0].extra='ignored';assert.throws(()=>read(x),/chunk_format|noncanonical_json/);});
test('unknown packet and manifest fields rejected',()=>{const x=encode([a]);x.packets[0].extra='ignored';assert.throws(()=>read(x),/record_identity|noncanonical_json/);const y=encode([a]);y.manifest.extra='ignored';assert.throws(()=>read(y),/format|noncanonical_json/);});
test('artifact manifestPin must agree with independent pin',()=>{const x=encode([a]);x.manifestPin='0'.repeat(64);assert.throws(()=>read(x),/manifest_pin/);});
test('encoder rejects records with ignored extra fields',()=>assert.throws(()=>encode([{...a,unbound:'data'}]),/record_format/));
test('encoder rejects null or array records cleanly',()=>{for(const record of [null,[], 'text'])assert.throws(()=>encode([record]),/record_format/);});

test('deterministic one-byte corruption sweep rejects every altered artifact',()=>{
  const x=encode([a,b,c]),bytes=raw(x);
  for(let i=0;i<bytes.length;i++){
    const damaged=Buffer.from(bytes);
    damaged[i]^=1;
    assert.throws(()=>reconstructCompact(damaged,trusted.publicKey,x.manifestPin),undefined,`byte offset ${i}`);
  }
});
test('deterministic truncation sweep rejects every incomplete artifact',()=>{
  const x=encode([a,b,c]),bytes=raw(x);
  for(let end=0;end<bytes.length;end++){
    assert.throws(()=>reconstructCompact(bytes.subarray(0,end),trusted.publicKey,x.manifestPin),undefined,`truncation offset ${end}`);
  }
});
test('valid varied Unicode payloads reconstruct byte-for-byte',()=>{
  const varied=Array.from({length:64},(_,i)=>({
    id:'unicode-'+i,
    payload:'Root mission: '+i.toString(16).padStart(24,'0')+' '+['雪','🧬','e\u0301','é','\n','\t','quotes " and slash \\'][i%7].repeat(i+1)
  }));
  assert.deepEqual(read(encode(varied)),varied);
});

test('compact decoder rejects private keys in verifier slot',()=>{const x=encode([a]);assert.throws(()=>reconstructCompact(raw(x),trusted.privateKey,x.manifestPin),/key_type/);});
