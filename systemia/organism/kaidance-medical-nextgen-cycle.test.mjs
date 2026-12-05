#!/usr/bin/env node
import assert from 'node:assert/strict';
import {test} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
 MEDICAL_SOURCE_REFRESH_MS,MEDICAL_RETRY_MS,decideMedicalRefresh,
 validateMedicalNextgenPaths,validateMedicalResidentState,verifyMedicalHistoryHandoff,
 refreshMedicalResearchSources,inspectMedicalNextgenReadback,runMedicalNextgenPulse
} from './kaidance-medical-nextgen-cycle.mjs';
import {updateRegistryObservationLedger} from './medical-registry-observation-ledger.mjs';

const start=new Date('2026-11-29T23:00:00.000Z');
const tick=d=>Math.floor(d.getTime()/300000);
const hash='sha256:'+'a'.repeat(64);
function fixture({seedHistory=true}={}){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-medical-nextgen-'));
 const privateParent=path.join(tmp,'owner-private');
 fs.mkdirSync(privateParent,{mode:0o700});
 const companyOutDir=path.join(privateParent,'kaidance-company-heartbeat');
 fs.mkdirSync(companyOutDir,{mode:0o700});
 const medicalOutDir=path.join(privateParent,'kaidance-medical-discovery');
 if(seedHistory){
  fs.mkdirSync(path.join(medicalOutDir,'medical-evidence-triage'),{recursive:true,mode:0o700});
  fs.mkdirSync(path.join(medicalOutDir,'medical-registered-trials','history'),{recursive:true,mode:0o700});
  fs.writeFileSync(path.join(medicalOutDir,'medical-evidence-triage','state.json'),
   JSON.stringify({schema:'evercraft.medical.evidence-triage-state.v1',records:[{pmid:'12345678',title:'Preserved earlier abstract'}]}),{mode:0o600});
  const registry=updateRegistryObservationLedger({now:start,registry:{
   source_status:'source_bound',receipt_hash:hash,
   checks:[{nct_id:'NCT00000001',check_status:'registry_identifier_confirmed',
    record:{nct_id:'NCT00000001',
      metadata_identity:'NCT_identifier_matches_registry_record',
      protocol_outcomes_status:'observed_current_registry',
      protocol_primary_outcomes:[{measure:'Original trial endpoint'}],
      protocol_secondary_outcomes:[],overall_status:'COMPLETED',
      registry_results_posted:false,last_update_posted:'2026-11-29'}}]
  }}).state;
  fs.writeFileSync(path.join(medicalOutDir,'medical-registered-trials','history','state.json'),
   JSON.stringify(registry),{mode:0o600});
 }
 return {
  tmp,companyOutDir,medicalOutDir,
  cleanup:()=>fs.rmSync(tmp,{recursive:true,force:true})
 };
}
const goodRefresh=async()=>({
 status:'source_observed',source_receipt:hash,
 counts:{general_abstracts_retrieved:5,trial_candidates:3,exact_registry_identifiers:2,
  historical_review_tasks:2,verified_clinical_outcomes:0,auto_publications:0},
 source_status:{public_watch:'observed',registered_trials:'source_indexed_unreviewed'}
});
const pulse=(f,at,sourceRefresh=goodRefresh)=>runMedicalNextgenPulse({
 enabled:true,companyTick:tick(at),companyOutDir:f.companyOutDir,
 medicalOutDir:f.medicalOutDir,now:at,sourceRefresh
});
test('inert until explicit owner admission; CI never claims local residency',async()=>{
 const f=fixture({seedHistory:false});
 try{
  const r=await runMedicalNextgenPulse({
   enabled:false,companyOutDir:f.companyOutDir,medicalOutDir:f.medicalOutDir,
   companyTick:tick(start),now:start,sourceRefresh:goodRefresh
  });
  assert.equal(r.status,'not_admitted');
  assert.equal(fs.existsSync(f.medicalOutDir),false);
  const ci=await runMedicalNextgenPulse({
   enabled:true,githubActions:true,companyOutDir:f.companyOutDir,
   medicalOutDir:f.medicalOutDir,companyTick:tick(start),now:start,
   sourceRefresh:()=>{throw Error('never in CI')}
  });
  assert.equal(ci.status,'owned_runtime_not_verified_in_ci');
  assert.equal(fs.existsSync(f.medicalOutDir),false);
 }finally{f.cleanup();}
});
test('private sibling path with no symlinks is required',async()=>{
 const f=fixture();
 try{
  assert.equal(validateMedicalNextgenPaths(f),f.medicalOutDir);
  assert.throws(()=>validateMedicalNextgenPaths({
   companyOutDir:f.companyOutDir,medicalOutDir:path.join(f.tmp,'other')}),/medical_must/);
  const unsafe=path.join(path.dirname(f.companyOutDir),'kaidance-medical-discovery');
  fs.rmSync(unsafe,{recursive:true,force:true});
  fs.symlinkSync(f.companyOutDir,unsafe);
  assert.throws(()=>validateMedicalNextgenPaths(f),/owner_private_directory_required/);
 }finally{f.cleanup();}
});
test('two company heartbeats reconcile but never double-poll in six-hour window',async()=>{
 const f=fixture();let calls=0;
 try{
  const source=async()=>{calls++;return goodRefresh();};
  const first=await pulse(f,start,source);
  assert.equal(first.status,'source_observed');
  assert.equal(first.source_queries,1);
  assert.equal(calls,1);
  const later=new Date(start.getTime()+300000);
  const second=await pulse(f,later,source);
  assert.equal(second.status,'heartbeat_reconciliation_only');
  assert.equal(second.source_queries,0);
  assert.equal(calls,1);
  const same=await pulse(f,later,source);
  assert.equal(same.status,'same_company_tick');
  const state=JSON.parse(fs.readFileSync(path.join(f.medicalOutDir,'state.json'),'utf8'));
  assert.equal(validateMedicalResidentState(state),true);
  assert.equal(state.last_success_at,start.toISOString());
  assert.equal(state.last_company_tick,tick(later));
  const report=JSON.parse(fs.readFileSync(path.join(f.medicalOutDir,'latest.json'),'utf8'));
  assert.equal(report.publication_authorized,false);
  assert.equal(report.clinical_outcomes_verified,0);
  assert.equal(report.source_queries,0);
  const snapshot=JSON.parse(fs.readFileSync(path.join(f.medicalOutDir,'mission-snapshot.json'),'utf8'));
  assert.equal(snapshot.counts.admitted,0);
  assert.equal(snapshot.counts.changed,0);
  assert.deepEqual(snapshot.evidence_refs,[report.receipt_hash,hash]);
 }finally{f.cleanup();}
});
test('source refresh executes again only after source cadence is due',async()=>{
 const f=fixture();let calls=0;
 try{
  const src=async()=>{calls++;return goodRefresh();};
  await pulse(f,start,src);
  const justBefore=new Date(start.getTime()+MEDICAL_SOURCE_REFRESH_MS-300000);
  assert.equal((await pulse(f,justBefore,src)).source_queries,0);
  const due=new Date(start.getTime()+MEDICAL_SOURCE_REFRESH_MS);
  const result=await pulse(f,due,src);
  assert.equal(result.source_queries,1);
  assert.equal(calls,2);
  assert.equal(result.status,'source_observed');
 }finally{f.cleanup();}
});
test('failure never invents a scientific receipt; retries only after 30 minutes',async()=>{
 const f=fixture();let calls=0;
 try{
  const failed=async()=>{calls++;throw Error('source_unavailable');};
  const a=await pulse(f,start,failed);
  assert.equal(a.status,'source_failure_hold');
  assert.equal(a.source_receipt,null);
  const early=new Date(start.getTime()+300000);
  assert.equal((await pulse(f,early,failed)).source_queries,0);
  const due=new Date(start.getTime()+MEDICAL_RETRY_MS);
  const b=await pulse(f,due,goodRefresh);
  assert.equal(b.status,'source_observed');
  assert.equal(b.source_receipt,hash);
  assert.equal(calls,1);
  const state=JSON.parse(fs.readFileSync(path.join(f.medicalOutDir,'state.json'),'utf8'));
  assert.equal(state.last_success_at,due.toISOString());
 }finally{f.cleanup();}
});
test('tampered persisted heartbeat state freezes subsequent work',async()=>{
 const f=fixture();let calls=0;
 try{
  await pulse(f,start,goodRefresh);
  const file=path.join(f.medicalOutDir,'state.json');
  const altered=JSON.parse(fs.readFileSync(file,'utf8'));
  altered.last_source_status='source_held';
  const raw=JSON.stringify(altered,null,2)+'\n';
  fs.writeFileSync(file,raw,{mode:0o600});
  const next=await pulse(f,new Date(start.getTime()+300000),async()=>{calls++;return goodRefresh();});
  assert.equal(next.status,'invalid_existing_state_hold');
  assert.equal(calls,0);
  assert.equal(fs.readFileSync(file,'utf8'),raw);
 }finally{f.cleanup();}
});
test('duplicate and mismatched company tick cannot launch independent source work',async()=>{
 const f=fixture();let calls=0;
 try{
  const src=async()=>{calls++;return goodRefresh();};
  const duplicate=await runMedicalNextgenPulse({
   enabled:true,companyDuplicate:true,companyTick:tick(start),
   companyOutDir:f.companyOutDir,medicalOutDir:f.medicalOutDir,now:start,sourceRefresh:src
  });
  assert.equal(duplicate.status,'company_heartbeat_duplicate');
  const invalid=await runMedicalNextgenPulse({
   enabled:true,companyTick:tick(start)-1,companyOutDir:f.companyOutDir,
   medicalOutDir:f.medicalOutDir,now:start,sourceRefresh:src
  });
  assert.equal(invalid.status,'unverified_company_tick');
  assert.equal(calls,0);
  assert.equal(fs.existsSync(path.join(f.medicalOutDir,'state.json')),false);
 }finally{f.cleanup();}
});
test('bounded source reporting never turns a model result into publication authorization',async()=>{
 const f=fixture();
 try{
  const notAllowed=async()=>({
   status:'source_observed',source_receipt:hash,
   counts:{verified_clinical_outcomes:1,auto_publications:1}
  });
  const result=await pulse(f,start,notAllowed);
  assert.equal(result.status,'source_failure_hold');
  const report=JSON.parse(fs.readFileSync(path.join(f.medicalOutDir,'latest.json'),'utf8'));
  assert.equal(report.publication_authorized,false);
  assert.equal(report.clip_publications,0);
  assert.equal(report.journal_publications,0);
  assert.equal(report.source_states,null);
 }finally{f.cleanup();}
});

