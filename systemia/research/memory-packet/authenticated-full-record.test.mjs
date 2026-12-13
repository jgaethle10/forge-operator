import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { encodeFullRecords, reconstructFullRecords } from './authenticated-full-record.mjs';
const trusted=generateKeyPairSync('ed25519'),attacker=generateKeyPairSync('ed25519');
const records=[{id:'one',payload:'same segment'},{id:'two',payload:'same segment'}];
const encode=()=>encodeFullRecords(records,trusted.privateKey);
const raw=a=>Buffer.from(JSON.stringify(a));
const read=(a,pin=a.manifestPin,key=trusted.publicKey)=>reconstructFullRecords(raw(a),key,pin);
test('authenticated full-record exact roundtrip',()=>assert.deepEqual(read(encode()),records));
test('altered payload rejected',()=>{const a=encode();a.payloads[0].payload='changed';assert.throws(()=>read(a),/record_digest/);});
test('wrong record substitution rejected',()=>{const a=encode();a.payloads[0]=a.payloads[1];assert.throws(()=>read(a),/record_identity|record_digest/);});
test('attacker key rejected',()=>{const a=encodeFullRecords(records,attacker.privateKey);assert.throws(()=>read(a),/manifest_signature/);});
test('different valid signed manifest rejected by independent pin',()=>{const a=encode(),b=encodeFullRecords([{id:'one',payload:'other'}],trusted.privateKey);assert.throws(()=>read(b,a.manifestPin),/manifest_pin/);});
test('missing independent pin rejected',()=>{const a=encode();assert.throws(()=>reconstructFullRecords(raw(a),trusted.publicKey,null),/external_pin_required/);});
test('duplicate identities rejected at encoding',()=>assert.throws(()=>encodeFullRecords([records[0],records[0]],trusted.privateKey),/record_identity/));

test('full-record canonical JSON required',()=>{const a=encode();assert.throws(()=>reconstructFullRecords(Buffer.from(JSON.stringify(a,null,2)),trusted.publicKey,a.manifestPin),/noncanonical_json/);});
test('full-record artifact pin must match independent pin',()=>{const a=encode();a.manifestPin='0'.repeat(64);assert.throws(()=>read(a),/manifest_pin/);});
test('full-record decoder rejects unknown fields',()=>{const a=encode();a.extra=true;assert.throws(()=>read(a),/format|noncanonical_json/);});
test('full-record payload rejects unknown fields',()=>{const a=encode();a.payloads[0].extra='ignored';assert.throws(()=>read(a),/record_identity|noncanonical_json/);});
test('full-record encoder rejects unbound fields',()=>assert.throws(()=>encodeFullRecords([{...records[0],extra:'ignored'}],trusted.privateKey),/record_format/));

test('full-record decoder rejects private keys in verifier slot',()=>{const a=encode();assert.throws(()=>reconstructFullRecords(raw(a),trusted.privateKey,a.manifestPin),/key_type/);});
