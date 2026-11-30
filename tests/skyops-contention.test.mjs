import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {openSkyOpsStore} from '../systemia/skyops/store.mjs';
const run=promisify(execFile);

test('two separate processes racing for one space produce one winner and one sold-out receipt',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'skyops-contention-'));fs.chmodSync(dir,0o700);
 const databasePath=path.join(dir,'skyops.sqlite');
 try{
  const seed=openSkyOpsStore({databasePath});
  seed.configureFacility({tenant_key:'operator-one',facility_key:'sea-lot',capacity:1,
   timezone:'America/Los_Angeles',rate_cents_per_day:1299,access_fee_cents:0,
   tax_basis_points:0,created_at:'2026-11-30T08:00:00Z'});
  seed.close();
  const worker=path.resolve('tests/fixtures/skyops-concurrent-booker.mjs');
  const attempts=await Promise.all([run(process.execPath,[worker,databasePath,'1']),
   run(process.execPath,[worker,databasePath,'2'])]);
  const results=attempts.map(item=>JSON.parse(item.stdout));
  assert.equal(results.filter(item=>item.accepted).length,1);
  assert.equal(results.filter(item=>!item.accepted&&item.reason==='sold_out').length,1);
  const verify=openSkyOpsStore({databasePath});
  const actor={active:true,role:'manager',tenant_key:'operator-one',facility_keys:['sea-lot']};
  assert.equal(verify.listReservations({actor,tenant_key:'operator-one',facility_key:'sea-lot'}).length,1);
  assert.equal(verify.listAudit({actor,tenant_key:'operator-one',facility_key:'sea-lot'}).length,1);
  const backupDir=path.join(dir,'backup');fs.mkdirSync(backupDir,{mode:0o700});
  const receipt=verify.createBackup({backupPath:path.join(backupDir,'skyops.snapshot.sqlite')});
  assert.equal(receipt.reservations,1);assert.equal(receipt.mode,0o600);
  assert.match(receipt.sha256,/^[a-f0-9]{64}$/);assert.ok(receipt.bytes>0);
  verify.close();
  const restored=openSkyOpsStore({databasePath:path.join(backupDir,'skyops.snapshot.sqlite')});
  assert.equal(restored.listReservations({actor,tenant_key:'operator-one',facility_key:'sea-lot'}).length,1);
  restored.close();
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