test('NextGen live source refresh refuses to reset either v1-v9 evidence ledger',async()=>{
 const f=fixture({seedHistory:false});let network=0;
 try{
  fs.mkdirSync(f.medicalOutDir,{mode:0o700});
  const pre=verifyMedicalHistoryHandoff(f.medicalOutDir);
  assert.equal(pre.status,'existing_research_history_handoff_required');
  assert.equal(pre.family,'triage');
  const triageDirEmpty=path.join(f.medicalOutDir,'medical-evidence-triage');
  fs.mkdirSync(triageDirEmpty,{mode:0o700});
  fs.writeFileSync(path.join(triageDirEmpty,'state.json'),
   JSON.stringify({schema:'evercraft.medical.evidence-triage-state.v1',records:[]}),{mode:0o600});
  assert.equal(verifyMedicalHistoryHandoff(f.medicalOutDir).status,'invalid_triage_handoff_hold');
  fs.rmSync(path.join(triageDirEmpty,'state.json'));

  await assert.rejects(
   ()=>refreshMedicalResearchSources({root:f.medicalOutDir,now:start,fetcher:async()=>{
     network++;throw Error('network_must_remain_off_before_handoff');
   }}),
   /existing_research_history_handoff_required/
  );
  assert.equal(network,0);
  const triageDir=path.join(f.medicalOutDir,'medical-evidence-triage');
  // The empty-ledger negative case already created this directory.
  // Reuse it without hiding an unexpected overwrite of existing state.
  assert.ok(fs.statSync(triageDir).isDirectory());
  fs.writeFileSync(path.join(triageDir,'state.json'),
   JSON.stringify({schema:'evercraft.medical.evidence-triage-state.v1',records:[{pmid:'12345678',title:'Preserved earlier abstract'}]}),{mode:0o600});
  assert.equal(verifyMedicalHistoryHandoff(f.medicalOutDir).family,'registry');
  const historyDir=path.join(f.medicalOutDir,'medical-registered-trials','history');
  fs.mkdirSync(historyDir,{recursive:true,mode:0o700});
  const state=updateRegistryObservationLedger({now:start,registry:{
   source_status:'source_bound',receipt_hash:hash,
   checks:[{nct_id:'NCT00000001',check_status:'registry_identifier_confirmed',
    record:{nct_id:'NCT00000001',
      metadata_identity:'NCT_identifier_matches_registry_record',
      protocol_outcomes_status:'observed_current_registry',
      protocol_primary_outcomes:[{measure:'Original trial endpoint'}],
      protocol_secondary_outcomes:[],overall_status:'COMPLETED',
      registry_results_posted:false,last_update_posted:'2026-11-29'}}]
  }}).state;
  const file=path.join(historyDir,'state.json');
  fs.writeFileSync(file,JSON.stringify(state),{mode:0o600});
  assert.equal(verifyMedicalHistoryHandoff(f.medicalOutDir).status,'research_history_handoff_verified');
  const tampered=structuredClone(state);
  tampered.records[0].last_snapshot.primary_outcomes[0].measure='Altered historical claim';
  fs.writeFileSync(file,JSON.stringify(tampered),{mode:0o600});
  assert.equal(verifyMedicalHistoryHandoff(f.medicalOutDir).status,'invalid_registry_handoff_hold');
 }finally{f.cleanup();}
});

