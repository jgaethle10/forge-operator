import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const script=path.resolve('scripts/client001-monthly-impact.mjs');
test('missing observation state renders unknown, never zero or invented commission',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'client001-report-cli-'));
 try{
  const run=spawnSync(process.execPath,[script,'--month','2026-12',
   '--state-dir',path.join(root,'absent')],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  assert.match(run.stdout,/Page-view signals.*Not evidenced/);
  assert.match(run.stdout,/Evercraft performance-based fee: NOT ESTABLISHED/);
  assert.doesNotMatch(run.stdout,/203\.0\.113\.1|phone|VIN/);
 }finally{fs.rmSync(root,{force:true,recursive:true})}
});
test('CLI accepts only private aggregate file and rejects personal records',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'client001-report-cli-'));
 try{
  const file=path.join(root,'owner.json');
  fs.writeFileSync(file,JSON.stringify([{
   day:'2026-12-04',source:'unknown',source_type:'owner_aggregate',
   stage:'completed_paid',count:2,evidence:'client_reported',
   evidence_ref:'synthetic-owner-report',amount_cents:30000,currency:'USD'
  }]),{mode:0o600});
  const a=spawnSync(process.execPath,[script,'--month','2026-12',
   '--state-dir',path.join(root,'not-observed'),
   '--owner-aggregates',file],{encoding:'utf8'});
  assert.equal(a.status,0,a.stderr);
  assert.match(a.stdout,/paid services: 2/);
  assert.match(a.stdout,/\$300\.00 \(not independently attributable\)/);
  assert.match(a.stdout,/Evercraft verified incremental revenue: NOT ESTABLISHED/);
  fs.writeFileSync(file,JSON.stringify([{phone:'555-0000'}]),{mode:0o600});
  const b=spawnSync(process.execPath,[script,'--month','2026-12',
   '--state-dir',path.join(root,'not-observed'),
   '--owner-aggregates',file],{encoding:'utf8'});
  assert.notEqual(b.status,0);
  assert.match(b.stderr,/CLIENT001_REPORT_HOLD=aggregate_validation_failed/);
  assert.doesNotMatch(b.stderr,/555-0000/);
 }finally{fs.rmSync(root,{force:true,recursive:true})}
});
