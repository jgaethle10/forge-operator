// Evercraft Medical Discovery v10: privately admitted research under the EXISTING
// Systemia Kaidance company heartbeat. Does not install a timer or start a worker.
// It is inert until owner configures the private NextGen host and opt-in flag.
import fs from 'node:fs';
import path from 'node:path';
import {randomBytes,createHash} from 'node:crypto';
import {runScienceHazardWatch} from './science-hazard-watch.mjs';
import {writeMedicalEvidenceBrief} from './medical-evidence-brief.mjs';
import {writeMedicalAbstractEvidence} from './medical-abstract-evidence.mjs';
import {writeMedicalEvidenceTriage} from './medical-evidence-triage.mjs';
import {writeMedicalReviewPacket} from './medical-review-packet.mjs';
import {writeRegistryCrosscheck} from './medical-registry-crosscheck.mjs';
import {runRegisteredTrialLane} from './medical-registered-trial-lane.mjs';
import {validateRegistryLedgerState} from './medical-registry-observation-ledger.mjs';

export const MEDICAL_SOURCE_REFRESH_MS=6*60*60*1000;
export const MEDICAL_RETRY_MS=30*60*1000;
const STATE_SCHEMA='evercraft.medical.nextgen-resident-state.v1';
const REPORT_SCHEMA='evercraft.medical.nextgen-resident-cycle.v1';
const sha=v=>'sha256:'+createHash('sha256').update(JSON.stringify(v)).digest('hex');
const shaPattern=/^sha256:[0-9a-f]{64}$/;
const sourceRoot=path.resolve(new URL('../../',import.meta.url).pathname);
function atomicallyWrite(file,value){
 const dir=path.dirname(file);
 if(fs.lstatSync(dir).isSymbolicLink())throw Error('unsafe_private_dir_symlink');
 if(fs.existsSync(file)&&fs.lstatSync(file).isSymbolicLink())throw Error('unsafe_private_file_symlink');
 const temp=path.join(dir,'.'+path.basename(file)+'.'+process.pid+'.'+randomBytes(6).toString('hex')+'.tmp');
 try{
  fs.writeFileSync(temp,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
  fs.renameSync(temp,file);
 }finally{if(fs.existsSync(temp))fs.unlinkSync(temp);}
}
function ownPrivateDir(file){
 const s=fs.lstatSync(file);
 if(!s.isDirectory()||s.isSymbolicLink()||(s.mode&0o077)!==0||
    typeof process.getuid!=='function'||s.uid!==process.getuid())
   throw Error('owner_private_directory_required');
 return file;
}
// Mainline Core workspace is owner-owned 0750, while both research
// children remain strict 0700. Do not grant group write or any world access.
// Historical owner-private 0700 parents remain accepted without migration.
function ownMedicalParentDir(dir){
 const stat=fs.lstatSync(dir),mode=stat.mode&0o777;
 if(!stat.isDirectory()||stat.isSymbolicLink()||
   typeof process.getuid!=='function'||stat.uid!==process.getuid()||
   !(mode===0o700||(path.basename(dir)==='workspace'&&mode===0o750))||
   fs.realpathSync(dir)!==dir)
   throw Error('medical_private_parent_directory_required');
 return dir;
}
function privateState(file){
 if(!fs.existsSync(file))return null;
 const s=fs.lstatSync(file);
 if(!s.isFile()||s.isSymbolicLink()||(s.mode&0o077)!==0||
    s.size>1500000 || typeof process.getuid!=='function' || s.uid!==process.getuid())
    throw Error('unsafe_medical_persisted_state');
 const state=JSON.parse(fs.readFileSync(file,'utf8'));
 if(!validateMedicalResidentState(state))throw Error('medical_state_receipt_invalid');
 return state;
}
export function validateMedicalResidentState(state){
 if(state?.schema!==STATE_SCHEMA || !shaPattern.test(String(state?.receipt_hash??'')))return false;
 const {receipt_hash,...body}=state;
 if(sha(body)!==receipt_hash ||
    !Number.isSafeInteger(state.last_company_tick)||state.last_company_tick<0||
    !['source_observed','source_held'].includes(state.last_source_status)||
    !Number.isFinite(Date.parse(state.last_attempt_at)) ||
    !Number.isFinite(Date.parse(state.updated_at)))return false;
 if(state.last_success_at!==null && !Number.isFinite(Date.parse(state.last_success_at)))return false;
 return state.last_source_receipt===null || shaPattern.test(String(state.last_source_receipt));
}
export function validateMedicalNextgenPaths({companyOutDir,medicalOutDir}={}){
 if(typeof companyOutDir!=='string'||typeof medicalOutDir!=='string'||
  !path.isAbsolute(companyOutDir)||!path.isAbsolute(medicalOutDir))throw Error('absolute_private_paths_required');
 const company=path.resolve(companyOutDir),root=path.resolve(medicalOutDir);
 if(path.basename(company)!=='kaidance-company-heartbeat'||
    path.basename(root)!=='kaidance-medical-discovery'||
    path.dirname(company)!==path.dirname(root)||
    root===company||root===sourceRoot||root.startsWith(sourceRoot+path.sep))
    throw Error('medical_must_be_private_company_sibling');
 const parent=ownMedicalParentDir(path.dirname(company));
 ownPrivateDir(company);
 if(fs.existsSync(root))ownPrivateDir(root);
 else fs.mkdirSync(root,{mode:0o700});
 ownPrivateDir(root);
 // Validate the same real parent, never an arbitrary symlinked alias.
 if(fs.realpathSync(path.dirname(root))!==parent||fs.realpathSync(root)!==root)
    throw Error('medical_realpath_mismatch');
 return root;
}
export function decideMedicalRefresh({previous=null,now=new Date(),companyTick}={}){
 const tick=Math.floor(+new Date(now)/300000);
 if(!Number.isSafeInteger(companyTick)||companyTick!==tick)
   return {status:'unverified_company_tick',due:false};
 if(previous && !validateMedicalResidentState(previous))
   return {status:'invalid_prior_state',due:false};
 if(previous && companyTick<=previous.last_company_tick)
   return {status:companyTick===previous.last_company_tick?'same_company_tick':'clock_rollback',due:false};
 if(!previous)return {status:'first_owned_source_capture_due',due:true};
 const diff=+new Date(now)-Date.parse(previous.last_attempt_at);
 if(!Number.isFinite(diff)||diff<0)return {status:'clock_rollback',due:false};
 const window=previous.last_source_status==='source_observed'?MEDICAL_SOURCE_REFRESH_MS:MEDICAL_RETRY_MS;
 return diff>=window?{status:'source_refresh_due',due:true}:
  {status:'heartbeat_reconciliation_only',due:false};
}
// The owner must move BOTH prior research state ledgers into NextGen's durable
// private folder before source polling. Missing state is not an empty archive.
// Untrusted/broken imports freeze the lane, leaving originals untouched.
export function verifyMedicalHistoryHandoff(root) {
 const paths=[
  {file:path.join(root,'medical-evidence-triage','state.json'),family:'triage'},
  {file:path.join(root,'medical-registered-trials','history','state.json'),family:'registry'}
 ];
 const status={};
 for(const item of paths){
  if(!fs.existsSync(item.file))return {
   status:'existing_research_history_handoff_required',family:item.family
  };
  try{
   const parent=fs.lstatSync(path.dirname(item.file));
   const st=fs.lstatSync(item.file);
   if(parent.isSymbolicLink()||!parent.isDirectory()||(parent.mode&0o077)!==0||
    !st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0||st.size>3000000||
    typeof process.getuid!=='function'||st.uid!==process.getuid())
    return{status:'untrusted_research_history_hold',family:item.family};
   const data=JSON.parse(fs.readFileSync(item.file,'utf8'));
   if(item.family==='triage'){
    if(data?.schema!=='evercraft.medical.evidence-triage-state.v1'||
       !Array.isArray(data.records)||data.records.length<1||data.records.length>500)
     return{status:'invalid_triage_handoff_hold',family:item.family};
   }else if(!validateRegistryLedgerState(data)||!Array.isArray(data.records)||data.records.length<1)
     return{status:'invalid_registry_handoff_hold',family:item.family};
   status[item.family]='validated';
  }catch{return{status:'unreadable_research_history_hold',family:item.family};}
 }
 return {status:'research_history_handoff_verified',families:status};
}

export async function refreshMedicalResearchSources({
 root,now=new Date(),fetcher=globalThis.fetch
}={}){
 // Reuse the ENTIRE v1-v9 source and scientific-review chain. Never treat a
 // missing historical ledger as a fresh discovery just because this is a new host.
 const handoff=verifyMedicalHistoryHandoff(root);
 if(handoff.status!=='research_history_handoff_verified')
  throw Error(handoff.status);
 const dir=name=>path.join(root,name);
 const watch=await runScienceHazardWatch({fetcher,now,outDir:dir('science-hazard-watch')});
 const brief=writeMedicalEvidenceBrief({watch:watch.report,now,outDir:dir('medical-evidence-radar')});
 const abstracts=await writeMedicalAbstractEvidence({
  watch:watch.report,fetcher,now,outDir:dir('medical-abstract-evidence')
 });
 const triageDir=dir('medical-evidence-triage');
 const oldFile=path.join(triageDir,'state.json');
 let old=null;
 if(fs.existsSync(oldFile)){
  const st=fs.lstatSync(oldFile);
  if(!st.isFile()||st.isSymbolicLink()||st.size>3000000)
   throw Error('medical_triage_history_unsafe');
  old=JSON.parse(fs.readFileSync(oldFile,'utf8'));
  if(old?.schema!=='evercraft.medical.evidence-triage-state.v1' ||
     !Array.isArray(old.records))throw Error('medical_triage_history_invalid');
 }
 const triage=writeMedicalEvidenceTriage({
  abstractReport:abstracts,previous:old,now,outDir:triageDir
 });
 const review=writeMedicalReviewPacket({
  abstractReport:abstracts,triageReport:triage.report,now,
  outDir:dir('medical-review-packets')
 });
 const registry=await writeRegistryCrosscheck({
  abstracts,review,fetcher,now,outDir:dir('medical-registry-crosscheck')
 });
 const trials=await runRegisteredTrialLane({
  fetcher,now,outDir:dir('medical-registered-trials')
 });
 const observed=watch.report.lanes.medical_research?.status==='observed' &&
  ['abstracts_observed_unreviewed','partial_abstract_coverage'].includes(abstracts.status) &&
  trials.discovery.source_status==='source_indexed_unreviewed' &&
  trials.historical_review_queue_status==='source_linked_review_required';
 return {
  status:observed?'source_observed':'source_held',
  source_receipt:trials.receipt_hash,
  counts:{
   general_abstracts_retrieved:abstracts.abstracts_retrieved,
   trial_candidates:trials.discovery.explicitly_registered_papers,
   exact_registry_identifiers:trials.official_nct_ids_confirmed,
   historical_review_tasks:trials.historical_review_queue_counts?.official_nct_history_tasks||0,
   verified_clinical_outcomes:0,auto_publications:0
  },
  source_status:{
   public_watch:watch.report.lanes.medical_research?.status||'held',
   abstracts:abstracts.status,
   triage:triage.report.source_status,
   reviewer:review.source_status,
   independent_registry:registry.source_status,
   registered_trials:trials.discovery.source_status,
   historical_review:trials.historical_review_queue_status
  },
  publication_disposition:brief.publication_disposition
 };
}
// Read-only sanity proof for the ACTUAL owner host. This does not attest node
// identity, prove a supervisor service ran, or prove mission publisher ingress.
export function inspectMedicalNextgenReadback({
 companyOutDir,medicalOutDir,now=new Date()
}={}){
 let root;
 try{
  if(!companyOutDir||!medicalOutDir)return{status:'private_host_paths_missing'};
  const company=path.resolve(companyOutDir),medical=path.resolve(medicalOutDir);
  if(path.basename(company)!=='kaidance-company-heartbeat'||
     path.basename(medical)!=='kaidance-medical-discovery'||
     path.dirname(company)!==path.dirname(medical)||
     !fs.existsSync(medical))return {status:'medical_private_host_binding_missing'};
  ownMedicalParentDir(path.dirname(company));ownPrivateDir(company);ownPrivateDir(medical);
  root=medical;
  const state=privateState(path.join(root,'state.json'));
  if(!state)return{status:'medical_resident_state_missing'};
  const readReport=file=>{
   const st=fs.lstatSync(file);
   if(st.isSymbolicLink()||!st.isFile()||(st.mode&0o077)!==0||
      typeof process.getuid()!=='number'||st.uid!==process.getuid()||
      st.size>800000)throw Error('unsafe_resident_readback');
   return JSON.parse(fs.readFileSync(file,'utf8'));
  };
  const report=readReport(path.join(root,'latest.json'));
  const snapshot=readReport(path.join(root,'mission-snapshot.json'));
  const {receipt_hash,...body}=report;
  if(report.schema!==REPORT_SCHEMA||sha(body)!==receipt_hash||
     report.new_state_receipt!==state.receipt_hash||
     report.company_tick!==state.last_company_tick||
     report.clinical_outcomes_verified!==0 ||
     report.journal_publications!==0||report.clip_publications!==0||
     report.publication_authorized!==false||
     snapshot.schema!=='evercraft.kaidance.mission-snapshot.v1'||
     snapshot.snapshot_ref!==receipt_hash || snapshot.counts?.admitted!==0)
    return{status:'medical_resident_receipt_mismatch'};
  const age=+new Date(now)-Date.parse(report.observed_at);
  if(!Number.isFinite(age)||age< -60000||age>15*60000)
   return{status:'medical_resident_receipt_stale'};
  return {
   status:'local_medical_receipts_consistent',
   last_company_tick:state.last_company_tick,
   last_source_status:state.last_source_status,
   latest_report_receipt:receipt_hash,
   state_receipt:state.receipt_hash,
   source_receipt:state.last_source_receipt,
   source_last_success_at:state.last_success_at,
   publisher_ingress_verified:false,
   supervisor_cycle_verified:false,
   owner_node_attestation_verified:false,
   clinical_claims_verified:0,publication_authorized:false
  };
 }catch{return{status:'medical_resident_private_readback_hold'};}
}

export async function runMedicalNextgenPulse({
 enabled=false,githubActions=false,companyOutDir,medicalOutDir,
 companyTick,companyDuplicate=false,now=new Date(),
 sourceRefresh=refreshMedicalResearchSources
}={}){
 if(!enabled)return {status:'not_admitted',source_queries:0};
 if(githubActions)return {status:'owned_runtime_not_verified_in_ci',source_queries:0};
 if(companyDuplicate)return {status:'company_heartbeat_duplicate',source_queries:0};
 let root;
 try{root=validateMedicalNextgenPaths({companyOutDir,medicalOutDir});}
 catch{return {status:'private_output_not_admitted',source_queries:0};}
 let previous;
 try{previous=privateState(path.join(root,'state.json'));}
 catch{return {status:'invalid_existing_state_hold',source_queries:0};}
 // The local v1-v9 journals must be present and verified before any new
 // state, source request, or publication-bound receipt can be issued.
 const handoff=verifyMedicalHistoryHandoff(root);
 if(handoff.status!=='research_history_handoff_verified')
  return {status:handoff.status,source_queries:0};
 const decision=decideMedicalRefresh({previous,companyTick,now});
 if(['unverified_company_tick','invalid_prior_state','clock_rollback','same_company_tick'].includes(decision.status))
  return {status:decision.status,source_queries:0};
 let research=null,reason=null;
 if(decision.due) {
  try{
   research=await sourceRefresh({root,now});
   if(!['source_observed','source_held'].includes(research?.status) ||
      !shaPattern.test(String(research?.source_receipt??'')) ||
      !research?.counts ||
      research.counts.verified_clinical_outcomes!==0 ||
      research.counts.auto_publications!==0)
     throw Error('medical_source_receipt_contract_invalid');
  }catch{reason='medical_source_run_failed_or_unverified';}
 }
 const lastStatus=decision.due?
   research?.status||'source_held':previous?.last_source_status||'source_held';
 const lastAttempt=decision.due?now.toISOString():previous.last_attempt_at;
 const lastSuccess=decision.due&&research?.status==='source_observed'?
   now.toISOString():previous?.last_success_at||null;
 const body={
  schema:STATE_SCHEMA,updated_at:now.toISOString(),
  last_company_tick:companyTick,
  last_attempt_at:lastAttempt,last_success_at:lastSuccess,
  last_source_status:lastStatus,
  last_source_receipt:decision.due?
    research?.source_receipt||previous?.last_source_receipt||null:
    previous?.last_source_receipt||null
 };
 const state={...body,receipt_hash:sha(body)};
 const reportBody={
  schema:REPORT_SCHEMA,observed_at:now.toISOString(),company_tick:companyTick,
  status:decision.due?(reason?'source_failure_hold':lastStatus):decision.status,
  source_queries:decision.due?1:0, // source-refresh cycles, not individual HTTP requests
  last_source_attempt_at:lastAttempt,last_successful_source_at:lastSuccess,
  source_receipt:state.last_source_receipt,
  source_summary:research?.counts||null,
  source_states:research?.source_status||null,
  previous_state_receipt:previous?.receipt_hash||null,
  new_state_receipt:state.receipt_hash,
  error_code:reason,
  scientific_review:'independent_full_text_and_historical_protocol_review_required',
  clinical_outcomes_verified:0,verified_registry_amendments:0,
  journal_publications:0,clip_publications:0,publication_authorized:false,
  execution_authority:'existing_systemia_company_heartbeat_only',
  physical_node_attestation:'not_performed_by_this_software',
  source_refresh_floor_seconds:MEDICAL_SOURCE_REFRESH_MS/1000
 };
 const report={...reportBody,receipt_hash:sha(reportBody)};
 const snapshotBody={
  schema:'evercraft.kaidance.mission-snapshot.v1',
  snapshot_ref:report.receipt_hash,observed_at:now.toISOString(),
  counts:{
   scanned:decision.due?1:0,
   changed:decision.due&&lastStatus==='source_observed'?1:0,
   admitted:0,
   held:decision.due&&lastStatus==='source_held'?1:0
  },
  evidence_refs:[report.receipt_hash, ...(state.last_source_receipt?[state.last_source_receipt]:[])]
 };
 atomicallyWrite(path.join(root,'state.json'),state);
 atomicallyWrite(path.join(root,'latest.json'),report);
 atomicallyWrite(path.join(root,'mission-snapshot.json'),snapshotBody);
 return {status:report.status,source_queries:report.source_queries,
  source_receipt:state.last_source_receipt,receipt_hash:report.receipt_hash,
  last_successful_source_at:lastSuccess,
  state_receipt:state.receipt_hash,
  publication_authorized:false,clinical_outcomes_verified:0};
}
