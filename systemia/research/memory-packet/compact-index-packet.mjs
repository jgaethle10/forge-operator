import { createHash, sign, verify, createPublicKey } from 'node:crypto';
import { LIMITS } from './authenticated-packet.mjs';
const schema='evercraft.research.memory-packet.v1';
const sha=value=>createHash('sha256').update(value).digest('hex');
const hash=value=>sha(JSON.stringify(value));
const fail=code=>{throw new Error(code);};
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(id);
const validDigest=d=>typeof d==='string'&&/^[a-f0-9]{64}$/.test(d);
const exactKeys=(value,keys)=>isObject(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const manifestBytes=manifest=>Buffer.from(JSON.stringify(manifest),'utf8');
function bounds(payload){if(typeof payload!=='string'||payload.length>LIMITS.units||Buffer.byteLength(payload)>LIMITS.bytes)fail('payload_budget');}
function keyCheck(key){const k=key?.type==='public'?key:createPublicKey(key);if(k.asymmetricKeyType!=='ed25519')fail('key_type');return k;}
function split(payload){const chunks=payload.split(/(?=Root mission:\s*[a-f0-9]{24})/g);if(chunks.length>LIMITS.refs)fail('reference_budget');return chunks;}
export function encodeCompact(records,privateKey){
  if(!Array.isArray(records)||!records.length||records.length>LIMITS.records)fail('record_budget');
  if(privateKey?.type!=='private'||privateKey.asymmetricKeyType!=='ed25519')fail('key_type');
  const chunks=[],indexByDigest=new Map(),packets=[],entries=[],seen=new Set();
  for(const record of records){
    if(!exactKeys(record,['id','payload']))fail('record_format');
    const {id,payload}=record;
    if(!validId(id)||seen.has(id))fail('record_identity');
    seen.add(id);bounds(payload);
    const refs=split(payload).map(chunk=>{
      const digest=hash(chunk);
      if(indexByDigest.has(digest)){
        const index=indexByDigest.get(digest);
        if(chunks[index].payload!==chunk)fail('digest_collision');
        return index;
      }
      const index=chunks.length;
      indexByDigest.set(digest,index);
      chunks.push({sha256:digest,payload:chunk});
      return index;
    });
    packets.push({id,refs});
    entries.push({id,record:hash({id,payload})});
  }
  const manifest={schema,entries},bytes=manifestBytes(manifest);
  const artifact={chunks,packets,manifest,signature:sign(null,bytes,privateKey).toString('hex'),manifestPin:sha(bytes)};
  if(Buffer.byteLength(JSON.stringify(artifact))>LIMITS.artifactBytes)fail('artifact_budget');
  return artifact;
}
// Compact integer references avoid repeating 64-character SHA-256 identifiers.
// Chunk digests remain in the chunk table; signed record digests authenticate
// the reconstructed sequence, while the external pin authenticates the manifest.
export function reconstructCompact(raw,trustedPublicKey,expectedPin){
  if(!Buffer.isBuffer(raw)||raw.length>LIMITS.artifactBytes)fail('artifact_budget');
  if(!validDigest(expectedPin))fail('external_pin_required');
  const source=new TextDecoder('utf-8',{fatal:true}).decode(raw);
  const a=JSON.parse(source);
  // Canonical JSON prevents duplicate-key and alternate-encoding ambiguity.
  if(JSON.stringify(a)!==source)fail('noncanonical_json');
  if(!exactKeys(a,['chunks','packets','manifest','signature','manifestPin'])||
     !Array.isArray(a.chunks)||!Array.isArray(a.packets)||
     !exactKeys(a.manifest,['schema','entries'])||
     a.manifest.schema!==schema||!Array.isArray(a.manifest.entries))fail('format');
  if(!a.packets.length||a.packets.length>LIMITS.records||a.packets.length!==a.manifest.entries.length)fail('record_budget');
  if(!a.chunks.length||a.chunks.length>LIMITS.records*LIMITS.refs)fail('dictionary_budget');
  const bytes=manifestBytes(a.manifest);
  if(sha(bytes)!==expectedPin||a.manifestPin!==expectedPin)fail('manifest_pin');
  if(typeof a.signature!=='string'||!/^[a-f0-9]{128}$/.test(a.signature)||!verify(null,bytes,keyCheck(trustedPublicKey),Buffer.from(a.signature,'hex')))fail('manifest_signature');
  const seenDigests=new Set(),chunks=a.chunks.map(c=>{
    if(!exactKeys(c,['sha256','payload'])||!validDigest(c.sha256))fail('chunk_format');
    bounds(c.payload);
    if(seenDigests.has(c.sha256))fail('duplicate_chunk');
    seenDigests.add(c.sha256);
    if(hash(c.payload)!==c.sha256)fail('chunk_digest');
    return c.payload;
  });
  const seenIds=new Set(),used=new Set(),output=[];
  for(let i=0;i<a.packets.length;i++){
    const p=a.packets[i],entry=a.manifest.entries[i];
    if(!exactKeys(p,['id','refs'])||!exactKeys(entry,['id','record'])||
       !validId(p.id)||seenIds.has(p.id)||p.id!==entry.id||!validDigest(entry.record))fail('record_identity');
    seenIds.add(p.id);
    if(!Array.isArray(p.refs)||!p.refs.length||p.refs.length>LIMITS.refs)fail('reference_budget');
    let units=0,bytesUsed=0;const parts=[];
    for(const index of p.refs){
      if(!Number.isSafeInteger(index)||index<0||index>=chunks.length)fail('missing_reference');
      const chunk=chunks[index];
      units+=chunk.length;bytesUsed+=Buffer.byteLength(chunk);
      if(units>LIMITS.units||bytesUsed>LIMITS.bytes)fail('reconstruction_budget');
      parts.push(chunk);used.add(index);
    }
    const payload=parts.join('');
    if(hash({id:p.id,payload})!==entry.record)fail('record_digest');
    output.push({id:p.id,payload});
  }
  if(used.size!==chunks.length)fail('unused_chunk');
  return output;
}
