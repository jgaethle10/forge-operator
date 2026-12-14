import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { encodeCompact, reconstructCompact } from './compact-index-packet.mjs';
import { encodeKeyring, publicKeyFingerprint, resolveSigningKey } from './trust-keyring.mjs';

const root=generateKeyPairSync('ed25519');
const signerA=generateKeyPairSync('ed25519');
const signerB=generateKeyPairSync('ed25519');
const attacker=generateKeyPairSync('ed25519');
const rsa=generateKeyPairSync('rsa',{modulusLength:2048});
const records=[{id:'trusted-record',payload:'Root mission: 0123456789abcdef01234567 signed and recoverable'}];
const now=Date.now();
const before=new Date(now-60_000).toISOString();
const after=new Date(now+86_400_000).toISOString();
const expiredBefore=new Date(now-172_800_000).toISOString();
const expiredAfter=new Date(now-86_400_000).toISOString();
const futureBefore=new Date(now+86_400_000).toISOString();
const futureAfter=new Date(now+172_800_000).toISOString();
const sha=raw=>createHash('sha256').update(raw).digest('hex');
const bundle=(revision,keys,revokedKeyIds=[])=>encodeKeyring({revision,keys,revokedKeyIds},root.privateKey);
const trust=(raw,keyId,options={})=>resolveSigningKey(raw,options.rootPublicKey??root.publicKey,{
  expectedRootFingerprint:options.rootFingerprint??publicKeyFingerprint(root.publicKey),
  expectedBundlePin:options.pin??sha(raw),
  expectedRevision:options.revision??1,
  keyId,now:options.now??now
});
const key=(keyId,publicKey,notBefore=before,notAfter=after)=>({keyId,publicKey,notBefore,notAfter});

test('root-anchored keyring resolves delegated signer and verifies packet',()=>{
  const raw=bundle(1,[key('signer-a',signerA.publicKey)]);
  const resolved=trust(raw,'signer-a');
  const packet=encodeCompact(records,signerA.privateKey);
  assert.deepEqual(reconstructCompact(Buffer.from(JSON.stringify(packet)),resolved.publicKey,packet.manifestPin),records);
  assert.equal(resolved.revision,1);
});
test('root-signed rotation activates new signer and revokes old signer',()=>{
  const raw=bundle(2,[key('signer-a',signerA.publicKey),key('signer-b',signerB.publicKey)],['signer-a']);
  assert.throws(()=>trust(raw,'signer-a',{revision:2}),/key_revoked/);
  assert.equal(trust(raw,'signer-b',{revision:2}).keyId,'signer-b');
});
test('wrong root key rejected',()=>{
  const raw=bundle(1,[key('signer-a',signerA.publicKey)]);
  assert.throws(()=>trust(raw,'signer-a',{rootPublicKey:attacker.publicKey}),/root_fingerprint/);
});
test('wrong external root fingerprint rejected',()=>{
  const raw=bundle(1,[key('signer-a',signerA.publicKey)]);
  assert.throws(()=>trust(raw,'signer-a',{rootFingerprint:'0'.repeat(64)}),/root_fingerprint/);
});
test('wrong independent bundle pin rejected',()=>{
  const raw=bundle(1,[key('signer-a',signerA.publicKey)]);
  assert.throws(()=>trust(raw,'signer-a',{pin:'0'.repeat(64)}),/keyring_pin/);
});
test('old signed keyring rejected by external monotonic revision',()=>{
  const raw=bundle(1,[key('signer-a',signerA.publicKey)]);
  assert.throws(()=>trust(raw,'signer-a',{revision:2}),/keyring_rollback/);
});
test('missing external revision rejected',()=>{
  const raw=bundle(1,[key('signer-a',signerA.publicKey)]);
  assert.throws(()=>resolveSigningKey(raw,root.publicKey,{
    expectedRootFingerprint:publicKeyFingerprint(root.publicKey),expectedBundlePin:sha(raw),keyId:'signer-a'
  }),/external_revision_required/);
});
test('expired signer rejected',()=>{
  const raw=bundle(1,[key('signer-a',signerA.publicKey,expiredBefore,expiredAfter)]);
  assert.throws(()=>trust(raw,'signer-a'),/key_outside_validity/);
});
test('not-yet-valid signer rejected',()=>{
  const raw=bundle(1,[key('signer-a',signerA.publicKey,futureBefore,futureAfter)]);
  assert.throws(()=>trust(raw,'signer-a'),/key_outside_validity/);
});
test('unknown signer rejected',()=>{
  const raw=bundle(1,[key('signer-a',signerA.publicKey)]);
  assert.throws(()=>trust(raw,'unknown'),/key_not_found/);
});
test('tampered signed keyring rejected',()=>{
  const raw=bundle(1,[key('signer-a',signerA.publicKey)]);
  const damaged=Buffer.from(raw);damaged[damaged.length-4]^=1;
  assert.throws(()=>trust(damaged,'signer-a'),/keyring_pin|keyring_signature|noncanonical_keyring/);
});
test('noncanonical keyring JSON rejected',()=>{
  const raw=bundle(1,[key('signer-a',signerA.publicKey)]);
  assert.throws(()=>trust(Buffer.from(JSON.stringify(JSON.parse(raw),null,2)),'signer-a'),/keyring_pin|noncanonical_keyring/);
});
test('duplicate signer IDs rejected at creation',()=>{
  assert.throws(()=>bundle(1,[key('same',signerA.publicKey),key('same',signerB.publicKey)]),/key_record/);
});
test('duplicate revocations rejected at creation',()=>{
  assert.throws(()=>bundle(1,[key('signer-a',signerA.publicKey)],['signer-a','signer-a']),/revocation_record/);
});
test('private signing key rejected from delegated public-key slot',()=>{
  assert.throws(()=>bundle(1,[key('signer-a',signerA.privateKey)]),/signing_key_type/);
});
test('private root key required for keyring creation',()=>{
  assert.throws(()=>encodeKeyring({revision:1,keys:[key('signer-a',signerA.publicKey)]},root.publicKey),/root_key_type/);
});
test('non-Ed25519 root key rejected',()=>{
  assert.throws(()=>publicKeyFingerprint(rsa.publicKey),/root_key_type/);
});
test('key validity timestamps must be ordered canonical UTC ISO',()=>{
  assert.throws(()=>bundle(1,[key('signer-a',signerA.publicKey,after,before)]),/key_validity/);
  assert.throws(()=>bundle(1,[key('signer-a',signerA.publicKey,'not-a-date',after)]),/key_validity/);
});
test('revoked signer remains rejected even when key record exists',()=>{
  const raw=bundle(1,[key('signer-a',signerA.publicKey)],['signer-a']);
  assert.throws(()=>trust(raw,'signer-a'),/key_revoked/);
});

test('duplicate public key under alternate signer IDs rejected',()=>{
  assert.throws(()=>bundle(1,[key('alias-a',signerA.publicKey),key('alias-b',signerA.publicKey)]),/duplicate_signing_key/);
});
test('non-Ed25519 delegated signing key rejected',()=>{
  assert.throws(()=>bundle(1,[key('rsa-signer',rsa.publicKey)]),/signing_key_type/);
});

test('root trust anchor cannot also be a delegated packet signer',()=>{
  assert.throws(()=>bundle(1,[key('root-as-signer',root.publicKey)]),/root_signing_key_separation/);
});
