import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {runCompanyHeartbeat} from '../systemia/organism/kaidance-company-heartbeat-runner.mjs';

const now=new Date('2026-12-07T16:00:00Z');

test('the current Systemia company tick queues unpublished LightForge without a second clock or worker',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lightforge-current-company-'));
 try{
  let readers=0;
  const reader=({enabled,githubActions})=>{
   readers++;assert.equal(enabled,false);
   assert.equal(typeof githubActions,'boolean');
   return {status:'not_configured',code_write_authorized:false,
    development_worker_dispatched:false,customer_release_authorized:false};
  };
  const r=runCompanyHeartbeat({root:'.',outDir:dir,now,
   lightforgeSourceReader:reader});
  assert.equal(readers,1);
  assert.equal(r.executed,true);
  assert.equal(r.report.lightforge_development.status,'release_blocked');
  assert.equal(r.report.lightforge_development.shipping_authorized,false);
  assert.equal(r.report.lightforge_private_source.status,'not_configured');
  const candidates=r.queue.candidates.filter(c=>c.lane_key==='lightforge');
  assert.equal(candidates.length,1);
  assert.equal(candidates[0].work_key,'lightforge:gate:canonical-source');
  assert.equal(candidates[0].execution_authorized,false);
  assert.equal(candidates[0].publication_authorized,false);
  assert.equal(r.queue.execution_authorized,false);
  assert.equal(r.next_action.execution_performed,false);
  assert.equal(r.next_action.adapter_dispatched,false);
  assert.equal(r.mission_snapshot.counts.admitted,0);
  const duplicate=runCompanyHeartbeat({root:'.',outDir:dir,now,
   lightforgeSourceReader:reader});
  assert.equal(duplicate.duplicate,true);
  assert.equal(readers,1,'duplicate tick must not check private GitHub again');
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('owner-opted readback exposes only verified reference metadata on the existing tick',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lightforge-current-readback-'));
 try{
  let readers=0;
  const r=runCompanyHeartbeat({root:'.',outDir:dir,now,
   lightforgePrivateReadbackEnabled:true,
   lightforgeSourceReader:({enabled,githubActions})=>{
    readers++;assert.equal(enabled,true);
    assert.equal(typeof githubActions,'boolean');
    return {schema:'evercraft.kaidance.lightforge-private-source-readback.v1',
     status:'verified_private_source_readback',
     remote_head:'b4621436031f9975e0cbd2926ae6a90ee0db71dd',
     source_proof_status:'passed',proof_run_id:47944644725,
     code_write_authorized:false,development_worker_dispatched:false,
     customer_release_authorized:false};
   }});
  assert.equal(readers,1);
  assert.equal(r.report.lightforge_private_source.status,'verified_private_source_readback');
  assert.equal(r.report.lightforge_private_source.development_worker_dispatched,false);
  assert.equal(r.report.lightforge_development.shipping_authorized,false);
  assert.ok(r.mission_snapshot.evidence_refs.includes('source:owner-private:lightforge-studio'));
  assert.equal(r.queue.execution_authorized,false);
  const output=fs.readFileSync(path.join(dir,'latest.json'),'utf8');
  assert.doesNotMatch(output,/github_pat_|ghp_|BEGIN PRIVATE KEY/);
  assert.equal(r.next_action.customer_contacts,0);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
