#!/usr/bin/env node
// Explicit owner-local online backup, no live-file copying or restore in place.
// SQLite may acquire reader locks; no production logical writes are requested.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {DatabaseSync,backup} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {auditHistory} from './faie-land-history-readonly-audit.mjs';

const NAME='faie-land-history.sqlite';
const HEX=/^[a-f0-9]{64}$/;
const shaFile=file=>{
 const hash=createHash('sha256'),fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const b=Buffer.alloc(256*1024);let n;
  while((n=fs.readSync(fd,b,0,b.length,null))>0)hash.update(b.subarray(0,n));
  return hash.digest('hex');
 }finally{fs.closeSync(fd)}
};
function sync(file){const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
function privateDir(dir){
 if(!path.isAbsolute(dir)||fs.realpathSync(dir)!==dir)throw Error('canonical_private_directory_required');
 const st=fs.lstatSync(dir);
 if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o777)!==0o700)throw Error('private_directory_required');
 return st;
}
function checkpoint(id,hash){
 if(!Number.isSafeInteger(id)||id<1||typeof hash!=='string'||!HEX.test(hash))throw Error('known_checkpoint_required');
 return {checkpointId:id,checkpointHash:hash};
}
function verifyFile(file){
 const s=fs.lstatSync(file);
 if(!s.isFile()||s.nlink!==1||s.uid!==process.getuid()||(s.mode&0o777)!==0o600)
  throw Error('private_regular_file_required');
 return s;
}
function writeReceipt(file,value){
 const fd=fs.openSync(file,'wx',0o600);
 try{fs.writeFileSync(fd,JSON.stringify(value,null,2)+'\n');fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
function independentFile(file,cp){
 verifyFile(file);
 for(const suffix of ['-wal','-shm','-journal'])if(fs.existsSync(file+suffix))throw Error('backup_sidecar_present');
 const fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
 try{
  const h=Buffer.alloc(100);
  if(fs.readSync(fd,h,0,100,0)!==100||h[18]!==1||h[19]!==1)throw Error('backup_not_standalone_rollback_format');
 }finally{fs.closeSync(fd)}
 const result=auditHistory(file,cp);
 if(!result.ok)throw Error('backup_chain_invalid');
 return result;
}
export async function createHistoryBackup(source,parent,id,hash){
 const cp=checkpoint(id,hash),destIdentity=privateDir(parent);
 if(!path.isAbsolute(source)||path.basename(source)!==NAME||fs.realpathSync(source)!==source)
  throw Error('canonical_source_required');
 const initial=fs.lstatSync(source);
 if(!initial.isFile()||initial.nlink!==1||(initial.mode&0o022)!==0)throw Error('unsafe_source');
 if(parent===path.dirname(source)||parent.startsWith(path.dirname(source)+path.sep))throw Error('destination_inside_live_history');
 const before=auditHistory(source,cp);
 if(!before.ok)throw Error('source_checkpoint_or_chain_invalid');
 const free=fs.statfsSync(parent,{bigint:true});
 if(free.bavail*free.bsize<BigInt(initial.size)*3n+64n*1024n*1024n)throw Error('insufficient_backup_space');
 const stage=fs.mkdtempSync(path.join(parent,'faie-history-backup-'));
 fs.chmodSync(stage,0o700);
 const dest=path.join(stage,NAME);
 let complete=false;
 try{
  const empty=fs.openSync(dest,'wx',0o600);fs.closeSync(empty);
  const src=new DatabaseSync(source,{readOnly:true});
  try{
   src.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=5000');
   const start=Date.now();
   await backup(src,dest,{rate:128,progress:()=>{
    if(Date.now()-start>120000)throw Error('backup_time_budget');
   }});
  }finally{src.close()}
  const current=fs.lstatSync(source),p=privateDir(parent);
  if(current.dev!==initial.dev||current.ino!==initial.ino||p.dev!==destIdentity.dev||p.ino!==destIdentity.ino)
   throw Error('source_or_destination_identity_changed');
  // Normalize ONLY the disposable destination into a single-file database.
  const copy=new DatabaseSync(dest);
  try{
   const mode=copy.prepare('PRAGMA journal_mode=DELETE').get();
   if(mode.journal_mode!=='delete')throw Error('backup_journal_mode_failed');
  }finally{copy.close()}
  sync(dest);
  const restored=independentFile(dest,cp);
  if(restored.checked<before.checked)throw Error('backup_older_than_source_audit');
  // Require continuity to the entire pre-backup audited snapshot, not just
  // the historical checkpoint supplied by the operator.
  const prior=auditHistory(dest,{checkpointId:before.last_record_id,checkpointHash:before.tip_sha256});
  if(!prior.ok||!prior.supplied_checkpoint_matched)throw Error('pre_backup_tip_missing');
  const result={schema:'evercraft.faie.private-history-backup.v1',ok:true,
   archive_id:path.basename(stage),bytes:verifyFile(dest).size,sha256:shaFile(dest),
   records:restored.checked,last_record_id:restored.last_record_id,tip_sha256:restored.tip_sha256,
   checkpoint_id:id,checkpoint_sha256:hash,pre_backup_tip_id:before.last_record_id,
   pre_backup_tip_sha256:before.tip_sha256,complete_snapshot_chain_verified:true,
   source_snapshot_continuity_verified:true,standalone_readback_verified:true,
   off_device_verified:false,independent_anchor_verified:false,production_restore_authorized:false};
  sync(stage);writeReceipt(path.join(stage,'COMPLETE.json'),result);sync(stage);sync(parent);
  complete=true;return result;
 }finally{if(!complete)fs.rmSync(stage,{recursive:true,force:true})}
}
export function verifyHistoryBackup(dir,id,hash){
 privateDir(dir);const cp=checkpoint(id,hash),manifest=path.join(dir,'COMPLETE.json');
 if(verifyFile(manifest).size>16384)throw Error('receipt_too_large');
 const r=JSON.parse(fs.readFileSync(manifest,'utf8')),file=path.join(dir,NAME);
 if(r.schema!=='evercraft.faie.private-history-backup.v1'||r.ok!==true||
  r.checkpoint_id!==id||r.checkpoint_sha256!==hash||r.archive_id!==path.basename(dir)||
  !Number.isSafeInteger(r.pre_backup_tip_id)||!HEX.test(r.pre_backup_tip_sha256)||
  !HEX.test(r.sha256)||verifyFile(file).size!==r.bytes||shaFile(file)!==r.sha256)
  throw Error('backup_receipt_or_bytes_mismatch');
 const audited=independentFile(file,cp);
 const prior=auditHistory(file,checkpoint(r.pre_backup_tip_id,r.pre_backup_tip_sha256));
 if(!prior.ok||audited.checked!==r.records||audited.last_record_id!==r.last_record_id||
   audited.tip_sha256!==r.tip_sha256||shaFile(file)!==r.sha256)
  throw Error('backup_receipt_chain_mismatch');
 return {schema:'evercraft.faie.private-history-restore-verification.v1',ok:true,
  records:audited.checked,tip_sha256:audited.tip_sha256,sha256:r.sha256,
  standalone_readback_verified:true,checkpoint_matched:true,
  production_restore_performed:false,off_device_verified:false,independent_anchor_verified:false};
}
async function selfTest(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'faie-backup-test-'));
 const live=path.join(root,'live'),parent=path.join(root,'backup');
 fs.mkdirSync(live,{mode:0o700});fs.mkdirSync(parent,{mode:0o700});
 const source=path.join(live,NAME);let writer;
 try{
  const {openFaieLandHistory}=await import('../systemia/faie/land-history-ledger.mjs');
  writer=openFaieLandHistory({databasePath:source});
  const item={land_id:'region:yakima-wa',source_family:'usgs-water-data-api',
   source_record_id:'fixture-1',category:'official_observation',evidence_state:'OBSERVED',
   event_start:'2026-11-19',time_precision:'day',summary:'Synthetic regional gauge fixture.',
   geography_scope:'official region, not a parcel',source_url:'https://api.waterdata.usgs.gov/fixture'};
  const first=writer.archive(item);writer.archive({...item,source_record_id:'fixture-2'});
  await assert.rejects(createHistoryBackup(source,parent,1,'0'.repeat(64)));
  assert.equal(fs.readdirSync(parent).length,0);
  const result=await createHistoryBackup(source,parent,1,first.entry_sha256);
  assert.equal(result.records,2);assert.equal(result.off_device_verified,false);
  const dir=path.join(parent,result.archive_id);
  writer.archive({...item,source_record_id:'fixture-3'});
  assert.equal(writer.stats().archived_records,3);
  assert.equal(verifyHistoryBackup(dir,1,first.entry_sha256).records,2);
  assert.throws(()=>verifyHistoryBackup(dir,1,'0'.repeat(64)));
  const db=path.join(dir,NAME),fd=fs.openSync(db,'r+');
  try{fs.writeSync(fd,Buffer.from([0]),0,1,0)}finally{fs.closeSync(fd)}
  assert.throws(()=>verifyHistoryBackup(dir,1,first.entry_sha256));
  console.log('FAIE PRIVATE HISTORY BACKUP SELF-TEST PASS');
 }finally{writer?.close();fs.rmSync(root,{recursive:true,force:true})}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{
  const a=process.argv.slice(2);
  if(a.length===1&&a[0]==='--self-test')await selfTest();
  else if(a.length===5&&a[0]==='backup')console.log(JSON.stringify(await createHistoryBackup(a[1],a[2],Number(a[3]),a[4]),null,2));
  else if(a.length===4&&a[0]==='verify')console.log(JSON.stringify(verifyHistoryBackup(a[1],Number(a[2]),a[3]),null,2));
  else throw Error('usage');
 }catch(e){
  console.error(JSON.stringify({ok:false,reason:'backup_or_verification_failed'}));
  if(process.argv.includes('--self-test'))console.error(e);
  process.exitCode=2;
 }
}
