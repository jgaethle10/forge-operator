#!/usr/bin/env node
// Systemia/Kaidance five-minute World Radio development continuity.
// Read-only GitHub metadata -> held engineering work proposal, never a new clock,
// code generator, public release, or operator approval.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {inspectPinnedRadioHead,validateCachedRadioReview}
 from './kaidance-world-radio-source-review.mjs';

const ROOT=fileURLToPath(new URL('../../',import.meta.url));
const REPO='jgaethle10/forge-operator',PR=1846,BRANCH='feat/worlds-live-radio-20261103';
const SHA=/^[a-f0-9]{40}$/;
const hash=v=>'sha256:'+createHash('sha256').update(JSON.stringify(v)).digest('hex');
const PHASE_ACTION=Object.freeze({
 held_source:'reconcile_world_radio_source_and_operator_authority',
 ci_pending:'reconcile_current_world_radio_checks',
 ci_failed:'investigate_current_world_radio_ci_failure',
 ci_green_development_queued:'review_next_bounded_world_radio_engineering_increment',
 merged_release_held:'verify_world_radio_owned_route_rights_and_physical_device'
});
function trustedConfig(c){
 if(c?.schema!=='evercraft.kaidance.world-radio-development-source.v1'||
 c.github_repository!==REPO||c.pull_request!==PR||c.expected_head_branch!==BRANCH||
 c.expected_base_branch!=='main'||c.mission_key!=='evercraft-worlds-live-radio-development'||
 c.goal_key!=='world-radio-continuous-improvement'||c.heartbeat_seconds!==300||
 c.lane_key!=='worlds'||c.max_active_engineering_leases!==1||
 JSON.stringify(c.required_workflows)!==JSON.stringify([
  'Evercraft Worlds browser projection','Systemia Chat Mission Bridge',
  'Evercraft Worlds owned public readiness (read-only)'])||
 c.next_engineering_increment?.work_key!=='world-radio:stream-redirect-dns-security-review'||
 c.next_engineering_increment?.work_type!=='bounded_radio_source_review'||
 typeof c.next_engineering_increment.acceptance!=='string'||
 c.next_engineering_increment.acceptance.length>240||
 [c.code_write_authorized,c.automatic_pr_writes,c.auto_merge,c.auto_deploy,
  c.station_rights_approved,c.physical_iphone_verified,
  c.owned_https_deployment_verified,c.live_systemia_runtime_admitted].some(v=>v!==false))
 throw Error('untrusted_world_radio_development_registry');
 return c;
}
export function planWorldRadioDevelopment({config,pr=null,workflows=null,previous=null,now=new Date()}={}){
 trustedConfig(config);
 const at=new Date(now);
 if(!Number.isFinite(at.getTime()))throw Error('world_radio_development_clock_invalid');
 let phase='held_source',head_sha=null,draft=null,reason='pr_read_unavailable',checks=[];
 const matches=pr?.number===PR&&pr?.base?.ref==='main'&&
  pr?.head?.ref===BRANCH&&pr?.head?.repo?.full_name===REPO&&
  pr?.base?.repo?.full_name===REPO&&SHA.test(pr?.head?.sha||'')&&
  ['open','closed'].includes(pr?.state);
 if(matches){
  head_sha=pr.head.sha;draft=pr.draft===true;
  const rows=Array.isArray(workflows?.workflow_runs)?workflows.workflow_runs:[];
  if(rows.length>100)throw Error('world_radio_ci_history_budget_exceeded');
  checks=config.required_workflows.map(name=>{
   const row=rows.filter(x=>x?.name===name&&x?.head_sha===head_sha&&x?.event==='pull_request')
     .sort((a,b)=>Date.parse(b.created_at||0)-Date.parse(a.created_at||0))[0];
   const status=row?.status!=='completed'?'pending':
    row.conclusion==='success'?'success':
    ['failure','timed_out','cancelled'].includes(row.conclusion)?'failed':'held';
   return {name,status};
  });
  if(pr.merged===true&&pr.state==='closed')phase='merged_release_held';
  else if(pr.state!=='open')reason='pr_closed_without_merge';
  else if(!draft)reason='unexpected_non_draft_radio_release';
  else if(checks.some(x=>x.status==='failed'))phase='ci_failed';
  else if(checks.some(x=>x.status!=='success'))phase='ci_pending';
  else phase='ci_green_development_queued';
  if(phase!=='held_source')reason=null;
 }else if(pr)reason='pr_identity_mismatch';
 const decision_ref=hash({repo:REPO,pr:PR,head_sha,phase,checks,reason,
  next:config.next_engineering_increment.work_key});
 const newly_seen=previous?.schema==='evercraft.kaidance.world-radio-development-state.v1'&&
  previous.decision_ref===decision_ref?0:1;
 const work_key='world-radio:'+phase+':'+(head_sha?head_sha.slice(0,12):'unverified');
 const candidate={work_key,mission_key:config.mission_key,goal_key:config.goal_key,
  dedupe_key:config.mission_key+'|'+(head_sha||'unverified')+'|'+phase,
  lane_key:'worlds',priority:phase==='ci_failed'?1:phase==='ci_green_development_queued'?2:3,
  action:PHASE_ACTION[phase],next_increment:phase==='ci_green_development_queued'
    ?config.next_engineering_increment.work_key:null,
  authority:'existing_systemia_saban_review_required',
  source_authority:head_sha?'github_rest_read_only':'not_connected',
  dispatch_authorized:false,execution_authorized:false,code_write_authorized:false,
  production_mutation_authorized:false,release_authorized:false};
 const report={schema:'evercraft.kaidance.world-radio-development.v1',
  observed_at:at.toISOString(),heartbeat_seconds:300,mission_key:config.mission_key,
  goal_key:config.goal_key,repo:REPO,pr_number:PR,head_sha,draft,
  pr_state:matches?pr.state:null,source_reference:'github:'+REPO+':pull:'+PR,
  source_authority:matches?'github_rest_read_only':'not_connected',
  phase,reason,checks,decision_ref,newly_seen,candidate,
  engineering_increment:config.next_engineering_increment,
  development_state:phase==='ci_green_development_queued'
   ?'candidate_ready_for_bounded_systemia_review':'awaiting_evidence_or_gate',
  reviewed_source_head_only:true,code_changes:0,worker_dispatched:false,
  production_deployments:0,automatic_pr_writes:0,
  station_rights_verified:false,physical_iphone_audio_verified:false,
  owned_https_deployment_verified:false,live_systemia_runtime_admitted:false};
 report.receipt_hash=hash({...report,receipt_hash:null});
 return {report,state:{schema:'evercraft.kaidance.world-radio-development-state.v1',
  decision_ref,head_sha,phase}};
}
async function githubRead(url,token,fetcher){
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),9000);
 try{
  const response=await fetcher(url,{method:'GET',redirect:'error',cache:'no-store',
   signal:ctl.signal,headers:{Accept:'application/vnd.github+json',
    Authorization:'Bearer '+token,'X-GitHub-Api-Version':'2022-11-28',
    'User-Agent':'evercraft-kaidance-radio-development'}});
  if(!response.ok)throw Error('world_radio_github_read_unavailable');
  const body=await response.text();
  if(body.length>400000)throw Error('world_radio_github_read_exceeds_budget');
  return JSON.parse(body);
 }finally{clearTimeout(timer);}
}
function privateJson(file,datum){
 const dir=path.dirname(file);fs.mkdirSync(dir,{recursive:true,mode:0o700});
 if(fs.lstatSync(dir).isSymbolicLink()||
    fs.existsSync(file)&&fs.lstatSync(file).isSymbolicLink())
  throw Error('world_radio_private_output_symlink_refused');
 const tmp=file+'.'+process.pid+'.'+randomBytes(5).toString('hex')+'.tmp';
 try{fs.writeFileSync(tmp,JSON.stringify(datum,null,2)+'\n',{mode:0o600,flag:'wx'});
  fs.renameSync(tmp,file);
 }finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
}
export async function runWorldRadioDevelopment({
 root=ROOT,outDir,now=new Date(),token=process.env.GITHUB_TOKEN||'',fetcher=fetch,
 reviewSource=false,sourceReviewer=inspectPinnedRadioHead
}={}){
 if(typeof outDir!=='string'||!outDir.trim())throw Error('world_radio_output_required');
 const out=path.resolve(outDir),source=path.resolve(root);
 const artifacts=path.join(source,'artifacts')+path.sep;
 if((out===source||out.startsWith(source+path.sep))&&!out.startsWith(artifacts))
  throw Error('world_radio_output_must_not_mutate_source_tree');
 const config=trustedConfig(JSON.parse(fs.readFileSync(path.join(root,
  'registry/kaidance-world-radio-development.v1.json'),'utf8')));
 const file=path.join(out,'state.json');
 let previous=null;
 if(fs.existsSync(file)){
  const st=fs.lstatSync(file);
  if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0||st.size>10000)
   throw Error('world_radio_untrusted_previous_state');
  previous=JSON.parse(fs.readFileSync(file,'utf8'));
  if(previous.schema!=='evercraft.kaidance.world-radio-development-state.v1')
   throw Error('world_radio_state_schema_mismatch');
 }
 let pr=null,workflows=null;
 if(token){
  try{
   const prefix='https://api.github.com/repos/'+REPO;
   pr=await githubRead(prefix+'/pulls/'+PR,token,fetcher);
   if(SHA.test(pr?.head?.sha||'') && pr?.head?.ref===BRANCH)
    workflows=await githubRead(prefix+'/actions/runs?event=pull_request&head_sha='+
     pr.head.sha+'&per_page=100',token,fetcher);
  }catch{pr=null;workflows=null;}
 }
 const {report,state}=planWorldRadioDevelopment({config,pr,workflows,previous,now});
 // This runs ONLY on the same established company clock. No arbitrary source
 // or URL, branch writes or Saban capacity grants. Review exact head once,
 // then reuse its hash-checked private receipt until the PR head changes.
 let review=null,reusedReview=false;
 if(reviewSource&&report.phase==='ci_green_development_queued'){
  const receiptFile=path.join(out,'source-review.json');
  try{
   if(fs.existsSync(receiptFile)){
    const st=fs.lstatSync(receiptFile);
    if(!st.isFile()||st.isSymbolicLink()||(st.mode&0o077)!==0||st.size>32768)
     throw Error('radio_source_review_previous_receipt_untrusted');
    const prior=JSON.parse(fs.readFileSync(receiptFile,'utf8'));
    if(validateCachedRadioReview(prior,report.head_sha)){
     review=prior;reusedReview=true;
    }
   }
   if(!review){
    review=await sourceReviewer({head_sha:report.head_sha,token,fetcher,now});
    if(!validateCachedRadioReview(review,report.head_sha))
     throw Error('radio_source_review_receipt_unverified');
    privateJson(receiptFile,review);
   }
  }catch(error){
   review={schema:'evercraft.kaidance.world-radio.source-review.v1',
    head_sha:report.head_sha,status:'source_read_or_integrity_hold',
    reason:'fixed_head_source_read_or_cache_failed',
    worker_dispatched:false,automated_code_changes:0,
    provider_mutations:0,independent_production_release_verified:false};
  }
 }
 report.source_review_status=review?.status||'not_requested';
 report.source_review_head_sha=review?.head_sha||null;
 report.source_review_receipt_ref=review?.receipt_hash||null;
 report.source_patch_candidate_status=review?.source_patch_candidate?.status||'not_requested';
 report.source_patch_candidate_digest=review?.source_patch_candidate?.candidate_digest||null;
 report.source_review_reused_from_private_cache=reusedReview;
 report.source_review_runtime_dns_verified=false;
 report.source_review_browser_redirect_verified=false;
 report.code_changes=0;report.worker_dispatched=false;
 if(reviewSource&&report.phase==='ci_green_development_queued'&&
    report.source_review_status!=='review_complete_release_held'){
  // An incomplete source inspection must not nominate a development-ready
  // increment as though guardrail evidence existed.
  report.candidate.action='reconcile_current_world_radio_source_review';
  report.candidate.next_increment=null;
 }
 if(reviewSource&&report.phase==='ci_green_development_queued'&&
    report.source_review_status==='review_complete_release_held'&&
    report.source_patch_candidate_status==='candidate_proposed'){
  report.candidate.action='review_radio_vote_patch_candidate_for_sandbox_proof';
  report.candidate.next_increment='world-radio:untrusted-vote-metadata-red-green';
 }
 if(reviewSource){
  const decision_ref=hash({ci_decision:report.decision_ref,
   source_review_status:report.source_review_status,
   source_review_receipt_ref:report.source_review_receipt_ref,
   source_patch_candidate_digest:report.source_patch_candidate_digest,
   source_patch_candidate_status:report.source_patch_candidate_status});
  report.decision_ref=decision_ref;
  report.newly_seen=previous?.decision_ref===decision_ref?0:1;
  state.decision_ref=decision_ref;
 }
 // The source-review packet does NOT promote the existing green-CI state
 // to launch-ready, and cannot supply missing station rights/device proof.
 report.receipt_hash=hash({...report,receipt_hash:null});
 privateJson(path.join(out,'latest.json'),report);
 privateJson(path.join(out,'mission-snapshot.json'),{
  schema:'evercraft.kaidance.mission-snapshot.v1',
  observed_at:report.observed_at,snapshot_ref:report.decision_ref,
  counts:{scanned:report.head_sha?1:0,changed:report.newly_seen,admitted:0,
   held:report.phase==='ci_green_development_queued'?1:1},
  evidence_refs:[report.source_reference,report.head_sha,
   report.source_review_receipt_ref,report.source_patch_candidate_digest].filter(Boolean)
 });
 privateJson(file,state);
 return report;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const i=process.argv.indexOf('--out');
 const out=i>=0?process.argv[i+1]:path.join(ROOT,'artifacts/kaidance-world-radio-development');
 try{
  const r=await runWorldRadioDevelopment({outDir:out,
   reviewSource:process.argv.includes('--review-source')});
  console.log(JSON.stringify({schema:r.schema,phase:r.phase,head_sha:r.head_sha,
   decision_ref:r.decision_ref,newly_seen:r.newly_seen,
   review_queued:true,source_review_status:r.source_review_status,
   source_review_reused:r.source_review_reused_from_private_cache,
   source_patch_candidate_status:r.source_patch_candidate_status,
   source_patch_candidate_digest:r.source_patch_candidate_digest,
   worker_dispatched:false,code_changes:0}));
 }catch(e){console.error(JSON.stringify({status:'HELD',
  reason:String(e?.message||e).slice(0,100)}));process.exitCode=1;}
}