test('read-only owner-host check verifies local source receipts, not node identity',async()=>{
 const f=fixture();
 try{
  await pulse(f,start,goodRefresh);
  const proof=inspectMedicalNextgenReadback({
   companyOutDir:f.companyOutDir,medicalOutDir:f.medicalOutDir,
   now:new Date(start.getTime()+60000)
  });
  assert.equal(proof.status,'local_medical_receipts_consistent');
  assert.equal(proof.publisher_ingress_verified,false);
  assert.equal(proof.supervisor_cycle_verified,false);
  assert.equal(proof.owner_node_attestation_verified,false);
  const stale=inspectMedicalNextgenReadback({
   companyOutDir:f.companyOutDir,medicalOutDir:f.medicalOutDir,
   now:new Date(start.getTime()+16*60000)
  });
  assert.equal(stale.status,'medical_resident_receipt_stale');
  const file=path.join(f.medicalOutDir,'mission-snapshot.json');
  const snap=JSON.parse(fs.readFileSync(file,'utf8'));
  snap.snapshot_ref='sha256:'+'0'.repeat(64);
  fs.writeFileSync(file,JSON.stringify(snap),{mode:0o600});
  const broken=inspectMedicalNextgenReadback({
   companyOutDir:f.companyOutDir,medicalOutDir:f.medicalOutDir,now:start
  });
  assert.equal(broken.status,'medical_resident_receipt_mismatch');
 }finally{f.cleanup();}
});

