import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {planWorldRadioVotePatch} from '../systemia/organism/kaidance-world-radio-patch-candidate.mjs';
import {assessRadioSource,RADIO_SOURCE_PATHS,validateCachedRadioReview}
 from '../systemia/organism/kaidance-world-radio-source-review.mjs';
import {runWorldRadioDevelopment}
 from '../systemia/organism/kaidance-world-radio-development.mjs';
import {classifyWorldRadioDevelopmentReceipt,runCompanyHeartbeat}
 from '../systemia/organism/kaidance-company-heartbeat-runner.mjs';
import {planKaidanceNextAction} from '../systemia/organism/kaidance-next-action.mjs';

const A='a'.repeat(40),B='b'.repeat(40);
const SOURCE='public/worlds/world-radio-core.mjs';
const TEST='tests/world-radio.test.mjs';
const TEXTS={
 [SOURCE]:String.raw`function safeStreamUrl(raw){if(url.protocol!=='https:'||url.username||url.password)return null;if(!host.includes('.')||host.endsWith('.home.arpa'))return null;}
export function normalizeRadioStations(rows,lat,lon,radiusKm=350){
 const seen=new Set();
 return [{votes:Number(raw.votes)||0}];
}`,
 'public/worlds/world-radio.mjs':"fetch(u,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});audio.src=st.stream;audio.play();",
 [TEST]:String.raw`import {normalizeRadioStations} from '../public/worlds/world-radio-core.mjs';
test('untrusted station directory cannot make browser audio request',()=>{});
const blocked=['https://127.0.0.1:8443/live','https://[::1]/live'];
test('valid public broadcaster host and custom TLS port remain playable',()=>{});
`,
 'scripts/probe-worlds-radio-public.mjs':"const p={audio_played:false,release_ready:false,redirect:'error'};"
};
function gitSha(s){const b=Buffer.from(s);return createHash('sha1').update(Buffer.from('blob '+b.length+'\0')).update(b).digest('hex');}
const rows=(change={})=>Object.fromEntries(RADIO_SOURCE_PATHS.map(p=>[p,{
 text:change[p]??TEXTS[p],blob_sha:gitSha(change[p]??TEXTS[p])
}]));
function review(head=A,change={}){return assessRadioSource(head,rows(change));}
test('current exact-head Radio source produces a deterministic two-file, non-executed patch candidate',()=>{
 const r=review(),v=r.source_patch_candidate;
 assert.equal(r.status,'review_complete_release_held');
 assert.equal(v.status,'candidate_proposed');
 assert.equal(v.changed_files.join('|'),[SOURCE,TEST].join('|'));
 assert.match(v.candidate_digest,/^sha256:[0-9a-f]{64}$/);
 assert.equal(v.requires_red_green_before_approval,true);
 assert.equal(v.red_green_proof_executed,false);
 assert.equal(v.worker_dispatched,false);
 assert.equal(v.branch_created,false);
 assert.equal(v.pr_created,false);
 assert.equal(v.code_write_authorized,false);
 assert.equal(v.production_mutations,0);
 assert.equal(validateCachedRadioReview(r,A),true);
 const out=planWorldRadioVotePatch({head_sha:A,sourceReview:r,files:rows()});
 assert.equal(out.candidate.candidate_digest,v.candidate_digest);
 assert.equal(out.proposedFiles[SOURCE].includes('function finiteVoteCount(raw)'),true);
 assert.equal(out.proposedFiles[SOURCE].includes('votes:finiteVoteCount(raw.votes)'),true);
 assert.equal(out.proposedFiles[SOURCE].includes('votes:Number(raw.votes)||0'),false);
 assert.equal(out.proposedFiles[TEST].includes('untrusted station vote counts never introduce nonfinite'),true);
 assert.equal(review(B).source_patch_candidate.candidate_digest===v.candidate_digest,false);
});
test('already fixed, untrusted blob, anchor drift and source-review failure all fail closed',()=>{
 const first=review(),plan=planWorldRadioVotePatch({head_sha:A,sourceReview:first,files:rows()});
 const fixed=rows({[SOURCE]:plan.proposedFiles[SOURCE],[TEST]:plan.proposedFiles[TEST]});
 const done=assessRadioSource(A,fixed);
 assert.equal(done.source_patch_candidate.status,'no_change_required');
 assert.equal(done.source_patch_candidate.candidate_digest,null);
 const corrupt=rows();
 corrupt[SOURCE].blob_sha='f'.repeat(40);
 assert.equal(planWorldRadioVotePatch({head_sha:A,sourceReview:first,files:corrupt}).candidate.status,'held_source_identity');
 const drift=review(A,{[SOURCE]:TEXTS[SOURCE].replace('votes:Number(raw.votes)||0','votes:unknownFunction(raw.votes)')});
 assert.equal(drift.source_patch_candidate.status,'held_source_anchor_drift');
 const badReview={...first,status:'source_guardrail_gap_held'};
 assert.equal(planWorldRadioVotePatch({head_sha:A,sourceReview:badReview,files:rows()}).candidate.status,'held_source_review');
});
test('Kaidance receives exact hash-pinned patch nomination without pretending the patch was tested or applied',async()=>{
 const config=JSON.parse(fs.readFileSync('registry/kaidance-world-radio-development.v1.json','utf8'));
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'kaidance-radio-patch-'));
 const now=new Date('2026-12-07T23:00:00Z');
 const pr={number:1846,state:'open',draft:true,merged:false,
  head:{sha:A,ref:config.expected_head_branch,repo:{full_name:config.github_repository}},
  base:{ref:'main',repo:{full_name:config.github_repository}}};
 const workflows={workflow_runs:config.required_workflows.map((name,i)=>({
  name,head_sha:A,event:'pull_request',status:'completed',conclusion:'success',
  created_at:'2026-12-07T22:59:0'+i+'Z'
 }))};
 const fetcher=async url=>({ok:true,text:async()=>JSON.stringify(
  url.includes('/pulls/')?pr:workflows)});
 try{
  const report=await runWorldRadioDevelopment({outDir:path.join(root,'radio'),
   now,token:'stub',fetcher,reviewSource:true,
   sourceReviewer:async()=>review()});
  assert.equal(report.source_review_status,'review_complete_release_held');
  assert.equal(report.source_patch_candidate_status,'candidate_proposed');
  assert.match(report.source_patch_candidate_digest,/^sha256:[a-f0-9]{64}$/);
  assert.equal(report.candidate.action,'review_radio_vote_patch_candidate_for_sandbox_proof');
  assert.equal(report.code_changes,0);
  assert.equal(report.worker_dispatched,false);
  const classified=classifyWorldRadioDevelopmentReceipt(report,now);
  assert.equal(classified.status,'verified_receipt');
  assert.equal(classified.source_patch_candidate_status,'candidate_proposed');
  const company=runCompanyHeartbeat({root:process.cwd(),
   outDir:path.join(root,'company'),now,worldRadioDevelopmentReceipt:report,
   proveWorlds:false});
  const match=company.queue.candidates.find(x=>x.work_key===report.candidate.work_key);
  assert.ok(match,'proposal must enter existing Kaidance company queue');
  assert.equal(match.dispatch_authorized,false);
  assert.equal(match.code_write_authorized,false);
  const selected=planKaidanceNextAction({companyReport:company.report,
   companyQueue:{...company.queue,candidates:[match]},now});
  assert.equal(selected.report.current_next_action.action_key,match.action);
  assert.equal(selected.report.execution_performed,false);
  assert.equal(company.report.advancement.autonomous_development_workers_launched,0);
  const again=await runWorldRadioDevelopment({outDir:path.join(root,'radio'),
   now:new Date(now.getTime()+300000),token:'stub',fetcher,reviewSource:true,
   sourceReviewer:async()=>{throw Error('unchanged source must use cache')}});
  assert.equal(again.newly_seen,0);
  assert.equal(again.source_review_reused_from_private_cache,true);
  assert.equal(again.source_patch_candidate_digest,report.source_patch_candidate_digest);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
