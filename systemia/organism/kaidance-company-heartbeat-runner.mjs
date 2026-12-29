#!/usr/bin/env node
// A source-bound, bounded company heartbeat lane. This does not grant code-write
// authority, send outreach, deploy software, or forge a production Kaidance pulse.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {planCompanyHeartbeat,validateCompanyLanes,projectCompanyMissionReviewCounts} from './kaidance-company-heartbeat.mjs';
import {researchCycle} from '../evermaps/cemetery/research-cycle.mjs';
import {classifyNext} from '../evermaps/cemetery/source-classification.mjs';
import {writeKaidanceNextAction} from './kaidance-next-action.mjs';
import {runRevenuePulse} from '../proof-first-sales/kaidance-revenue-pulse.mjs';
import {commercialContinuityPulse} from '../revenue-desk/commercial-continuity-review.mjs';
import {runGmailArchiveHeartbeat} from '../revenue-desk/owned-gmail-archive-heartbeat.mjs';
import {runGlobalOpportunityScout} from './kaidance-global-opportunity-scout.mjs';
import {runKaidanceCreativeDevelopment} from './kaidance-creative-development.mjs';
import {runLearningCommunityCycle} from './kaidance-learning-community-cycle.mjs';
import {runAirCoreDevelopmentCycle} from './kaidance-aircore-development.mjs';
import {runPrivateResearchContinuity} from './kaidance-rd-continuity.mjs';
import {inspectAliEvSessionContinuity,alievSessionReviewCandidate} from './kaidance-aliev-session-continuity.mjs';
import {runPrivateCompanyInventory} from './goal-continuation-inventory.mjs';
import {runMedicalNextgenPulse} from './kaidance-medical-nextgen-cycle.mjs';
import {runForestCompanyPulse} from './kaidance-forest-growth-cycle.mjs';
import {runNextgenHandoff} from './kaidance-nextgen-handoff.mjs';
import {runFridayAtmosphere,atmosphereReviewCandidates,editionBacklog} from './kaidance-atmosphere-friday.mjs';
import {runResearchCourierTick} from '../wing-courier/kaidance-research-custody.mjs';
import {runPromptForgeTick} from '../prompt-forge/durable-planning.mjs';
import {runResidentPhoneCanary} from '../mission-bridge/resident-phone-canary.mjs';
import {inspectEarthPulseSource,earthPulseReviewCandidate} from './kaidance-earth-pulse-source.mjs';
import {reviewGemsResearchSource} from './kaidance-gems-research-continuity.mjs';
import {runInternalOpsContinuity} from '../internal-ops/decision-lab/continuity.mjs';
import {inspectHackathonIntake} from './kaidance-hackathon-intake.mjs';
import {inspectFindMyPartDemand,findMyPartRevenueReviewCandidate} from './kaidance-findmypart-demand-evidence.mjs';
import {runEventOpportunityScout} from '../events/event-opportunity-scout-runner.mjs';
import {runSAMEventScout} from '../events/event-opportunity-us-sam-runner.mjs';
import {runRegionalEventReview} from '../events/event-opportunity-regional-review-runner.mjs';
const sourceRoot=path.resolve(fileURLToPath(new URL('../../',import.meta.url)));
const sha=value=>'sha256:'+createHash('sha256').update(value).digest('hex');
function readJson(file){return JSON.parse(fs.readFileSync(file,'utf8'))}
function atomicJson(file,value){
 fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
 if(fs.lstatSync(path.dirname(file)).isSymbolicLink())throw Error('company_output_symlink_refused');
 if(fs.existsSync(file)&&fs.lstatSync(file).isSymbolicLink())throw Error('company_output_file_symlink_refused');
 const temp=file+'.'+process.pid+'.'+randomBytes(5).toString('hex')+'.tmp';
 try{fs.writeFileSync(temp,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});fs.renameSync(temp,file)}
 finally{if(fs.existsSync(temp))fs.unlinkSync(temp)}
}
export function sourceFingerprint(root,files){
 const hash=createHash('sha256');
 for(const file of [...files].sort()){
  if(!/^(?:(?:public\/worlds|tests)\/[a-z0-9./-]+|research\/reality-engine\/(?:benchmark\.py|demo\.html|depth-motion\.mjs|depth-demo\.html|selective\.mjs))$/.test(file)||file.includes('..'))throw Error('untrusted_company_source_path');
  const full=path.join(root,file);
  if(fs.lstatSync(full).isSymbolicLink())throw Error('company_source_symlink_refused');
  hash.update(file+'\0');hash.update(fs.readFileSync(full));hash.update('\0');
 }
 return 'sha256:'+hash.digest('hex');
}
function eventScoutReview(out,now){
 // A sibling receipt from the SAME existing Kaidance workflow, never a new runner.
 if(path.basename(out)!=='kaidance-company-heartbeat')
  return {status:'not_in_canonical_heartbeat_root',candidates:[]};
 const file=path.join(path.dirname(out),'event-opportunity-scout/state.json');
 try{
  if(!fs.existsSync(file))return {status:'no_source_receipt',candidates:[]};
  const st=fs.lstatSync(file);
  if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0||st.size>256*1024)
   return {status:'unsafe_source_receipt',candidates:[]};
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  if(data.schema!=='evercraft.events.opportunity-scout-state.v1'||
    data.observation?.schema!=='evercraft.events.opportunity-review.v1')
   return {status:'wrong_source_schema',candidates:[]};
  const age=new Date(now).getTime()-Date.parse(data.last_success_at);
  if(!Number.isFinite(age)||age<0||age>8*3600000)
   return {status:'stale_or_unverified_source',candidates:[]};
  const candidates=(data.observation.candidates||[]).filter(c=>
   /^event:[a-f0-9]{20}$/.test(c?.opportunity_key||'')&&
   c.outreach_authorized===false&&c.dispatch_authorized===false&&
   (()=>{try{const u=new URL(c.source_url);
    return u.protocol==='https:'&&
     u.hostname==='www.find-tender.service.gov.uk'&&
     !u.username&&!u.password&&!u.hash;
    }catch{return false}})()&&
   c.buyer_contact_verified===false&&c.revenue_confirmed===false&&
   (!c.deadline||Date.parse(c.deadline)>new Date(now).getTime()))
   .slice(0,6);
  return {status:'read_only_review_candidates',candidates};
 }catch{return {status:'unreadable_source_receipt',candidates:[]}}
}
function usSAMScoutReview(out,now){
 if(path.basename(out)!=='kaidance-company-heartbeat')
  return {status:'not_in_canonical_heartbeat_root',candidates:[]};
 const file=path.join(path.dirname(out),'event-opportunity-us-sam/state.json');
 try{
  if(!fs.existsSync(file))return {status:'no_us_source_receipt',candidates:[]};
  const st=fs.lstatSync(file);
  if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0||st.size>256*1024)
   return {status:'unsafe_us_receipt',candidates:[]};
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  if(data?.schema!=='evercraft.events.us-sam-scout-state.v1'||
    data.observation?.schema!=='evercraft.events.us-sam-review.v1')
    return {status:'us_source_not_connected_or_schema_invalid',candidates:[]};
  const age=new Date(now).getTime()-Date.parse(data.last_success_at);
  if(!Number.isFinite(age)||age<0||age>8*3600000)
   return {status:'us_source_stale',candidates:[]};
  const list=(data.observation.candidates||[]).filter(c=>{
   try{const u=new URL(c?.source_url||'');
    return /^event:[a-f0-9]{20}$/.test(c?.opportunity_key||'')&&
     c.source==='us_sam_public_v2'&&
     u.protocol==='https:'&&['sam.gov','www.sam.gov','beta.sam.gov'].includes(u.hostname)&&
     /^\/opp\/[a-f0-9]{32}\/view\/?$/i.test(u.pathname)&&
     !u.username&&!u.password&&!u.hash&&!u.search&&
     c.outreach_authorized===false&&c.dispatch_authorized===false&&
     c.buyer_contact_verified===false&&c.revenue_confirmed===false&&
     (!c.deadline||Date.parse(c.deadline)>new Date(now).getTime());
   }catch{return false}
  }).slice(0,6);
  return {status:'read_only_us_review_candidates',candidates:list};
 }catch{return {status:'unreadable_us_source_receipt',candidates:[]}}
}
function regionalEventReview(out,now){
 // This is NOT a browser crawler. Only consume a recent, source-reviewed,
 // local regional receipt already created by the existing Kaidance workflow.
 if(path.basename(out)!=='kaidance-company-heartbeat')
  return {status:'not_in_canonical_heartbeat_root',candidates:[]};
 const file=path.join(path.dirname(out),'event-opportunity-regional/state.json');
 try{
  if(!fs.existsSync(file))return {status:'regional_receipt_missing',candidates:[]};
  const st=fs.lstatSync(file);
  if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0||st.size>256*1024)
   return {status:'regional_receipt_unsafe',candidates:[]};
  const obj=JSON.parse(fs.readFileSync(file,'utf8'));
  if(obj.schema!=='evercraft.events.regional-intake-state.v1'||
    obj.source_portal_live_verified!==false||
    obj.observation?.schema!=='evercraft.events.regional-review.v1')
   return {status:'regional_receipt_invalid',candidates:[]};
  const age=new Date(now).getTime()-Date.parse(obj.observed_at);
  if(!Number.isFinite(age)||age<0||age>15*60*1000)
   return {status:'regional_receipt_stale',candidates:[]};
  const valid=(obj.observation.candidates||[]).filter(c=>{
   try{const u=new URL(c?.source_url||'');
    return /^event:[a-f0-9]{20}$/.test(c.opportunity_key||'')&&
     u.protocol==='https:'&&u.hostname==='oregonbuys.gov'&&
     u.pathname==='/bso/external/bidDetail.sda'&&
     u.searchParams.size===3&&
     /^S-[A-Z0-9]{3,12}-\d{8}$/.test(u.searchParams.get('docId')||'')&&
     u.searchParams.get('external')==='true'&&
     u.searchParams.get('parentUrl')==='close'&&
     !u.username&&!u.password&&!u.hash&&
     c.source==='oregonbuys_manual_verified_notice'&&
     c.outreach_authorized===false&&c.dispatch_authorized===false&&
     c.buyer_contact_verified===false&&c.revenue_confirmed===false&&
     Date.parse(c.deadline)>new Date(now).getTime()&&
     Number.isFinite(Date.parse(c.reviewed_on+'T00:00:00Z'))&&
     new Date(now).getTime()-Date.parse(c.reviewed_on+'T00:00:00Z')<=72*3600000;
   }catch{return false}
  }).slice(0,4);
  return {status:'regional_manual_review_only',candidates:valid};
 }catch{return {status:'regional_receipt_unreadable',candidates:[]}}
}
function countWorkflowManifests(root,max=30000){
 let files=0,count=0;
 function walk(dir,depth=0){
  if(depth>7)return;
  for(const item of fs.readdirSync(dir,{withFileTypes:true})){
   if(++files>max)throw Error('company_workflow_inventory_budget_exceeded');
   if(item.isSymbolicLink())continue;
   const abs=path.join(dir,item.name);
   if(item.isDirectory())walk(abs,depth+1);
   else if(item.isFile()&&item.name.endsWith('.workflow.json'))count++;
  }
 }
 walk(path.join(root,'systemia'));
 return count;
}
// Only a bounded, dated source-observation receipt can enter the company
// heartbeat. Receipt data is not publication permission or a live hazard claim.
export function classifyAiWReceipt(value,now=new Date()){
 if(!value)return {status:'not_connected',review_candidates:[],sources_observed:0};
 if(value.schema!=='evercraft.aiw.evidence-watch.v1'||
    value.project_key!=='american-infrastructure-watch'||
    value.source_authority!=='fhwa_official_public_only'||
    value.no_auto_approval!==true||
    value.no_public_data_mutation!==true||
    value.production_changes!==0||value.publications_authorized!==0||
    value.ingested_bridge_records!==0||
    !Array.isArray(value.sources)||value.sources.length>8||
    !Array.isArray(value.review_candidates)||value.review_candidates.length>8)
  return {status:'invalid',review_candidates:[],sources_observed:0};
 const age=new Date(now).getTime()-Date.parse(value.observed_at);
 if(!Number.isFinite(age)||age< -60000||age>48*3600*1000)
  return {status:'stale',review_candidates:[],sources_observed:0};
 const validCandidates=value.review_candidates.every(x=>
  typeof x.key==='string'&&/^aiw:[a-z0-9-]+:source-(?:change|unverified)$/.test(x.key)&&
  typeof x.source_key==='string'&&
  x.approval_required===true&&x.publication_authorized===false);
 if(!validCandidates)return {status:'invalid',review_candidates:[],sources_observed:0};
 return {status:'verified_receipt',last_observed_at:value.observed_at,
  source_state:value.status,review_candidates:value.review_candidates,
  sources_observed:value.sources.length,
  changed_source_keys:value.changed_source_keys||[],
  unverified_source_keys:value.unverified_source_keys||[],
  publication_authorized:false};
}
export function classifyGlobalOpportunityReceipt(value,now=new Date()){
 if(!value)return {status:'not_connected',review_candidates:[],sources_observed:0};
 if(value.schema!=='evercraft.kaidance.global-opportunity-scout.v1'||
    value.heartbeat_seconds!==300||
    !['fetched','cooldown','stale','held_source_error'].includes(value.status)||
    value.authority?.source_metadata_only!==true||
    value.authority?.systemia_review_required!==true||
    value.authority?.real_buyer_verified!==false||
    value.authority?.contract_eligibility_verified!==false||
    value.authority?.outreach_authorized!==false||
    value.authority?.bid_or_application_authorized!==false||
    value.authority?.payment_authorized!==false||
    value.authority?.production_mutations!==0||
    !Array.isArray(value.review_candidates)||value.review_candidates.length>12||
    typeof value.receipt_hash!=='string'||
    value.receipt_hash!==sha(JSON.stringify({...value,receipt_hash:null})))
   return {status:'invalid',review_candidates:[],sources_observed:0};
 const clock=+new Date(now),age=clock-Date.parse(value.observed_at);
 if(!Number.isFinite(age)||age< -60000||age>15*60000)
   return {status:'stale',review_candidates:[],sources_observed:0};
 if(value.status==='stale'||value.status==='held_source_error')
   return {status:value.status,review_candidates:[],sources_observed:0};
 const sourceAge=clock-Date.parse(value.last_source_checked_at||'');
 if(!Number.isFinite(sourceAge)||sourceAge< -60000||sourceAge>24*3600000)
  return {status:'stale',review_candidates:[],sources_observed:0};
 const accepted=new Set(['faie','evermaps','evercraft-research','evercraft-remote-ops','site-survive','evercraft-property-services']);
 const valid=value.review_candidates.every(row=>
   /^global:worldbank:op[0-9]{6,10}$/.test(row?.work_key||'')&&
   /^https:\/\/projects\.worldbank\.org\/en\/projects-operations\/procurement-detail\/OP[0-9]{6,10}$/.test(row?.source_url||'')&&
   typeof row.country==='string'&&row.country.length<=100&&
   typeof row.title==='string'&&row.title.length<=220&&
   Array.isArray(row.fit_offer_keys)&&row.fit_offer_keys.length>0&&
   row.fit_offer_keys.every(x=>accepted.has(x))&&
   row.contract_eligibility==='unverified'&&
   row.deadline_status==='verify_on_official_notice'&&row.deadline_at===null&&
   row.revenue_usd===null&&row.outreach_authorized===false&&
   row.application_authorized===false&&row.payment_verified===false);
 if(!valid)return {status:'invalid',review_candidates:[],sources_observed:0};
 return {status:'verified_source_receipt',review_candidates:value.review_candidates,
  sources_observed:value.source_request_performed?Number(value.source_rows_observed||0):0,
  newly_seen:value.new_candidate_count||0,last_source_checked_at:value.last_source_checked_at,
  last_source_state:value.status,receipt_hash:value.receipt_hash,
  outreach_authorized:false,payment_verified:false};
}
// Authenticated, bounded GitHub source report from Kaidance's own Network PR
// observer. A CI pass or a source commit is never a physical outage receipt.
export function classifyNetworkDevelopmentReceipt(v,now=new Date()){
 const empty={status:'not_connected',review_candidates:[],newly_seen:0};
 if(!v)return empty;
 const accepted=new Set(['ci_failed','ci_pending','field_gate_due','merged_needs_readback','held_source']);
 const allowed={
  ci_failed:'investigate_failed_network_ci',
  ci_pending:'reconcile_network_ci_run',
  field_gate_due:'run_authorized_cross_device_encrypted_outage_test',
  merged_needs_readback:'verify_owned_network_runtime_and_field_receipts',
  held_source:'reconcile_network_pr_source'
 };
 const age=+new Date(now)-Date.parse(v.observed_at);
 if(!Number.isFinite(age)||age< -60000||age>15*60000)return {...empty,status:'stale'};
 const valid=v.schema==='evercraft.kaidance.network-development.v1'&&
  v.repo==='jgaethle10/forge-operator'&&v.pr_number===2240&&
  v.heartbeat_seconds===300&&accepted.has(v.phase)&&
  v.source_reference==='github:jgaethle10/forge-operator:pull:2240'&&
  v.worker_dispatched===false&&v.code_changes===0&&v.automatic_pr_writes===0&&
  v.production_deployments===0&&v.carrier_contacts===0&&
  v.operator_review_required===true&&v.field_validation_verified===false&&
  v.encrypted_two_host_delivery_verified===false&&v.real_wan_outage_verified===false&&
  /^sha256:[a-f0-9]{64}$/.test(v.decision_ref||'')&&
  v.receipt_hash===sha(JSON.stringify({...v,receipt_hash:null}))&&
  (v.head_sha===null||/^[a-f0-9]{40}$/.test(v.head_sha))&&
  (v.source_authority==='github_rest_read_only'||v.source_authority==='not_connected')&&
  Array.isArray(v.checks)&&v.checks.length<=2&&
  v.checks.every(x=>['Network Saban Offline Resilience Tests','Forge checks'].includes(x.name)&&
   ['success','failed','held','pending'].includes(x.status))&&
  v.candidate?.lane_key==='education-network'&&
  v.candidate?.work_key==='network:'+v.phase+':'+(v.head_sha?v.head_sha.slice(0,12):'unverified')&&
  v.candidate?.action===allowed[v.phase]&&
  v.candidate?.execution_authorized===false&&
  v.candidate?.code_write_authorized===false&&
  v.candidate?.production_mutation_authorized===false&&
  v.candidate?.field_validated===false&&
  [0,1].includes(v.newly_seen);
 if(!valid)return {...empty,status:'invalid'};
 if(v.source_authority!=='github_rest_read_only'||v.phase==='held_source')
  return {...empty,status:'held_source'};
 return {status:'verified_receipt',phase:v.phase,head_sha:v.head_sha,
  decision_ref:v.decision_ref,last_observed_at:v.observed_at,
  newly_seen:v.newly_seen,review_candidates:[v.candidate],
  field_validation_verified:false,execution_authorized:false};
}
// World Radio uses the SAME Kaidance heartbeat and Systemia next-action
// ledger as Worlds/Saban. GitHub metadata is a source receipt, not permission
// to execute a code-writing worker or deploy a broadcaster.
export function classifyWorldRadioDevelopmentReceipt(v,now=new Date()){
 const empty={status:'not_connected',review_candidates:[],newly_seen:0};
 if(!v)return empty;
 const phaseAction={
  held_source:'reconcile_world_radio_source_and_operator_authority',
  ci_pending:'reconcile_current_world_radio_checks',
  ci_failed:'investigate_current_world_radio_ci_failure',
  ci_green_development_queued:'review_next_bounded_world_radio_engineering_increment',
  merged_release_held:'verify_world_radio_owned_route_rights_and_physical_device'
 };
 const age=+new Date(now)-Date.parse(v.observed_at);
 if(!Number.isFinite(age)||age< -60000||age>15*60000)return {...empty,status:'stale'};
 const checks=['Evercraft Worlds browser projection','Systemia Chat Mission Bridge',
   'Evercraft Worlds owned public readiness (read-only)'];
 const status=v.source_review_status||'not_requested';
 const reviewingHold=v.phase==='ci_green_development_queued'&&
  ['source_read_or_integrity_hold','source_guardrail_gap_held'].includes(status);
 const proposalState=v.source_patch_candidate_status||'not_requested';
 const proposalReady=v.phase==='ci_green_development_queued'&&
  status==='review_complete_release_held'&&proposalState==='candidate_proposed';
 const proposalValid=!Object.hasOwn(v,'source_patch_candidate_status')||(
  ['not_requested','candidate_proposed','no_change_required',
   'held_source_review','held_source_identity','held_source_anchor_drift'].includes(proposalState)&&
  (proposalReady?/^sha256:[a-f0-9]{64}$/.test(v.source_patch_candidate_digest||''):
   v.source_patch_candidate_digest===null));
 const reviewValid=proposalValid&&(!Object.hasOwn(v,'source_review_status')||(
  ['not_requested','review_complete_release_held',
   'source_guardrail_gap_held','source_read_or_integrity_hold'].includes(status)&&
  v.source_review_runtime_dns_verified===false&&
  v.source_review_browser_redirect_verified===false&&
  typeof v.source_review_reused_from_private_cache==='boolean'&&
  (status==='not_requested'?
   v.source_review_head_sha===null&&v.source_review_receipt_ref===null:
   v.source_review_head_sha===v.head_sha)&&
  (['not_requested','source_read_or_integrity_hold'].includes(status)?
   v.source_review_receipt_ref===null:
   /^sha256:[a-f0-9]{64}$/.test(v.source_review_receipt_ref||''))));
 const valid=reviewValid&&
  v.schema==='evercraft.kaidance.world-radio-development.v1'&&
  v.repo==='jgaethle10/forge-operator'&&v.pr_number===1846&&
  v.mission_key==='evercraft-worlds-live-radio-development'&&
  v.goal_key==='world-radio-continuous-improvement'&&v.heartbeat_seconds===300&&
  v.source_reference==='github:jgaethle10/forge-operator:pull:1846'&&
  Object.hasOwn(phaseAction,v.phase)&&
  /^sha256:[a-f0-9]{64}$/.test(v.decision_ref||'')&&
  v.receipt_hash===sha(JSON.stringify({...v,receipt_hash:null}))&&
  (v.head_sha===null||/^[a-f0-9]{40}$/.test(v.head_sha))&&
  Array.isArray(v.checks)&&v.checks.length<=3&&
  v.checks.every(x=>checks.includes(x.name)&&
    ['pending','success','failed','held'].includes(x.status))&&
  [0,1].includes(v.newly_seen)&&v.code_changes===0&&
  v.worker_dispatched===false&&v.automatic_pr_writes===0&&
  v.production_deployments===0&&v.station_rights_verified===false&&
  v.physical_iphone_audio_verified===false&&
  v.owned_https_deployment_verified===false&&
  v.live_systemia_runtime_admitted===false&&
  v.candidate?.mission_key===v.mission_key&&
  v.candidate?.goal_key===v.goal_key&&
  v.candidate?.lane_key==='worlds'&&
  v.candidate?.work_key==='world-radio:'+v.phase+':'+
   (v.head_sha?v.head_sha.slice(0,12):'unverified')&&
  v.candidate?.action===(reviewingHold?'reconcile_current_world_radio_source_review':
   proposalReady?'review_radio_vote_patch_candidate_for_sandbox_proof':phaseAction[v.phase])&&
  (!proposalReady||v.candidate?.next_increment==='world-radio:untrusted-vote-metadata-red-green')&&
  v.candidate?.authority==='existing_systemia_saban_review_required'&&
  v.candidate?.dispatch_authorized===false&&
  v.candidate?.execution_authorized===false&&
  v.candidate?.code_write_authorized===false&&
  v.candidate?.production_mutation_authorized===false&&
  v.candidate?.release_authorized===false&&
  v.engineering_increment?.work_key==='world-radio:stream-redirect-dns-security-review';
 if(!valid)return {...empty,status:'invalid'};
 if(v.source_authority!=='github_rest_read_only'||v.phase==='held_source')
  return {...empty,status:'held_source'};
 return {status:'verified_receipt',phase:v.phase,head_sha:v.head_sha,
  decision_ref:v.decision_ref,last_observed_at:v.observed_at,
  newly_seen:v.newly_seen,review_candidates:[v.candidate],
  source_review_status:status,source_review_receipt_ref:v.source_review_receipt_ref||null,
  source_patch_candidate_status:proposalState,
  source_patch_candidate_digest:v.source_patch_candidate_digest||null,
  code_write_authorized:false,execution_authorized:false};
}
function readAiWReceipt(file){
 if(!file)return null;
 const abs=path.resolve(file),dir=path.dirname(abs);
 if(!fs.existsSync(abs))return null;
 if(fs.lstatSync(abs).isSymbolicLink()||fs.lstatSync(dir).isSymbolicLink())throw Error('aiw_receipt_symlink_refused');
 const stats=fs.statSync(abs);
 if(!stats.isFile()||stats.size>256000)throw Error('aiw_receipt_invalid_file');
 return JSON.parse(fs.readFileSync(abs,'utf8'));
}
// Only the explicitly configured owned resident invokes the same existing
// adapters here. GitHub Actions already runs them before the company pulse.
export async function runResidentEventSources({
 root=sourceRoot,outDir,now=new Date(),enabled=false,githubActions=false,
 apiKey='',uk=runEventOpportunityScout,us=runSAMEventScout,regional=runRegionalEventReview
}={}){
 if(!enabled||githubActions||typeof outDir!=='string'||!path.isAbsolute(outDir)||
    path.basename(path.resolve(outDir))!=='kaidance-company-heartbeat')
  return {status:'not_admitted',sources:[]};
 const out=path.resolve(outDir),parent=path.dirname(out),at=new Date(now);
 if(!Number.isFinite(at.getTime()))return {status:'invalid_clock',sources:[]};
 try{
  if(fs.existsSync(parent)&&fs.lstatSync(parent).isSymbolicLink())
   return {status:'unsafe_root',sources:[]};
  const existing=path.join(out,'state.json');
  if(fs.existsSync(existing)){
   const st=fs.lstatSync(existing);
   if(!st.isFile()||st.isSymbolicLink()||st.size>1024*1024)
    return {status:'unsafe_state',sources:[]};
   if(readJson(existing).tick>=Math.floor(at.getTime()/300000))
    return {status:'duplicate_or_clock_rollback',sources:[]};
  }
 }catch{return {status:'unsafe_state',sources:[]}}
 const jobs=[
  ['uk',()=>uk({outDir:path.join(parent,'event-opportunity-scout'),now:at,live:true})],
  ['us',()=>us({outDir:path.join(parent,'event-opportunity-us-sam'),now:at,live:true,apiKey})],
  ['regional',()=>regional({rootDir:root,outDir:path.join(parent,'event-opportunity-regional'),now:at})]
 ];
 const sources=[];
 for(const [key,run] of jobs){
  try{const r=await run();sources.push({key,status:r?.status||'unverified'});}
  catch{sources.push({key,status:'held_source_failure'});}
 }
 return {status:'reconciled',sources};
}
export function runCompanyHeartbeat({
 root=sourceRoot,outDir=path.join(sourceRoot,'artifacts/kaidance-company-heartbeat'),
 now=new Date(),proveWorlds=false,proveLearning=false,proveAirCore=false,
 learningCycle=runLearningCommunityCycle,aircoreCycle=runAirCoreDevelopmentCycle,
 spawn=spawnSync,aiwReceipt=null,globalOpportunityReceipt=null,networkDevelopmentReceipt=null,
 worldRadioDevelopmentReceipt=null,rdContinuityEnabled=false,rdAuthorityRoot='',internalOpsEnabled=false,
 revenuePulseEnabled=false,buyerDiscoveryDirectory='',commercialContinuityEnabled=false,
 commercialContinuityRoot='',commercialHistoricalFile='',commercialRecentFile='',atmosphereFriday={status:'not_observed',editions:[],publication_authorized:false}
}={}){
 const repo=path.resolve(root),out=path.resolve(outDir);
 const manifest=readJson(path.join(repo,'registry/kaidance-company-lanes.v1.json'));
 const products=readJson(path.join(repo,'registry/public-products.json'));
 const supervisor=readJson(path.join(repo,'systemia/core/resident-services.json'));
 validateCompanyLanes(manifest,products,supervisor);
 const statePath=path.join(out,'state.json');
 const previous=fs.existsSync(statePath)?readJson(statePath):null;
 const tick=Math.floor(new Date(now).getTime()/300000);
 if(previous&&previous.tick===tick)return {duplicate:true,tick,executed:false,reason:'heartbeat_tick_already_recorded'};
 if(previous&&previous.tick>tick)throw Error('company_clock_rollback');
 const worlds=manifest.lanes.find(x=>x.lane_key==='worlds');
 const fingerprint=sourceFingerprint(repo,worlds.source_files);
 const lastVerified=previous?.worlds_last_verified_at?Date.parse(previous.worlds_last_verified_at):0;
 const expired=!Number.isFinite(lastVerified)||new Date(now).getTime()-lastVerified>=worlds.proof_expiry_seconds*1000;
 const due=previous?.worlds_last_verified_fingerprint!==fingerprint||expired;
 let proof={status:due?'due_not_executed':'fresh_prior_evidence',executed:false,scope:'worlds_read_only_source_contracts'};
 if(due&&proveWorlds){
  const result=spawn(process.execPath,['--test',...worlds.proof_tests],{
   cwd:repo,encoding:'utf8',timeout:30000,maxBuffer:65536,
   env:{PATH:process.env.PATH||'/usr/bin:/bin',HOME:process.env.HOME||os.homedir()}
  });
  proof={status:result.status===0&&!result.error?'passed':'failed',executed:true,
   scope:'worlds_read_only_source_contracts',exit_code:Number.isInteger(result.status)?result.status:null,
   timeout:result.error?.code==='ETIMEDOUT',output_persisted:false};
 }
 // The same five-minute company clock owns a bounded learning/community
 // source ledger. No new scheduler, code writer, private data or publication.
 let learning=null;
 try{
  learning=learningCycle({root:repo,outDir:path.join(out,'learning-community'),
   now,runProofs:proveLearning===true,spawn});
 }catch(error){
  const raw=String(error?.message||'');
  learning={held:true,reason:/^learning_[a-z0-9_]+$/.test(raw)?raw:'learning_cycle_held',
   report:null,queue:null};
 }
 // AirCore is an unpublished product-engineering stream. Advance its bounded
 // source evidence on the existing company clock; never fabricate a bench test.
 let aircore=null;
 try{
  aircore=aircoreCycle({root:repo,outDir:path.join(out,'aircore-development'),
   now,runProofs:proveAirCore===true,spawn});
 }catch(error){
  const raw=String(error?.message||'');
  aircore={held:true,reason:/^aircore_[a-z0-9_]+$/.test(raw)?raw:'aircore_cycle_held',
   report:null,queue:null};
 }
 const planned=planCompanyHeartbeat({manifest,products,supervisor,previous,now,
  worldsFingerprint:fingerprint,proof,workflowManifestCount:countWorkflowManifests(repo)});
 const aiw=classifyAiWReceipt(aiwReceipt,now);
 const global=classifyGlobalOpportunityReceipt(globalOpportunityReceipt,now);
 const network=classifyNetworkDevelopmentReceipt(networkDevelopmentReceipt,now);
 const radio=classifyWorldRadioDevelopmentReceipt(worldRadioDevelopmentReceipt,now);
 const learningSummary=learning?.report?{
  state:'source_reconciled',tracked:learning.report.counts.tracked,
  source_proofs_run:learning.report.counts.source_proofs_run,
  passed:learning.report.counts.passed,
  failed:learning.report.counts.failed,
  development_review_count:learning.report.counts.needing_development_review,
  publication_authorized:false,autonomous_code_writes:0,
  child_or_member_data_access:false,
  execution_receipt_ref:learning.report_ref,
  authority:'existing_kaidance_heartbeat'
 }:{
  state:learning?.held?'held':learning?.duplicate?'duplicate_tick':'not_executed',
  reason:learning?.reason||null,
  tracked:0,source_proofs_run:0,passed:0,failed:0,
  publication_authorized:false,autonomous_code_writes:0,
  child_or_member_data_access:false
 };
 const aircoreSummary=aircore?.report?{
  state:'source_reconciled',mission_key:aircore.report.mission_key,
  source_status:aircore.report.source_status,
  source_fingerprint:aircore.report.source_fingerprint,
  source_proof_executed_this_tick:aircore.report.proof_executed_this_tick,
  physical_prototype_built:false,measured_cadr_cfm:null,
  worker_dispatched:false,partnership_outreach_authorized:false,
  execution_receipt_ref:aircore.receipt_ref
 }:{state:aircore?.held?'held':'not_executed',reason:aircore?.reason||null,
  physical_prototype_built:false,worker_dispatched:false};
 const researchContinuity=runPrivateResearchContinuity({enabled:rdContinuityEnabled,root:repo,outDir:out,authorityRoot:rdAuthorityRoot,now});
 // Source presence is not a research receipt or private Systemia admission.
 const earthPulse=inspectEarthPulseSource({root:repo});
 // Research stays on the existing company tick; an issue reference is never a
 // Passport lease, authenticated private evidence export or real GEMS result.
 const gemsResearch=reviewGemsResearchSource({root:repo,now});
 // Existing private tick: owner-confirmed registration is not a finished build or payable prize.
 const hackathons=inspectHackathonIntake({root:repo,now});
 // Metadata only; an explicit owner-private inbox binding is required. No customer data decrypted.
 const findmypart=inspectFindMyPartDemand();
 // Owner-private aggregate index metadata only. Frozen refresh route remains frozen.
 const alievSessions=inspectAliEvSessionContinuity({root:repo,now,indexFile:process.env.SYSTEMIA_ALIEV_SESSION_INDEX_FILE||''});
 const scout=eventScoutReview(out,now);
 const usScout=usSAMScoutReview(out,now);
 const regionalScout=regionalEventReview(out,now);
  const eventDiscovery={lane_key:'events',source_status:scout.status,
   candidates_for_review:scout.candidates.length+usScout.candidates.length+regionalScout.candidates.length,
   uk_source_status:scout.status,us_source_status:usScout.status,
   regional_source_status:regionalScout.status,regional_crawl_performed:false,
   external_work_performed:false,source_regions:['United Kingdom','United States'],
   any_buyer_contact:false,any_sponsor_commitment:false};
 const commercial=runRevenuePulse({enabled:revenuePulseEnabled,directory:buyerDiscoveryDirectory,root:repo,now});
 const continuity=commercialContinuityPulse({enabled:commercialContinuityEnabled,root:commercialContinuityRoot,historicalFile:commercialHistoricalFile,recentFile:commercialRecentFile,now});
 // Preserve existing revenue/research lanes; only admit private simulator memory.
 // Live model lifecycle remains held until supervisor termination and Saban arbitration are proven.
 const internalOps=runInternalOpsContinuity({enabled:internalOpsEnabled,allowAI:false,root:repo,outDir:out,now,spawn});
 const report={...planned.report,proof,commercial_continuity:continuity.summary,commercial_demand:commercial.summary,event_discovery:eventDiscovery,infrastructure_watch:aiw,
  internal_ops:internalOps,
  research_continuity:researchContinuity,gems_research:gemsResearch,
  hackathon_opportunities:{...hackathons,candidates:undefined},
  findmypart_p0:findmypart,earth_pulse:earthPulse,atmosphere_friday:atmosphereFriday,aliev_session_continuity:alievSessions,
  global_opportunities:global,network_development:network,world_radio_development:radio,
  learning_community:learningSummary,aircore_development:aircoreSummary};
 const queue={schema:'evercraft.kaidance.company-heartbeat.queue.v1',observed_at:report.observed_at,
  execution_authorized:false,
  candidates:[
   findMyPartRevenueReviewCandidate(findmypart),
   alievSessionReviewCandidate(alievSessions),
   ...hackathons.candidates,
   ...(proof.status==='failed'?[{work_key:'worlds:source-proof-failure',lane_key:'worlds',priority:1,action:'investigate_failed_source_tests',authority:'review_required'}]:[]),
   ...(proof.status==='due_not_executed'?[{work_key:'worlds:source-proof-due',lane_key:'worlds',priority:2,action:'run_bounded_source_proof',authority:'existing_allowlisted_local_only'}]:[]),
   ...scout.candidates.map((c)=>({
    work_key:c.opportunity_key,lane_key:'events',priority:3,
    action:'verify_event_tender_source_buyer_eligibility_and_delivery_capacity',
    evidence_ref:c.source_url,authority:'founder_review_required',
    outreach_authorized:false,dispatch_authorized:false,
    source_region:'United Kingdom',deadline:c.deadline
   })),
   ...usScout.candidates.map((c)=>({
    work_key:c.opportunity_key,lane_key:'events',priority:3,
    action:'verify_event_tender_source_buyer_eligibility_and_delivery_capacity',
    evidence_ref:c.source_url,authority:'founder_review_required',
    outreach_authorized:false,dispatch_authorized:false,
    source_region:'United States',deadline:c.deadline
   })),
   ...regionalScout.candidates.map((c)=>({
    work_key:c.opportunity_key,lane_key:'events',priority:3,
    action:'verify_event_tender_source_buyer_eligibility_and_delivery_capacity',
    evidence_ref:c.source_url,authority:'founder_review_required',
    outreach_authorized:false,dispatch_authorized:false,
    source_region:'Oregon, USA',deadline:c.deadline,
    service_class:c.service_class,prior_outreach_history_checked:false
   })),
   ...aiw.review_candidates.map(row=>({work_key:row.key,lane_key:'infrastructure-watch',priority:2,
    action:row.action,authority:'systemia_operator_review_required',
    execution_authorized:false,publication_authorized:false})),
   ...network.review_candidates.map(row=>({...row,
    evidence_ref:'source:github:pull:2240:'+network.head_sha,
    source_authority:'github_rest_read_only',dispatch_authorized:false})),
   ...radio.review_candidates.map(row=>({...row,
    evidence_ref:'source:github:pull:1846:'+radio.head_sha,
    source_authority:'github_rest_read_only',dispatch_authorized:false})),
   ...continuity.candidates,
   ...commercial.candidates,
   ...global.review_candidates.slice(0,8).map(row=>({
    work_key:row.work_key,lane_key:'revenue',priority:2,
    action:'verify_worldbank_notice_deadline_buyer_eligibility_and_delivery_fit',
    source_url:row.source_url,country:row.country,offer_keys:row.fit_offer_keys,
    authority:'systemia_operator_review_required',execution_authorized:false,
    outreach_authorized:false,application_authorized:false,payment_verified:false
   })),
   ...(learning?.queue?.candidates||[]).map(row=>({
    ...row,execution_authorized:false,release_authorized:false,
    authority:'systemia_goal_review_required'
   })),
   ...(aircore?.queue?.candidates||[]).map(row=>({
    ...row,execution_authorized:false,hardware_purchase_authorized:false,
    partner_contact_authorized:false,authority:'systemia_operator_review_required'
   })),
   ...gemsResearch.review_candidates,
   earthPulseReviewCandidate(earthPulse),
   ...atmosphereReviewCandidates(atmosphereFriday),
   ...report.company_portfolio.products_not_yet_named.slice(0,12).map(key=>({
    work_key:'product:'+key+':adapter-admission',lane_key:null,priority:3,
    action:'bind_existing_systemia_capability_or_admit_bounded_new_adapter',authority:'source_review_required'
   }))
  ],
  no_remote_work_dispatched:true,no_code_changes_made:true};
 const snapshot={...planned.snapshot,
  counts:{...planned.snapshot.counts,
   scanned:planned.snapshot.counts.scanned+1+aiw.sources_observed+global.sources_observed+(network.status==='verified_receipt'?1:0)+(radio.status==='verified_receipt'?1:0)+(learning?.report?.counts?.tracked||0)+(aircore?.report?1:0)+(gemsResearch.source_registry_verified?1:0)+(hackathons.source_status==='owner_welcome_emails_and_official_rules_only'?1:0),
   changed:planned.snapshot.counts.changed+(global.newly_seen||0)+(network.newly_seen||0)+(radio.newly_seen||0)+(aircore?.report?.newly_seen||0),
   held:planned.snapshot.counts.held+aiw.review_candidates.length+global.review_candidates.length+network.review_candidates.length+radio.review_candidates.length+(learning?.report?.counts?.failed||0)+
    (aircore?.held||['source_proof_failed','missing_source_hold'].includes(aircore?.report?.source_status)?1:0)},
  evidence_refs:[
    ...planned.snapshot.evidence_refs,
    ...(learning?.report_ref?['source:registry/kaidance-learning-community-workstreams.v1.json',learning.report_ref]:[]),
    ...(aircore?.receipt_ref?['source:registry/kaidance-aircore-development.v1.json',aircore.receipt_ref]:[]),
    ...(gemsResearch.source_registry_verified?[
      'source:registry/kaidance-gems-research-continuity.v1.json',gemsResearch.source_registry_fingerprint,
      gemsResearch.evidence_ref]:[]),
    ...(hackathons.source_status==='owner_welcome_emails_and_official_rules_only'?[
      'source:registry/kaidance-hackathon-intake.v1.json']:[]),
    ...(aiw.status==='verified_receipt'?[
      'source:systemia/infrastructure-watch/source-registry.v1.json',sha(JSON.stringify(aiw))]:[]),
    ...(global.status==='verified_source_receipt'?[
      'source:registry/kaidance-global-opportunity-sources.v1.json',global.receipt_hash]:[]),
    ...(network.status==='verified_receipt'?[
      'source:registry/kaidance-network-development.v1.json',network.decision_ref]:[]),
    ...(radio.status==='verified_receipt'?[
      'source:registry/kaidance-world-radio-development.v1.json',radio.decision_ref]:[])
  ].slice(0,30)};
 // Preserve raw source counts and distinguish the v1 review envelope from progress.
 const projected=projectCompanyMissionReviewCounts(snapshot.counts);
 Object.assign(snapshot,projected);
 report.mission_review_accounting={...projected.count_accounting,review_counts:projected.counts};
 snapshot.snapshot_ref=sha(JSON.stringify({prior_ref:snapshot.snapshot_ref,counts:snapshot.counts,
  count_accounting:snapshot.count_accounting,evidence_refs:snapshot.evidence_refs}));
 fs.mkdirSync(out,{recursive:true,mode:0o700});
 // Commit the cycle watermark LAST. An interrupted write must be retryable
 // without falsely reporting a completed tick with missing evidence receipts.
 atomicJson(path.join(out,'latest.json'),report);
 atomicJson(path.join(out,'queue.json'),queue);
 atomicJson(path.join(out,'mission-snapshot.json'),snapshot);
 // Read-only next-step reconciliation uses already-written prior/sibling
 // receipts. No external effects or second scheduler. State watermark stays last.
 const next=writeKaidanceNextAction({outDir:out,companyReport:report,companyQueue:queue,now});
 atomicJson(statePath,planned.state);
 return {duplicate:false,tick,executed:true,report,queue,
  next_action:next.report,mission_snapshot:snapshot,
  receipt_ref:sha(JSON.stringify(snapshot))};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const opt=name=>{const i=process.argv.indexOf(name);return i>=0?process.argv[i+1]:''};
 try{
  const outDir=opt('--out')||process.env.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR||path.join(sourceRoot,'artifacts/kaidance-company-heartbeat');
  const aiwReceipt=readAiWReceipt(opt('--aiw-receipt')||process.env.SYSTEMIA_AIW_EVIDENCE_RECEIPT_FILE||'');
  const networkDevelopmentReceipt=readAiWReceipt(opt('--network-development-receipt')||process.env.SYSTEMIA_NETWORK_DEVELOPMENT_RECEIPT_FILE||'');
  const worldRadioDevelopmentReceipt=readAiWReceipt(opt('--world-radio-development-receipt')||process.env.SYSTEMIA_WORLD_RADIO_DEVELOPMENT_RECEIPT_FILE||'');
  let globalOpportunityReceipt=null;
  try{
   const globalOut=path.join(path.dirname(path.resolve(outDir)),'kaidance-global-opportunities');
   const globalPulse=await runGlobalOpportunityScout({outDir:globalOut});
   globalOpportunityReceipt=globalPulse.report;
  }catch(e){
   // Source failure never prevents the existing company pulse. No stale
   // opportunity enters the Systemia review queue on failed validation.
   console.error(JSON.stringify({schema:'evercraft.kaidance.global-opportunity-hold.v1',
    status:'held',reason:String(e?.message||e).slice(0,120)}));
  }
  const eventSourcePulse=await runResidentEventSources({
   outDir,enabled:process.argv.includes('--events-resident'),
   githubActions:process.env.GITHUB_ACTIONS==='true',
   apiKey:process.env.SAM_GOV_PUBLIC_API_KEY||''
  });
  if(eventSourcePulse.status!=='not_admitted')
   console.log(JSON.stringify({schema:'evercraft.events.resident-source-pulse.v1',...eventSourcePulse}));
  const atmosphereNow=new Date();
  let atmosphereFriday;
  try{atmosphereFriday=await runFridayAtmosphere({enabled:process.env.SYSTEMIA_ATMOSPHERE_FRIDAY_ENABLED==='true',githubActions:process.env.GITHUB_ACTIONS==='true',companyOutDir:outDir,now:atmosphereNow});}
  catch{atmosphereFriday={status:'held_private_runtime',publication_authorized:false,editions:process.env.GITHUB_ACTIONS==='true'?[]:editionBacklog(atmosphereNow).dates.map(edition=>({edition,status:'private_receipt_hold'}))};}
  const result=runCompanyHeartbeat({outDir,atmosphereFriday,proveWorlds:process.argv.includes('--prove-worlds'),
    proveLearning:process.argv.includes('--prove-learning')||process.env.SYSTEMIA_KAIDANCE_LEARNING_SOURCE_PROOFS==='true',
    proveAirCore:process.argv.includes('--prove-aircore')||process.env.SYSTEMIA_KAIDANCE_AIRCORE_SOURCE_PROOFS==='true',
    aiwReceipt,globalOpportunityReceipt,networkDevelopmentReceipt,worldRadioDevelopmentReceipt,
    rdContinuityEnabled:process.env.SYSTEMIA_KAIDANCE_RD_CONTINUITY_ENABLED==='true'&&process.env.GITHUB_ACTIONS!=='true',
    internalOpsEnabled:process.env.SYSTEMIA_KAIDANCE_INTERNAL_OPS_ENABLED==='true'&&process.env.GITHUB_ACTIONS!=='true',
    rdAuthorityRoot:process.env.SYSTEMIA_KAIDANCE_RD_AUTHORITY_ROOT||'',
    revenuePulseEnabled:process.env.SYSTEMIA_KAIDANCE_REVENUE_PULSE_ENABLED==='true'&&process.env.GITHUB_ACTIONS!=='true',
    buyerDiscoveryDirectory:process.env.SYSTEMIA_KAIDANCE_BUYER_DISCOVERY_DIR||'',
    commercialContinuityEnabled:process.env.SYSTEMIA_KAIDANCE_COMMERCIAL_CONTINUITY_ENABLED==='true'&&process.env.GITHUB_ACTIONS!=='true',
    commercialContinuityRoot:process.env.SYSTEMIA_COMMERCIAL_CONTINUITY_ROOT||'',
    commercialHistoricalFile:process.env.SYSTEMIA_COMMERCIAL_HISTORICAL_RECEIPT||'',
    commercialRecentFile:process.env.SYSTEMIA_COMMERCIAL_RECENT_SNAPSHOT||''});
  // Existing company tick only; archive failures must never block other lanes.
  let gmailArchive={status:'held',send_authority:false};
  try{
   gmailArchive=await runGmailArchiveHeartbeat({
    enabled:process.env.SYSTEMIA_KAIDANCE_GMAIL_ARCHIVE_ENABLED==='true',
    githubActions:process.env.GITHUB_ACTIONS==='true',
    companyDuplicate:result.duplicate,tick:result.tick,now:new Date(),
    root:process.env.SYSTEMIA_GMAIL_ARCHIVE_ROOT||''
   });
  }catch{gmailArchive={status:'archive_sub_lane_hold',send_authority:false}}
  // Private estate observation on the existing committed tick, after the
  // company/revenue cycle. A separate owner binding file is mandatory.
  const companyInventory=await runPrivateCompanyInventory({
   enabled:process.env.SYSTEMIA_KAIDANCE_RD_CONTINUITY_ENABLED==='true',
   githubActions:process.env.GITHUB_ACTIONS==='true',duplicate:result.duplicate,tick:result.tick,
   root:sourceRoot,outDir,authorityRoot:process.env.SYSTEMIA_KAIDANCE_RD_AUTHORITY_ROOT||'',now:new Date(),
   requiredMissionKeys:result.report?.lanes?.flatMap(l=>l.required_mission_keys||[])||[]
  });
  const handoff=runNextgenHandoff({
   githubActions:process.env.GITHUB_ACTIONS==='true',
   companyDuplicate:result.duplicate,tick:result.tick,
   companyOutDir:path.resolve(outDir)
  });
  const researchCourier=await runResearchCourierTick({
   githubActions:process.env.GITHUB_ACTIONS==='true',companyDuplicate:result.duplicate,
   tick:result.tick,companyOutDir:path.resolve(outDir)
  });
  const promptForge=await runPromptForgeTick({
   githubActions:process.env.GITHUB_ACTIONS==='true',companyDuplicate:result.duplicate,
   tick:result.tick,companyOutDir:path.resolve(outDir),report:result.next_action
  });
  const phoneBridge=await runResidentPhoneCanary({
   githubActions:process.env.GITHUB_ACTIONS==='true',companyDuplicate:result.duplicate,
   tick:result.tick,companyOutDir:path.resolve(outDir)
  });
  // The medical desk is a private SUB-LANE of the existing 300-second company
  // cycle, not a second resident service or another scheduler. CI stays inert.
  let medical={status:'not_admitted',source_queries:0};
  if(process.env.SYSTEMIA_MEDICAL_DISCOVERY_ENABLED==='true'){
   try{
    medical=await runMedicalNextgenPulse({
     enabled:true,githubActions:process.env.GITHUB_ACTIONS==='true',
     companyOutDir:outDir,
     medicalOutDir:process.env.SYSTEMIA_MEDICAL_DISCOVERY_OUT_DIR||'',
     companyTick:result.report?.tick,companyDuplicate:result.duplicate,
     now:new Date()
    });
   }catch{
    medical={status:'research_sub_lane_hold',source_queries:0};
   }
  }
  // FOREST-005 uses the same committed company tick, after revenue work.
  let forestGrowth={status:'not_admitted',new_counties:0,publication_authorized:false};
  if(process.env.SYSTEMIA_FOREST_GROWTH_ENABLED==='true'){
   try{
    forestGrowth=await runForestCompanyPulse({
     enabled:true,githubActions:process.env.GITHUB_ACTIONS==='true',
     companyOutDir:outDir,forestOutDir:process.env.SYSTEMIA_FOREST_GROWTH_OUT_DIR||'',
     companyTick:result.tick,companyDuplicate:result.duplicate,now:new Date()
    });
   }catch{forestGrowth={status:'forest_sub_lane_hold',new_counties:0,publication_authorized:false}}
  }
  // The same company heartbeat owns Leiland + visual art-direction review.
  // This is not another scheduler or a remote code-generation worker.
  let creative={status:'held',reviewed_this_tick:0};
  try{
   const creativeOut=path.join(path.dirname(path.resolve(outDir)),'kaidance-creative-development');
   const cycle=await runKaidanceCreativeDevelopment({root:sourceRoot,outDir:creativeOut});
   creative={status:cycle.duplicate?'duplicate':'reconciled',
    reviewed_this_tick:cycle.report?.source_review_completed_this_tick||0,
    held_projects:cycle.report?.held_projects||0,
    snapshot_written:!cycle.duplicate};
  }catch(error){
   console.error(JSON.stringify({schema:'evercraft.kaidance.creative-hold.v1',
    status:'held',reason:String(error?.message||error).slice(0,120),
    new_code_changes:0,publication_authorized:false}));
  }
  // Explicit owner opt-in only; CI and existing installations default off.
  let cemetery=null, cemeteryClassification=null;
  if(process.env.SYSTEMIA_CEMETERY_RESEARCH_OUT_DIR){
   const target=path.resolve(process.env.SYSTEMIA_CEMETERY_RESEARCH_OUT_DIR);
   if(target===sourceRoot||target.startsWith(sourceRoot+path.sep)||target===path.resolve(outDir)||path.dirname(target)!==path.dirname(path.resolve(outDir))||path.basename(target)!=='kaidance-cemetery-research')throw Error('cemetery_private_sibling_required');
   cemetery=await researchCycle({outDir:target});
   // Classification advances only on a newly committed company tick.
   if(!result.duplicate) cemeteryClassification=await classifyNext({outDir:target});
  }
  console.log(JSON.stringify({schema:'evercraft.kaidance.company-heartbeat-cli.v1',ok:true,
   cemetery_research:cemetery,cemetery_classification:cemeteryClassification,duplicate:result.duplicate,source_proof:result.report?.proof?.status||null,
   public_products_observed:result.report?.company_portfolio?.public_products||null,
   infrastructure_watch_receipt:result.report?.infrastructure_watch?.status||null,
   infrastructure_watch_publication_authorized:false,
   global_opportunity_receipt:result.report?.global_opportunities?.status||null,
   network_development_receipt:result.report?.network_development?.status||null,
   world_radio_development_receipt:result.report?.world_radio_development?.status||null,
   global_opportunity_outreach_authorized:false,
   next_action_key:result.next_action?.current_next_action?.work_key||null,
   learning_community_state:result.report?.learning_community?.state||null,
   learning_source_proofs_run:result.report?.learning_community?.source_proofs_run||0,
   aircore_source_status:result.report?.aircore_development?.source_status||null,
   gems_research_source_status:result.report?.gems_research?.status||null,
   atmosphere_friday_status:atmosphereFriday.status,atmosphere_friday_pending_editions:atmosphereFriday.editions?.length||0,atmosphere_friday_journal_delivery_verified:false,
   gems_scientific_validation_verified:false,gems_capture_retried:false,
   aircore_verified_cadr_cfm:null,aircore_prototype_built:false,
   next_action_execution_authorized:false,
   company_inventory_observation:companyInventory.status,
   gmail_archive:gmailArchive,
   creative_development:creative,
   nextgen_handoff:handoff,
   research_courier:researchCourier,
   forest_growth:forestGrowth,
   prompt_forge:{status:promptForge.status,execution_authorized:false,hosted_inference_allowed:false},
   phone_bridge_canary:phoneBridge,
   medical_discovery:{status:medical.status,source_queries:medical.source_queries,
    publication_authorized:false,verified_clinical_outcomes:0,
    evidence_receipt:medical.receipt_hash||null},
   creative_code_changes:0,creative_auto_publication:false,
   worker_launches:0,production_mutations:0,
   output_directory:'configured_private_runtime_or_ci_artifacts'}));
  if(result.report?.proof?.status==='failed')process.exitCode=1;
 }catch(e){console.error(JSON.stringify({schema:'evercraft.kaidance.company-heartbeat-cli.v1',ok:false,
  reason:String(e?.message||e).slice(0,120)}));process.exitCode=1}
}
