#!/usr/bin/env node
// Owner-local disposable recovery drill. Never opens the retained backup writable.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {openFaieLandHistory} from '../systemia/faie/land-history-ledger.mjs';
import {auditHistory} from './faie-land-history-readonly-audit.mjs';
import {createHistoryBackup,verifyHistoryBackup} from './faie-land-history-private-backup.mjs';

const NAME='faie-land-history.sqlite';
const HEX=/^[a-f0-9]{64}$/;
const digest=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const fixture=id=>({
 land_id:'region:synthetic-recovery-drill',source_family:'synthetic-recovery-test',
 source_record_id:id,category:'historical_record',evidence_state:'MODELED',
 event_start:'2026-12-16',time_precision:'day',
 summary:'SYNTHETIC TEST ONLY. Disposable recovery drill.',
 geography_scope:'Synthetic fixture, not real land evidence',
 source_url:'https://www.usgs.gov/',usage_rights:'metadata_only_rights_unverified'
});
function normalizeDisposable(file){
 const db=new DatabaseSync(file);
 try{assert.equal(db.prepare('PRAGMA journal_mode=DELETE').get().journal_mode,'delete')}
 finally{db.close()}
 for(const ext of ['-wal','-shm','-journal'])assert.equal(fs.existsSync(file+ext),false);
}
function drill(dir,expectedBytesHash,checkpointId,checkpointHash){
 assert.match(expectedBytesHash,HEX);assert.match(checkpointHash,HEX);
 assert.ok(Number.isSafeInteger(checkpointId)&&checkpointId>0);
 const source=path.join(dir,NAME),manifest=path.join(dir,'COMPLETE.json');
 const original=verifyHistoryBackup(dir,checkpointId,checkpointHash);
 assert.equal(original.sha256,expectedBytesHash);
 assert.equal(digest(source),expectedBytesHash);
 const manifestHash=digest(manifest);
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'faie-recovery-drill-'));
 const db=path.join(tmp,NAME);let writer;
 try{
  fs.copyFileSync(source,db,fs.constants.COPYFILE_EXCL);fs.chmodSync(db,0o600);
  assert.equal(digest(db),expectedBytesHash);
  const before=auditHistory(db,{checkpointId,checkpointHash});
  assert.equal(before.ok,true);assert.equal(before.checked,original.records);
  assert.equal(before.tip_sha256,original.tip_sha256);
  const tipCheckpoint={checkpointId:before.last_record_id,checkpointHash:before.tip_sha256};
  const item=fixture('synthetic-'+randomUUID());
  writer=openFaieLandHistory({databasePath:db});
  const appended=writer.archive(item);
  assert.equal(appended.action,'archived');assert.ok(appended.id>before.last_record_id);
  const duplicate=writer.archive(item);
  assert.equal(duplicate.action,'deduped');assert.equal(duplicate.id,appended.id);
  assert.equal(duplicate.entry_sha256,appended.entry_sha256);
  assert.equal(writer.stats().archived_records,before.checked+1);
  assert.equal(writer.verifyChain().ok,true);
  writer.close();writer=null;
  writer=openFaieLandHistory({databasePath:db});
  const reopened=writer.verifyChain();
  assert.equal(reopened.ok,true);assert.equal(reopened.checked,before.checked+1);
  assert.equal(reopened.tip_sha256,appended.entry_sha256);
  writer.close();writer=null;
  // Cleanly closed WAL mode may have no sidecars. Normalize the disposable
  // database rather than weakening the live read-only auditor's safeguards.
  normalizeDisposable(db);
  const final=auditHistory(db,tipCheckpoint);
  assert.equal(final.ok,true);assert.equal(final.checked,before.checked+1);
  assert.equal(final.tip_sha256,appended.entry_sha256);
  assert.equal(final.supplied_checkpoint_matched,true);
  assert.equal(digest(source),expectedBytesHash);
  assert.equal(digest(manifest),manifestHash);
  return {schema:'evercraft.faie.isolated-recovery-drill.v1',ok:true,
   restored_records:before.checked,synthetic_records_appended:1,
   duplicate_prevention_verified:true,reopened_records:final.checked,
   original_tip_preserved:true,full_recovered_chain_verified:true,
   retained_backup_unchanged:true,production_restore_performed:false,
   synthetic_fixture_disposable:true};
 }finally{
  writer?.close();fs.rmSync(tmp,{recursive:true,force:true});
 }
}
async function selfTest(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'faie-recovery-test-'));
 let writer;
 try{
  const live=path.join(tmp,'live'),backups=path.join(tmp,'backups');
  fs.mkdirSync(live,{mode:0o700});fs.mkdirSync(backups,{mode:0o700});
  const source=path.join(live,NAME);
  writer=openFaieLandHistory({databasePath:source});
  const first=writer.archive(fixture('fixture-1'));
  writer.archive(fixture('fixture-2'));
  const backup=await createHistoryBackup(source,backups,first.id,first.entry_sha256);
  const dir=path.join(backups,backup.archive_id);
  assert.throws(()=>drill(dir,'0'.repeat(64),first.id,first.entry_sha256));
  const result=drill(dir,backup.sha256,first.id,first.entry_sha256);
  assert.equal(result.restored_records,2);assert.equal(result.reopened_records,3);
  assert.equal(writer.stats().archived_records,2);
  assert.equal(verifyHistoryBackup(dir,first.id,first.entry_sha256).records,2);
  console.log('FAIE ISOLATED RECOVERY DRILL SELF-TEST PASS');
 }finally{writer?.close();fs.rmSync(tmp,{recursive:true,force:true})}
}
try{
 const a=process.argv.slice(2);
 if(a.length===1&&a[0]==='--self-test')await selfTest();
 else if(a.length===4)console.log(JSON.stringify(drill(a[0],a[1],Number(a[2]),a[3]),null,2));
 else throw Error('usage: --self-test OR archive-directory database-sha256 checkpoint-id checkpoint-sha256');
}catch(error){
 console.error(JSON.stringify({ok:false,reason:'recovery_drill_failed'}));
 if(process.argv.includes('--self-test'))console.error(error);
 process.exitCode=2;
}