test('missing historical sources hold before any new resident state or requests',async()=>{
 const f=fixture({seedHistory:false});let calls=0;
 try{
  const result=await pulse(f,start,async()=>{calls++;return goodRefresh();});
  assert.equal(result.status,'existing_research_history_handoff_required');
  assert.equal(result.source_queries,0);
  assert.equal(calls,0);
  assert.equal(fs.existsSync(path.join(f.medicalOutDir,'state.json')),false);
 }finally{f.cleanup();}
});

test('mainline Core workspace may be 0750 but medical and company siblings stay owner-only 0700',()=>{
 const f=fixture({seedHistory:false});
 try{
  const workspace=path.join(f.tmp,'workspace');
  fs.mkdirSync(workspace,{mode:0o700});
  fs.chmodSync(workspace,0o750);
  const company=path.join(workspace,'kaidance-company-heartbeat');
  const medical=path.join(workspace,'kaidance-medical-discovery');
  fs.mkdirSync(company,{mode:0o700});
  assert.equal(validateMedicalNextgenPaths({companyOutDir:company,medicalOutDir:medical}),medical);
  assert.equal(fs.statSync(medical).mode&0o777,0o700);
  assert.equal(fs.statSync(company).mode&0o777,0o700);
  fs.chmodSync(workspace,0o755);
  assert.throws(()=>validateMedicalNextgenPaths({companyOutDir:company,medicalOutDir:medical}),
   /medical_private_parent_directory_required/);
  fs.chmodSync(workspace,0o750);
  fs.chmodSync(medical,0o750);
  assert.throws(()=>validateMedicalNextgenPaths({companyOutDir:company,medicalOutDir:medical}),
   /owner_private_directory_required/);
 }finally{f.cleanup();}
});
