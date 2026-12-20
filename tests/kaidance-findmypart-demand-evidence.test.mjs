import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {inspectFindMyPartDemand,findMyPartRevenueReviewCandidate} from '../systemia/organism/kaidance-findmypart-demand-evidence.mjs';
import {runCompanyHeartbeat} from '../systemia/organism/kaidance-company-heartbeat-runner.mjs';

const ROOT=fileURLToPath(new URL('../',import.meta.url));
const ref='FMP-1234567890ABCDEF12345678';
function fixture(){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-fmp-private-'));
 fs.chmodSync(directory,0o700);
 const out=path.join(directory,'alert-outbox');
 const receipts=path.join(directory,'alert-receipts');
 fs.mkdirSync(out,{mode:0o700});fs.mkdirSync(receipts,{mode:0o700});
 fs.writeFileSync(path.join(directory,ref+'.enc'),
  'PRIVATE-CUSTOMER-LONG-SERIAL-12345 and customer@example.test',{mode:0o600});
 return {directory,out,receipts};
}
function close(x){fs.rmSync(x.directory,{recursive:true,force:true})}

test('unbound private evidence is unknown, not zero buyers or verified revenue',()=>{
 const x=inspectFindMyPartDemand({directory:''});
 assert.equal(x.source_status,'held_no_owner_private_inbox_binding');
 assert.equal(x.private_inbox_bound,false);
 assert.equal(x.encrypted_record_files_observed,null);
 assert.equal(x.qualified_buyer_count_verified,null);
 assert.equal(x.verified_payments,null);
 assert.equal(x.verified_revenue_usd,null);
 assert.equal(findMyPartRevenueReviewCandidate(x).priority,0);
 assert.equal(findMyPartRevenueReviewCandidate(x).customer_contact_authorized,false);
});

test('private evidence counts only metadata and never reveals contact, exact ref, file path or secrets',()=>{
 const a=fixture();
 try{
  fs.writeFileSync(path.join(a.out,ref+'.json'),'{"note":"private"}',{mode:0o600});
  const x=inspectFindMyPartDemand({directory:a.directory});
  assert.equal(x.source_status,'encrypted_records_metadata_only');
  assert.equal(x.encrypted_record_files_observed,1);
  assert.equal(x.pending_notification_artifacts_observed,1);
  assert.equal(x.owner_ack_artifacts_observed,0);
  assert.equal(x.notification_recovery_review,0);
  assert.equal(x.qualified_buyer_count_verified,null);
  assert.equal(x.verified_revenue_usd,null);
  const json=JSON.stringify({report:x,candidate:findMyPartRevenueReviewCandidate(x)});
  assert.doesNotMatch(json,/customer@example\.test|PRIVATE-CUSTOMER|1234567890ABCDEF12345678/);
  assert.ok(!json.includes(a.directory));
  assert.equal(findMyPartRevenueReviewCandidate(x).action,'review_encrypted_customer_inquiries_on_authorized_owner_host');
  assert.equal(findMyPartRevenueReviewCandidate(x).checkout_authorized,false);
 }finally{close(a)}
});

test('ack file is only a notification artifact, not proof of customer review or payment',()=>{
 const a=fixture();
 try{
  fs.writeFileSync(path.join(a.receipts,ref+'.json'),'{}',{mode:0o600});
  const x=inspectFindMyPartDemand({directory:a.directory});
  assert.equal(x.owner_ack_artifacts_observed,1);
  assert.equal(x.qualified_buyer_count_verified,null);
  assert.equal(x.verified_payments,null);
  assert.equal(x.production_mutated,false);
 }finally{close(a)}
});

test('unsafe file, symlink and permissive directory all fail closed with no partial counts',()=>{
 const a=fixture();
 try{
  fs.chmodSync(path.join(a.directory,ref+'.enc'),0o644);
  assert.equal(inspectFindMyPartDemand({directory:a.directory}).source_status,'held_unsafe_or_unrecognized_encrypted_record');
  fs.unlinkSync(path.join(a.directory,ref+'.enc'));
  fs.symlinkSync('/etc/passwd',path.join(a.directory,ref+'.enc'));
  assert.equal(inspectFindMyPartDemand({directory:a.directory}).source_status,'held_unsafe_or_unrecognized_encrypted_record');
  fs.chmodSync(a.directory,0o755);
  assert.equal(inspectFindMyPartDemand({directory:a.directory}).source_status,'held_inbox_metadata_unavailable_or_unsafe');
 }finally{close(a)}
});

