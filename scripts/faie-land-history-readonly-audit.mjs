#!/usr/bin/env node
// Owner-local, read-only SQLite snapshot audit. No runtime initialization,
// migration, backfill, network access, or authority to publish or cut over.
// Explicit database path required: the operator must establish its binding.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import os from 'node:os';

const FIELDS=['land_id','source_family','source_record_id','category','evidence_state',
 'event_start','event_end','time_precision','summary','source_url','source_published_at',
 'source_updated_at','geography_scope','usage_rights','metadata_json'];
const sha=s=>createHash('sha256').update(s).digest('hex');
const HEX=/^[a-f0-9]{64}$/;
const MAX_RECORDS=1000000;
const receipt=(fields)=>({schema:'evercraft.faie.readonly-history-audit.v1',
 logical_read_only:true,runtime_binding_verified:false,independent_anchor_verified:false,
 source_truth_verified:false,production_cutover_authorized:false,...fields});

function verifyPath(file){
 if(typeof file!=='string'||!path.isAbsolute(file)||path.basename(file)!=='faie-land-history.sqlite')
  throw Error('explicit_history_database_path_required');
 if(fs.realpathSync(file)!==file)throw Error('noncanonical_database_path');
 const st=fs.lstatSync(file);
 if(!st.isFile()||st.nlink!==1||(st.mode&0o022)!==0)throw Error('unsafe_database_file');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const opened=fs.fstatSync(fd),h=Buffer.alloc(100);
  if(opened.dev!==st.dev||opened.ino!==st.ino)throw Error('database_identity_changed');
  if(fs.readSync(fd,h,0,100,0)!==100||h.subarray(0,16).toString()!=='SQLite format 3\0')
   throw Error('invalid_database_header');
  // Never create WAL/SHM sidecars to inspect an offline WAL database.
  // An active WAL reader can participate in shared-memory locks.
  if(h[18]===2||h[19]===2){
   for(const suffix of ['-wal','-shm']){
    const side=fs.lstatSync(file+suffix);
    if(!side.isFile()||side.nlink!==1||(side.mode&0o022)!==0)
     throw Error('unsafe_or_missing_wal_sidecar');
   }
  }
 }finally{fs.closeSync(fd)}
 return st;
}
export function auditHistory(file,{checkpointId=null,checkpointHash=null}={}){
 if((checkpointId===null)!==(checkpointHash===null)||
  (checkpointId!==null&&(!Number.isSafeInteger(checkpointId)||checkpointId<1||!HEX.test(checkpointHash))))
  throw Error('invalid_checkpoint');
 const identity=verifyPath(file);
 const db=new DatabaseSync(file,{readOnly:true});
 let checked=0,prior='GENESIS',lastId=0,checkpointMatched=false;
 try{
  db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000; BEGIN');
  const count=db.prepare('SELECT COUNT(*) AS n FROM records').get().n;
  if(!Number.isSafeInteger(count)||count<1||count>MAX_RECORDS)
   return receipt({ok:false,reason:'empty_or_out_of_budget_archive',checked});
  const quick=db.prepare('PRAGMA quick_check(1)').all();
  if(quick.length!==1||Object.values(quick[0])[0]!=='ok')
   return receipt({ok:false,reason:'sqlite_quick_check_failed',checked});
  const query='SELECT id,'+FIELDS.join(',')+',payload_sha256,prior_sha256,entry_sha256 FROM records ORDER BY id';
  for(const row of db.prepare(query).iterate()){
   const payload={};
   for(const f of FIELDS)payload[f]=row[f];
   const digest=sha(JSON.stringify(payload)),entry=sha(prior+'\n'+digest);
   if(!Number.isSafeInteger(row.id)||row.id<=lastId||!HEX.test(row.payload_sha256)||
     digest!==row.payload_sha256||row.prior_sha256!==prior||entry!==row.entry_sha256)
    return receipt({ok:false,reason:'record_chain_mismatch',checked,failed_record_id:row.id});
   if(row.id===checkpointId)checkpointMatched=entry===checkpointHash;
   checked++;lastId=row.id;prior=entry;
  }
  const after=fs.lstatSync(file);
  if(after.dev!==identity.dev||after.ino!==identity.ino||checked!==count)
   return receipt({ok:false,reason:'snapshot_identity_or_count_changed',checked});
  if(checkpointId!==null&&!checkpointMatched)
   return receipt({ok:false,reason:'checkpoint_missing_or_mismatched',checked});
  return receipt({ok:true,checked,sqlite_quick_check:true,snapshot_record_count:count,
   last_record_id:lastId,tip_sha256:prior,checkpoint_supplied:checkpointId!==null,
   supplied_checkpoint_matched:checkpointMatched,full_snapshot_chain_verified:true});
 }finally{
  // Closing a read-only transaction releases the SQLite reader snapshot.
  db.close();
 }
}
async function selfTest(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'faie-readonly-audit-'));
 const file=path.join(root,'faie-land-history.sqlite');
 let writer;
 try{
  assert.throws(()=>auditHistory(file));assert.equal(fs.existsSync(file),false);
  writer=new DatabaseSync(file);
  fs.chmodSync(file,0o600);
  writer.exec('CREATE TABLE records(id INTEGER PRIMARY KEY,'+FIELDS.map(f=>f+' TEXT').join(',')+
   ',payload_sha256 TEXT,prior_sha256 TEXT,entry_sha256 TEXT)');
  const insert=writer.prepare('INSERT INTO records VALUES ('+Array(FIELDS.length+4).fill('?').join(',')+')');
  let tip='GENESIS';
  for(let id=1;id<=3;id++){
   const payload=Object.fromEntries(FIELDS.map(f=>[f,f==='metadata_json'?'{}':f==='summary'?'fixture '+id:null]));
   const digest=sha(JSON.stringify(payload)),entry=sha(tip+'\n'+digest);
   insert.run(id,...Object.values(payload),digest,tip,entry);tip=entry;
  }
  writer.close();writer=null;
  const bytes=sha(fs.readFileSync(file));
  const a=auditHistory(file,{checkpointId:3,checkpointHash:tip});
  assert.equal(a.ok,true);assert.equal(a.checked,3);assert.equal(a.tip_sha256,tip);
  assert.equal(a.supplied_checkpoint_matched,true);
  assert.equal(a.independent_anchor_verified,false);assert.equal(sha(fs.readFileSync(file)),bytes);
  assert.equal(auditHistory(file,{checkpointId:3,checkpointHash:'0'.repeat(64)}).ok,false);
  assert.throws(()=>auditHistory(file,{checkpointId:3}));
  const alias=path.join(root,'alias');fs.mkdirSync(alias);
  fs.symlinkSync(file,path.join(alias,path.basename(file)));
  assert.throws(()=>auditHistory(path.join(alias,path.basename(file))));
  writer=new DatabaseSync(file);writer.exec('UPDATE records SET summary=\'tampered\' WHERE id=2');
  assert.equal(auditHistory(file).reason,'record_chain_mismatch');
  writer.exec('UPDATE records SET summary=\'fixture 2\' WHERE id=2; DELETE FROM records WHERE id=3');
  assert.equal(auditHistory(file).ok,true);
  assert.equal(auditHistory(file,{checkpointId:3,checkpointHash:tip}).reason,'checkpoint_missing_or_mismatched');
  writer.exec('PRAGMA journal_mode=WAL');
  writer.exec('UPDATE records SET summary=\'fixture 2\' WHERE id=2');
  assert.equal(auditHistory(file).checked,2);
  writer.close();writer=null;
  console.log('FAIE READONLY HISTORY AUDIT SELF-TEST PASS');
 }finally{writer?.close();fs.rmSync(root,{recursive:true,force:true})}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const args=process.argv.slice(2);
  if(args.length===1&&args[0]==='--self-test')await selfTest();
  else{
   if(args.length!==1&&!(args.length===4&&args[1]==='--checkpoint'))
    throw Error('usage');
   const result=auditHistory(args[0],args.length===4?{checkpointId:Number(args[2]),checkpointHash:args[3]}:{});
   console.log(JSON.stringify(result,null,2));if(!result.ok)process.exitCode=2;
  }
 }catch{
  console.error(JSON.stringify(receipt({ok:false,reason:'audit_input_or_read_failed'})));
  process.exitCode=2;
 }
}
