import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {LIMITS} from './authenticated-packet.mjs';
import {privateInputIdentity} from './bounded-private-runner.mjs';

const sha=b=>createHash('sha256').update(b).digest('hex');
export const COHORT_A_PIN='f64d903fb09e04daa8f265a45d5e6d33dfbe9eba8801d5bde4871132ef7cab9e';
const hex=/^[a-f0-9]{64}$/;
function checkRecords(records){
  assert.ok(Array.isArray(records)&&records.length===100);
  const ids=new Set();
  for(const r of records){
    assert.ok(r&&typeof r==='object'&&!Array.isArray(r)&&Object.keys(r).length===2&&Object.hasOwn(r,'id')&&Object.hasOwn(r,'payload'));
    assert.ok(typeof r.id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(r.id)&&!ids.has(r.id));
    assert.ok(typeof r.payload==='string'&&r.payload.length<=LIMITS.units&&Buffer.byteLength(r.payload)<=LIMITS.bytes);
    ids.add(r.id);
  }
  return ids;
}
function fingerprint(records){
  const unique=new Set(),payloads=new Set();let units=0,refs=0;
  for(const r of records){
    units+=r.payload.length;payloads.add(sha(r.payload));
    for(const chunk of r.payload.split(/(?=Root mission:\s*[a-f0-9]{24})/g)){refs++;unique.add(sha(chunk));}
  }
  return {units,refs,unique,payloads};
}
export function inspectCohorts(a,b){
  const ids=checkRecords(a),other=checkRecords(b);
  const overlap=[...other].filter(id=>ids.has(id)).length;
  if(overlap)throw Error('cohort_id_overlap');
  const x=fingerprint(a),y=fingerprint(b);
  return {records_a:a.length,records_b:b.length,overlapping_ids:overlap,
    cohort_b_fingerprint:{utf16_units:y.units,chunk_references:y.refs,unique_chunks:y.unique.size},
    exact_payload_hash_overlap:[...y.payloads].filter(h=>x.payloads.has(h)).length,
    distinct_chunk_hash_overlap:[...y.unique].filter(h=>x.unique.has(h)).length};
}
// Read only an owner-only regular file, checking its exact bytes against the
// caller's precommitted pin. Never return source content from the CLI.
function pinnedRead(file,pin){
  if(!hex.test(pin))throw Error('invalid_pin');
  const s=privateInputIdentity(file);
  const fd=fs.openSync(s.path,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try{
    const before=fs.fstatSync(fd);
    if(!before.isFile()||before.ino!==s.identity.ino||before.dev!==s.identity.dev||before.size!==s.identity.size||before.size>LIMITS.artifactBytes)throw Error('identity_changed');
    const bytes=fs.readFileSync(fd),after=fs.fstatSync(fd);
    if(bytes.length!==before.size||after.size!==before.size||after.mtimeMs!==before.mtimeMs||sha(bytes)!==pin)throw Error('pin_mismatch');
    return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  }finally{fs.closeSync(fd);}
}
function main(){
  const a=process.argv.slice(2);
  if(a.length!==8||a[0]!=='--cohort-a'||a[2]!=='--cohort-b'||a[4]!=='--b-sha256'||a[6]!=='--receipt')throw Error('usage');
  const bpin=a[5];
  if(bpin===COHORT_A_PIN)throw Error('same_input_pin');
  const result=inspectCohorts(pinnedRead(a[1],COHORT_A_PIN),pinnedRead(a[3],bpin));
  const receipt={schema:'evercraft.research.cohort-disjointness.v1',status:'id_disjoint_pinned_inputs',
    ...result,cohort_b_pin_verified:true,cohort_a_pin_verified:true,
    provenance_verified:false,independent_selection_verified:false,
    scope:'Local ID disjointness and exact content pin checks only; payload/chunk overlap counts do not establish independence. Source provenance remains a separate gate.'};
  fs.writeFileSync(a[7],JSON.stringify(receipt,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify(receipt,null,2));
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  try{main();}catch{console.error('Cohort verification rejected input or evidence. No private payload or ID emitted.');process.exitCode=1;}
}
