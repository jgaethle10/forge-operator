import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {runWorldRadioDevelopment} from '../systemia/organism/kaidance-world-radio-development.mjs';
import {assessRadioSource,RADIO_SOURCE_PATHS} from '../systemia/organism/kaidance-world-radio-source-review.mjs';
import {classifyWorldRadioDevelopmentReceipt,runCompanyHeartbeat}
 from '../systemia/organism/kaidance-company-heartbeat-runner.mjs';
import {planKaidanceNextAction} from '../systemia/organism/kaidance-next-action.mjs';
const config=JSON.parse(fs.readFileSync('registry/kaidance-world-radio-development.v1.json','utf8'));
const T=new Date('2026-12-02T12:00:00.000Z'),A='a'.repeat(40),B='b'.repeat(40);
function pr(head){return {number:1846,state:'open',draft:true,merged:false,
 head:{sha:head,ref:config.expected_head_branch,repo:{full_name:config.github_repository}},
 base:{ref:'main',repo:{full_name:config.github_repository}}};}
function runs(head){return {workflow_runs:config.required_workflows.map((name,i)=>({
 name,head_sha:head,event:'pull_request',status:'completed',conclusion:'success',
 created_at:'2026-12-02T11:59:0'+i+'Z'
}))};}
function reviewer(head_sha){
 const code={
 'public/worlds/world-radio-core.mjs':
  "function safeStreamUrl(raw){if(url.protocol!=='https:'||url.username||url.password)return null;if(!host.includes('.')||host.endsWith('.home.arpa'))return null;}",
 'public/worlds/world-radio.mjs':
  "fetch(u,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});audio.src=st.stream;audio.play();",
 'tests/world-radio.test.mjs':
  "test('untrusted station directory cannot make browser audio request');'https://127.0.0.1:8443/live';'https://[::1]/live';",
 'scripts/probe-worlds-radio-public.mjs':
  "const probe={audio_played:false,release_ready:false,redirect:'error'};"
 };
 const files=Object.fromEntries(RADIO_SOURCE_PATHS.map(p=>[p,{
   text:code[p],blob_sha:createHash('sha1').update('blob '+Buffer.byteLength(code[p])+'\0')
     .update(code[p]).digest('hex')
 }]));
 return assessRadioSource(head_sha,files);
}
test('real Kaidance adapter caches one exact-head source review and routes security findings to company queue',async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'radio-source-heartbeat-'));
 fs.chmodSync(tmp,0o700);
 let head=A,calls=0,reads=0;
 const fetcher=async(url,opts)=>{
  reads++;assert.equal(opts.method,'GET');
  return {ok:true,text:async()=>JSON.stringify(url.includes('/pulls/')?pr(head):runs(head))};
 };
 const sourceReviewer=async({head_sha})=>{calls++;return reviewer(head_sha)};
 try{
  const out=path.join(tmp,'kaidance-world-radio-development'),at=T;
  const first=await runWorldRadioDevelopment({outDir:out,now:at,token:'stub',
   fetcher,reviewSource:true,sourceReviewer});
  assert.equal(first.source_review_status,'review_complete_release_held');
  assert.equal(first.source_review_head_sha,A);
  assert.equal(first.candidate.action,'review_next_bounded_world_radio_engineering_increment');
  assert.equal(first.source_review_reused_from_private_cache,false);
  assert.equal(first.newly_seen,1);
  assert.equal(calls,1);assert.equal(reads,2);
  assert.equal(fs.statSync(path.join(out,'source-review.json')).mode&0o777,0o600);
  const companyDir=path.join(tmp,'kaidance-company-heartbeat');
  const company=runCompanyHeartbeat({root:process.cwd(),outDir:companyDir,
   now:at,worldRadioDevelopmentReceipt:first,proveWorlds:false});
  assert.equal(company.report.world_radio_development.status,'verified_receipt');
  assert.equal(company.report.world_radio_development.source_review_status,'review_complete_release_held');
  assert.ok(company.mission_snapshot.evidence_refs.includes(first.decision_ref));
  const row=company.queue.candidates.find(x=>x.work_key===first.candidate.work_key);
  assert.equal(row.dispatch_authorized,false);
  const selected=planKaidanceNextAction({companyReport:company.report,
    companyQueue:{...company.queue,candidates:[row]},now:at});
  assert.equal(selected.report.current_next_action.action_key,
   'review_next_bounded_world_radio_engineering_increment');
  const second=await runWorldRadioDevelopment({outDir:out,
   now:new Date(T.getTime()+300000),token:'stub',fetcher,reviewSource:true,
   sourceReviewer:async()=>{throw Error('must not rerun exact head review')}});
  assert.equal(second.source_review_reused_from_private_cache,true);
  assert.equal(second.newly_seen,0);
  assert.equal(calls,1);assert.equal(reads,4);
  head=B;
  const changed=await runWorldRadioDevelopment({outDir:out,
   now:new Date(T.getTime()+600000),token:'stub',fetcher,reviewSource:true,
   sourceReviewer});
  assert.equal(changed.source_review_head_sha,B);
  assert.equal(changed.source_review_reused_from_private_cache,false);
  assert.equal(changed.newly_seen,1);
  assert.equal(calls,2);
  assert.equal(changed.code_changes,0);
  assert.equal(changed.worker_dispatched,false);
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
});
test('failed source inspection remains a held Systemia action, never silent success',async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'radio-source-unavailable-'));
 try{
  const fetcher=async url=>({ok:true,text:async()=>JSON.stringify(
   url.includes('/pulls/')?pr(A):runs(A))});
  const report=await runWorldRadioDevelopment({outDir:tmp,now:T,
   token:'stub',fetcher,reviewSource:true,
   sourceReviewer:async()=>{throw Error('network_or_blob_integrity_error')}});
  assert.equal(report.phase,'ci_green_development_queued');
  assert.equal(report.source_review_status,'source_read_or_integrity_hold');
  assert.equal(report.candidate.action,'reconcile_current_world_radio_source_review');
  assert.equal(report.candidate.next_increment,null);
  assert.equal(report.source_review_receipt_ref,null);
  const classified=classifyWorldRadioDevelopmentReceipt(report,T);
  assert.equal(classified.status,'verified_receipt');
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'radio-source-hold-company-'));
  try{
   const company=runCompanyHeartbeat({root:process.cwd(),
    outDir:path.join(parent,'kaidance-company-heartbeat'),now:T,
    worldRadioDevelopmentReceipt:report,proveWorlds:false});
   const row=company.queue.candidates.find(x=>x.work_key===report.candidate.work_key);
   assert.equal(row.action,'reconcile_current_world_radio_source_review');
   const selected=planKaidanceNextAction({companyReport:company.report,
    companyQueue:{...company.queue,candidates:[row]},now:T});
   assert.equal(selected.report.current_next_action.action_key,row.action);
   assert.equal(selected.report.execution_performed,false);
  }finally{fs.rmSync(parent,{recursive:true,force:true})}
 }finally{fs.rmSync(tmp,{recursive:true,force:true})}
});