test('existing company heartbeat includes P0 private evidence review but dispatches no worker',()=>{
 const a=fixture();
 const out=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-fmp-heartbeat-'));
 const old=process.env.SYSTEMIA_FINDMYPART_INTAKE_REVIEW_DIR;
 try{
  process.env.SYSTEMIA_FINDMYPART_INTAKE_REVIEW_DIR=a.directory;
  const r=runCompanyHeartbeat({root:ROOT,outDir:out,now:new Date('2026-12-03T23:00:00Z')});
  assert.equal(r.duplicate,false);
  assert.equal(r.report.findmypart_p0.encrypted_record_files_observed,1);
  assert.equal(r.report.findmypart_p0.qualified_buyer_count_verified,null);
  const cand=r.queue.candidates.find(x=>x.lane_key==='findmypart-p0');
  assert.equal(cand.priority,0);
  assert.equal(cand.execution_authorized,false);
  assert.equal(cand.outreach_authorized,false);
  assert.equal(r.queue.no_remote_work_dispatched,true);
  assert.equal(r.mission_snapshot.counts.admitted,0);
  assert.equal(r.report.advancement.production_deployments,0);
 }finally{
  if(old===undefined)delete process.env.SYSTEMIA_FINDMYPART_INTAKE_REVIEW_DIR;
  else process.env.SYSTEMIA_FINDMYPART_INTAKE_REVIEW_DIR=old;
  close(a);fs.rmSync(out,{recursive:true,force:true});
 }
});

test('unsafe notification directories or artifacts are held rather than treated as missing',()=>{
 const a=fixture();
 try{
  fs.chmodSync(a.receipts,0o755);
  const x=inspectFindMyPartDemand({directory:a.directory});
  assert.equal(x.source_status,'held_inbox_metadata_unavailable_or_unsafe');
  assert.equal(x.encrypted_record_files_observed,null);
  fs.chmodSync(a.receipts,0o700);
  fs.symlinkSync('/etc/passwd',path.join(a.receipts,ref+'.json'));
  assert.equal(inspectFindMyPartDemand({directory:a.directory}).private_inbox_bound,false);
 }finally{close(a)}
});
test('hardlinked or empty encrypted records cannot count as observed intake',()=>{
 const a=fixture();
 try{
  const f=path.join(a.directory,ref+'.enc'),link=path.join(a.directory,'hardlink');
  fs.linkSync(f,link);
  assert.equal(inspectFindMyPartDemand({directory:a.directory}).source_status,'held_unsafe_or_unrecognized_encrypted_record');
  fs.unlinkSync(link);fs.truncateSync(f,0);
  assert.equal(inspectFindMyPartDemand({directory:a.directory}).source_status,'held_unsafe_or_unrecognized_encrypted_record');
 }finally{close(a)}
});
test('orphan and overlapping notification artifacts request reconciliation without leaking refs',()=>{
 const a=fixture(),orphan='FMP-'+'A'.repeat(24);
 try{
  for(const dir of [a.out,a.receipts])fs.writeFileSync(path.join(dir,ref+'.json'),'{}',{mode:0o600});
  fs.writeFileSync(path.join(a.out,orphan+'.json'),'{}',{mode:0o600});
  const x=inspectFindMyPartDemand({directory:a.directory});
  assert.equal(x.encrypted_record_files_observed,1);
  assert.equal(x.owner_ack_artifacts_observed,1);
  assert.equal(x.pending_notification_artifacts_observed,0);
  assert.equal(x.overlapping_notification_artifacts_observed,1);
  assert.equal(x.orphan_notification_artifacts_observed,1);
  assert.equal(findMyPartRevenueReviewCandidate(x).action,'reconcile_private_inquiry_notification_artifacts_before_buyer_review');
  assert.ok(!JSON.stringify(x).includes(orphan));
  assert.equal(x.verified_revenue_usd,null);
 }finally{close(a)}
});
test('interrupted inquiry without notification stays P0 recovery review',()=>{
 const a=fixture();
 try{
  const x=inspectFindMyPartDemand({directory:a.directory});
  assert.equal(x.notification_recovery_review,1);
  assert.equal(findMyPartRevenueReviewCandidate(x).priority,0);
  assert.equal(findMyPartRevenueReviewCandidate(x).action,'reconcile_private_inquiry_notification_artifacts_before_buyer_review');
 }finally{close(a)}
});

test('metadata capacity accommodates bounded photo ciphertext but still rejects oversized records and alerts',()=>{
 const a=fixture();
 try{
  const record=path.join(a.directory,ref+'.enc');
  fs.truncateSync(record,Math.ceil(3*512*1024*16/9)+8192);
  const observed=inspectFindMyPartDemand({directory:a.directory});
  assert.equal(observed.encrypted_record_files_observed,1);
  assert.equal(observed.qualified_buyer_count_verified,null);
  fs.truncateSync(record,3*1024*1024+1);
  assert.equal(inspectFindMyPartDemand({directory:a.directory}).source_status,'held_unsafe_or_unrecognized_encrypted_record');
  fs.truncateSync(record,1024);
  const alert=path.join(a.out,ref+'.json');fs.writeFileSync(alert,'{}',{mode:0o600});fs.truncateSync(alert,1024*1024+1);
  assert.equal(inspectFindMyPartDemand({directory:a.directory}).private_inbox_bound,false);
 }finally{close(a)}
});
