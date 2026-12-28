import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {planWorldRadioDevelopment,runWorldRadioDevelopment}
 from '../systemia/organism/kaidance-world-radio-development.mjs';
const config=JSON.parse(fs.readFileSync('registry/kaidance-world-radio-development.v1.json','utf8'));
const now=new Date('2026-12-01T23:50:00.000Z'),HEAD='a'.repeat(40);
const pr=(sha=HEAD)=>({number:1846,state:'open',merged:false,draft:true,
 head:{sha,ref:config.expected_head_branch,repo:{full_name:config.github_repository}},
 base:{ref:'main',repo:{full_name:config.github_repository}}});
const runs=(head=HEAD,status='success')=>({workflow_runs:config.required_workflows.map((name,i)=>({
 name,head_sha:head,event:'pull_request',
 created_at:'2026-12-01T23:49:0'+i+'Z',
 status:status==='pending'&&i===0?'in_progress':'completed',
 conclusion:i===0?status==='pending'?null:status:'success'
}))});
const digest=x=>'sha256:'+createHash('sha256').update(JSON.stringify(x)).digest('hex');
test('green radio CI enters same bounded Systemia work mission, never publishes or writes',()=>{
 const a=planWorldRadioDevelopment({config,pr:pr(),workflows:runs(),now});
 assert.equal(a.report.phase,'ci_green_development_queued');
 assert.equal(a.report.mission_key,'evercraft-worlds-live-radio-development');
 assert.equal(a.report.candidate.next_increment,'world-radio:stream-redirect-dns-security-review');
 assert.equal(a.report.candidate.dispatch_authorized,false);
 assert.equal(a.report.candidate.execution_authorized,false);
 assert.equal(a.report.candidate.code_write_authorized,false);
 assert.equal(a.report.code_changes,0);
 assert.equal(a.report.worker_dispatched,false);
 assert.equal(a.report.station_rights_verified,false);
 assert.equal(a.report.physical_iphone_audio_verified,false);
 assert.equal(a.report.owned_https_deployment_verified,false);
 assert.equal(a.report.live_systemia_runtime_admitted,false);
 assert.equal(a.report.receipt_hash,digest({...a.report,receipt_hash:null}));
 const later=planWorldRadioDevelopment({config,pr:pr(),workflows:runs(),
   previous:a.state,now:new Date(now.getTime()+300000)});
 assert.equal(later.report.newly_seen,0,'duplicate heartbeat must not claim new work');
 assert.equal(later.report.decision_ref,a.report.decision_ref);
});
test('failed, pending, mismatched, stale and malformed PR inputs fail closed',()=>{
 const failed=planWorldRadioDevelopment({config,pr:pr(),workflows:runs(HEAD,'failure'),now}).report;
 assert.equal(failed.phase,'ci_failed');
 assert.equal(failed.candidate.action,'investigate_current_world_radio_ci_failure');
 const pending=planWorldRadioDevelopment({config,pr:pr(),workflows:runs(HEAD,'pending'),now}).report;
 assert.equal(pending.phase,'ci_pending');
 const stale=planWorldRadioDevelopment({config,pr:pr('b'.repeat(40)),workflows:runs(),now}).report;
 assert.equal(stale.phase,'ci_pending','old-head green is not current-head green');
 const forged=pr();forged.head.ref='attacker-branch';
 assert.equal(planWorldRadioDevelopment({config,pr:forged,workflows:runs(),now}).report.phase,'held_source');
 const missing=planWorldRadioDevelopment({config,pr:null,workflows:null,now}).report;
 assert.equal(missing.phase,'held_source');
 assert.equal(missing.source_authority,'not_connected');
 const closed=pr();closed.state='closed';closed.merged=false;
 assert.equal(planWorldRadioDevelopment({config,pr:closed,workflows:runs(),now}).report.phase,'held_source');
 const merged=pr();merged.state='closed';merged.merged=true;
 assert.equal(planWorldRadioDevelopment({config,pr:merged,workflows:runs(),now}).report.phase,'merged_release_held');
 const unreviewed=pr();unreviewed.draft=false;
 assert.equal(planWorldRadioDevelopment({config,pr:unreviewed,workflows:runs(),now}).report.phase,'held_source');
 const wrongConfig={...config,auto_merge:true};
 assert.throws(()=>planWorldRadioDevelopment({config:wrongConfig,pr:pr(),workflows:runs(),now}),/untrusted/);
 const oversized={workflow_runs:Array(101).fill({})};
 assert.throws(()=>planWorldRadioDevelopment({config,pr:pr(),workflows:oversized,now}),/budget/);
});
test('private durable output, two fixed GETs, HOLD without token and no provider writes',async()=>{
 const out=fs.mkdtempSync(path.join(os.tmpdir(),'kaidance-radio-'));fs.chmodSync(out,0o700);
 const calls=[];
 try{
  const fetcher=async(url,opts)=>{
   calls.push({url,opts});
   assert.equal(opts.method,'GET');
   assert.equal(opts.redirect,'error');
   assert.equal(opts.cache,'no-store');
   return {ok:true,text:async()=>JSON.stringify(url.includes('/pulls/')?pr():runs())};
  };
  const first=await runWorldRadioDevelopment({outDir:out,now,token:'stub-only',fetcher});
  assert.equal(first.phase,'ci_green_development_queued');
  assert.equal(calls.length,2);
  assert.ok(calls.every(x=>x.url.startsWith('https://api.github.com/repos/jgaethle10/forge-operator/')));
  assert.equal(calls[0].opts.headers.Authorization,'Bearer stub-only');
  for(const file of ['latest.json','state.json','mission-snapshot.json'])
   assert.equal(fs.statSync(path.join(out,file)).mode&0o777,0o600);
  const next=await runWorldRadioDevelopment({outDir:out,now:new Date(now.getTime()+300000),token:'stub-only',fetcher});
  assert.equal(next.newly_seen,0);
  const held=await runWorldRadioDevelopment({outDir:path.join(out,'no-token'),now,token:'',fetcher});
  assert.equal(held.phase,'held_source');
  assert.equal(held.code_changes,0);
  assert.equal(calls.length,4);
 }finally{fs.rmSync(out,{recursive:true,force:true});}
});
