import { createHash, createPublicKey, sign, verify } from 'node:crypto';

const schema='evercraft.research.memory-keyring.v1';
const MAX_BYTES=1024*1024,MAX_KEYS=64;
const fail=code=>{throw new Error(code);};
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exactKeys=(v,keys)=>isObject(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const validId=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
const validDigest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const compare=(a,b)=>a<b?-1:a>b?1:0;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const isoTime=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString()===v;
const canonical=value=>Buffer.from(JSON.stringify(value),'utf8');

export function publicKeyFingerprint(publicKey){
  if(publicKey?.type!=='public'||publicKey.asymmetricKeyType!=='ed25519')fail('root_key_type');
  return sha(publicKey.export({format:'der',type:'spki'}));
}

export function encodeKeyring({revision,keys,revokedKeyIds=[]},rootPrivateKey){
  if(rootPrivateKey?.type!=='private'||rootPrivateKey.asymmetricKeyType!=='ed25519')fail('root_key_type');
  if(!Number.isSafeInteger(revision)||revision<1)fail('revision');
  if(!Array.isArray(keys)||!keys.length||keys.length>MAX_KEYS||!Array.isArray(revokedKeyIds)||revokedKeyIds.length>MAX_KEYS)fail('key_budget');
  const rootPublicKey=createPublicKey(rootPrivateKey),rootFingerprint=publicKeyFingerprint(rootPublicKey);
  const seen=new Set(),seenPublicKeys=new Set();
  const normalized=keys.map(k=>{
    if(!exactKeys(k,['keyId','publicKey','notBefore','notAfter'])||!validId(k.keyId)||seen.has(k.keyId))fail('key_record');
    seen.add(k.keyId);
    if(k.publicKey?.type!=='public'||k.publicKey.asymmetricKeyType!=='ed25519')fail('signing_key_type');
    const publicFingerprint=publicKeyFingerprint(k.publicKey);
    if(publicFingerprint===rootFingerprint)fail('root_signing_key_separation');
    if(seenPublicKeys.has(publicFingerprint))fail('duplicate_signing_key');
    seenPublicKeys.add(publicFingerprint);
    if(!isoTime(k.notBefore)||!isoTime(k.notAfter)||Date.parse(k.notBefore)>=Date.parse(k.notAfter))fail('key_validity');
    return {keyId:k.keyId,publicKeySpki:k.publicKey.export({format:'der',type:'spki'}).toString('base64'),notBefore:k.notBefore,notAfter:k.notAfter};
  }).sort((a,b)=>compare(a.keyId,b.keyId));
  const revoked=[...revokedKeyIds];
  if(revoked.some(id=>!validId(id))||new Set(revoked).size!==revoked.length)fail('revocation_record');
  revoked.sort(compare);
  const body={schema,revision,rootFingerprint,keys:normalized,revokedKeyIds:revoked};
  const signature=sign(null,canonical(body),rootPrivateKey).toString('hex');
  const raw=canonical({...body,signature});
  if(raw.length>MAX_BYTES)fail('keyring_budget');
  return raw;
}

// Both the root fingerprint and whole-bundle pin must be retained outside the
// keyring. expectedRevision must come from durable monotonic state to prevent
// rollback to an older, still-valid root-signed keyring.
export function resolveSigningKey(raw,rootPublicKey,{expectedRootFingerprint,expectedBundlePin,expectedRevision,keyId,now=Date.now()}){
  if(!Buffer.isBuffer(raw)||raw.length>MAX_BYTES)fail('keyring_budget');
  if(rootPublicKey?.type!=='public'||rootPublicKey.asymmetricKeyType!=='ed25519')fail('root_key_type');
  if(!validDigest(expectedRootFingerprint)||!validDigest(expectedBundlePin))fail('external_trust_anchor_required');
  if(!Number.isSafeInteger(expectedRevision)||expectedRevision<1)fail('external_revision_required');
  if(!validId(keyId))fail('key_id');
  const source=new TextDecoder('utf-8',{fatal:true}).decode(raw);
  const bundle=JSON.parse(source);
  if(JSON.stringify(bundle)!==source)fail('noncanonical_keyring');
  if(!exactKeys(bundle,['schema','revision','rootFingerprint','keys','revokedKeyIds','signature'])||
     bundle.schema!==schema||!Array.isArray(bundle.keys)||!Array.isArray(bundle.revokedKeyIds))fail('keyring_format');
  if(bundle.revision!==expectedRevision)fail('keyring_rollback');
  if(sha(raw)!==expectedBundlePin)fail('keyring_pin');
  const actualRootFingerprint=publicKeyFingerprint(rootPublicKey);
  if(actualRootFingerprint!==expectedRootFingerprint||bundle.rootFingerprint!==expectedRootFingerprint)fail('root_fingerprint');
  if(typeof bundle.signature!=='string'||!/^[a-f0-9]{128}$/.test(bundle.signature))fail('keyring_signature');
  const {signature,...body}=bundle;
  if(!verify(null,canonical(body),rootPublicKey,Buffer.from(signature,'hex')))fail('keyring_signature');
  if(!bundle.keys.length||bundle.keys.length>MAX_KEYS||bundle.revokedKeyIds.length>MAX_KEYS)fail('key_budget');
  const revoked=new Set();let previousRevoked='';
  for(const id of bundle.revokedKeyIds){if(!validId(id)||revoked.has(id))fail('revocation_record');if(previousRevoked&&compare(previousRevoked,id)>=0)fail('revocation_order');revoked.add(id);previousRevoked=id;}
  if(revoked.has(keyId))fail('key_revoked');
  const seen=new Set(),seenPublicKeys=new Set();let selected=null,previousKeyId='';
  for(const item of bundle.keys){
    if(!exactKeys(item,['keyId','publicKeySpki','notBefore','notAfter'])||!validId(item.keyId)||seen.has(item.keyId)||
       typeof item.publicKeySpki!=='string'||!isoTime(item.notBefore)||!isoTime(item.notAfter)||
       Date.parse(item.notBefore)>=Date.parse(item.notAfter))fail('key_record');
    if(previousKeyId&&compare(previousKeyId,item.keyId)>=0)fail('key_order');
    seen.add(item.keyId);previousKeyId=item.keyId;
    const der=Buffer.from(item.publicKeySpki,'base64');
    if(!der.length||der.toString('base64')!==item.publicKeySpki)fail('key_encoding');
    const publicKey=createPublicKey({key:der,format:'der',type:'spki'});
    if(publicKey.asymmetricKeyType!=='ed25519')fail('signing_key_type');
    if(!publicKey.export({format:'der',type:'spki'}).equals(der))fail('key_encoding');
    const fingerprint=publicKeyFingerprint(publicKey);
    if(seenPublicKeys.has(fingerprint))fail('duplicate_signing_key');
    seenPublicKeys.add(fingerprint);
    if(item.keyId===keyId)selected={publicKey,notBefore:Date.parse(item.notBefore),notAfter:Date.parse(item.notAfter)};
  }
  if(!selected)fail('key_not_found');
  const nowMs=now instanceof Date?now.getTime():now;
  if(!Number.isFinite(nowMs)||nowMs<selected.notBefore||nowMs>=selected.notAfter)fail('key_outside_validity');
  return {keyId,publicKey:selected.publicKey,revision:bundle.revision,rootFingerprint:actualRootFingerprint,bundlePin:expectedBundlePin};
}
