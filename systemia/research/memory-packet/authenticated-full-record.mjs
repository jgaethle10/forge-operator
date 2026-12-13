import { createHash, sign, verify, createPublicKey } from 'node:crypto';
import { LIMITS } from './authenticated-packet.mjs';
const schema='evercraft.research.memory-packet.v1';
const sha=value=>createHash('sha256').update(value).digest('hex');
const recordHash=record=>sha(JSON.stringify({id:record.id,payload:record.payload}));
const pinBytes=manifest=>Buffer.from(JSON.stringify(manifest),'utf8');
const fail=code=>{throw new Error(code);};
const isObject=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(id);
const exactKeys=(value,keys)=>isObject(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
function keyCheck(key){const k=key?.type==='public'?key:createPublicKey(key);if(k.asymmetricKeyType!=='ed25519')fail('key_type');return k;}
function bounds(payload){if(typeof payload!=='string'||payload.length>LIMITS.units||Buffer.byteLength(payload)>LIMITS.bytes)fail('payload_budget');}
export function encodeFullRecords(records,privateKey){
  if(!Array.isArray(records)||!records.length||records.length>LIMITS.records)fail('record_budget');
  if(privateKey?.type!=='private'||privateKey.asymmetricKeyType!=='ed25519')fail('key_type');
  const seen=new Set(),payloads=[],entries=[];
  for(const record of records){
    if(!exactKeys(record,['id','payload']))fail('record_format');
    if(!validId(record.id)||seen.has(record.id))fail('record_identity');
    seen.add(record.id);bounds(record.payload);
    payloads.push({id:record.id,payload:record.payload});
    entries.push({id:record.id,record:recordHash(record)});
  }
  const manifest={schema,entries},bytes=pinBytes(manifest);
  const artifact={payloads,manifest,signature:sign(null,bytes,privateKey).toString('hex'),manifestPin:sha(bytes)};
  if(Buffer.byteLength(JSON.stringify(artifact))>LIMITS.artifactBytes)fail('artifact_budget');
  return artifact;
}
// Fair storage control: full records, signed manifest, same external pin,
// Ed25519 key type and per-record bounds as the deduplicated packet codec.
export function reconstructFullRecords(raw,trustedPublicKey,expectedPin){
  if(!Buffer.isBuffer(raw)||raw.length>LIMITS.artifactBytes)fail('artifact_budget');
  if(typeof expectedPin!=='string'||!/^[a-f0-9]{64}$/.test(expectedPin))fail('external_pin_required');
  const source=new TextDecoder('utf-8',{fatal:true}).decode(raw);
  const a=JSON.parse(source);
  if(JSON.stringify(a)!==source)fail('noncanonical_json');
  if(!exactKeys(a,['payloads','manifest','signature','manifestPin'])||!Array.isArray(a.payloads)||!exactKeys(a.manifest,['schema','entries'])||a.manifest.schema!==schema||!Array.isArray(a.manifest.entries))fail('format');
  if(!a.payloads.length||a.payloads.length>LIMITS.records||a.payloads.length!==a.manifest.entries.length)fail('record_budget');
  const bytes=pinBytes(a.manifest);
  if(sha(bytes)!==expectedPin||a.manifestPin!==expectedPin)fail('manifest_pin');
  if(typeof a.signature!=='string'||!/^[a-f0-9]{128}$/.test(a.signature)||!verify(null,bytes,keyCheck(trustedPublicKey),Buffer.from(a.signature,'hex')))fail('manifest_signature');
  const seen=new Set(),out=[];
  for(let i=0;i<a.payloads.length;i++){
    const r=a.payloads[i],e=a.manifest.entries[i];
    if(!exactKeys(r,['id','payload'])||!exactKeys(e,['id','record'])||!validId(r.id)||seen.has(r.id)||r.id!==e.id||!/^[a-f0-9]{64}$/.test(e.record))fail('record_identity');
    seen.add(r.id);bounds(r.payload);
    if(recordHash(r)!==e.record)fail('record_digest');
    out.push({id:r.id,payload:r.payload});
  }
  return out;
}
