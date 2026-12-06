// One Body advancement feedback: compare immutable Git trees, not release claims.
// No fetch, merge, checkout, process restart, grant, or dispatch.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {makeFinding} from './portfolio-sentinel.mjs';
import {compareCapabilityAdoption, snapshotCapabilityAdoption} from '../capability-mesh/mesh.mjs';
const SHA=/^[a-f0-9]{40}$/;
const KEY=/^[a-z0-9][a-z0-9-]{0,79}$/;
const FILE=/^[A-Za-z0-9_.@/-]{1,300}$/;
const safeFile=p=>FILE.test(p)&&!p.startsWith('/')&&!p.split('/').some(s=>!s||s==='.'||s==='..');
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function git(root,args){
 return execFileSync('git',['--no-optional-locks','-C',root,...args],{encoding:'utf8',timeout:20000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']});
}
function commit(root,ref){
 if(!SHA.test(ref||'')||git(root,['rev-parse','--verify',ref+'^{commit}']).trim()!==ref)throw Error('advancement_commit_unavailable');
 return ref;
}
function tree(root,ref){
 const entries=new Map();
 for(const row of git(root,['ls-tree','-r','-z',ref]).split('\0').filter(Boolean)){
  const tab=row.indexOf('\t');
  if(tab<0)throw Error('advancement_tree_invalid');
  entries.set(row.slice(tab+1),row.slice(0,tab)); // mode, object type, object id
 }
 return entries;
}
export function reviewAdvancement({root,installedRevision,contribution}={}){
 if(!KEY.test(contribution?.key||'')||!Array.isArray(contribution.consumers)||!contribution.consumers.length||
    contribution.consumers.length>40||!contribution.consumers.every(x=>KEY.test(x))||
    new Set(contribution.consumers).size!==contribution.consumers.length)throw Error('advancement_contract_invalid');
 const installed=commit(root,installedRevision),base=commit(root,contribution.base),head=commit(root,contribution.head);
 // A shallow/incomplete checkout cannot falsely establish ancestry.
 git(root,['merge-base','--is-ancestor',base,head]);
 const paths=git(root,['diff','--no-ext-diff','--no-renames','--name-only','-z',base,head,'--']).split('\0').filter(Boolean).sort();
 if(!paths.length||paths.length>500||!paths.every(safeFile))throw Error('advancement_delta_outside_bounds');
 const b=tree(root,base),h=tree(root,head),i=tree(root,installed);
 const files=paths.map(path=>{
  const before=b.get(path)||null,after=h.get(path)||null,current=i.get(path)||null;
  let state;
  if(current===after)state='exact_target_content';
  else if(current===before)state=after===null?'deletion_review_required':'advancement_not_applied';
  else state='overlap_or_later_revision_review';
  return {path,state};
 });
 const exact=files.filter(f=>f.state==='exact_target_content').length;
 const unresolved=files.filter(f=>f.state!=='exact_target_content');
 const overlap=unresolved.filter(f=>f.state!=='advancement_not_applied').length;
 const status=exact===files.length?'exact_delta_present':overlap?'reconciliation_required':'source_update_needed';
 const eventKey='advancement-'+digest([contribution.key,base,head,installed]).slice(0,32);
 const consumers=[...contribution.consumers].sort().map(lane=>({lane,
   next_action:status==='exact_delta_present'?'verify_live_deployment_and_reuse':'review_affected_contracts_and_stage_exact_delta',
   acknowledged:false,dispatch_authorized:false}));
 return {schema:'evercraft.one-body.advancement-review.v1',event_key:eventKey,contribution_key:contribution.key,
  base,head,installed_revision:installed,status,files,consumers,
  exact_files:exact,unresolved_files:unresolved.length,overlap_files:overlap,
  source_content_checked:true,live_deployment_verified:false,consumer_coverage_complete:false,
  tests_verified_by_this_tool:false,production_mutation:false,execution_authority:false};
}
export function advancementFindings(review){
 const exact=review.status==='exact_delta_present';
 return [makeFinding({code:'one_body_advancement_unreconciled',severity:exact?'medium':'high',subject:review.contribution_key,
  detail:exact?'Exact source delta is present; live release binding and consumer work receipts are still required.':review.unresolved_files+' changed paths require review; '+review.overlap_files+' overlap or deletion holds.',
  evidence_refs:['git:'+review.base,'git:'+review.head,'git:'+review.installed_revision],
  repair_mode:'human_review',human_gate_required:true,
  metadata:{event_key:review.event_key,consumers:review.consumers.map(x=>x.lane),source_status:review.status}})];
}

const hold=(subject,reason)=>makeFinding({code:'one_body_advancement_review_held',severity:'high',subject,
 detail:reason,repair_mode:'human_review',human_gate_required:true});
// The manifest is an owner export of reviewed contribution identities, not a new
// ledger or authorization. The existing Sentinel owns persistence/deduplication.
export function inspectAdvancementInput({root,outDir}={}){
 const file=path.join(outDir,'advancement-review-input.json');
 let fd;
 try{fd=fs.openSync(file,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK)}
 catch(e){return e.code==='ENOENT'?{status:'not_configured',reviews:[],findings:[],coverage_complete:false}:
  {status:'held',reviews:[],findings:[hold('advancement-input','Owner review input unavailable or unsafe.')],coverage_complete:false}}
 try{
  const s=fs.fstatSync(fd);
  if(!s.isFile()||s.size>65536||(s.mode&0o077)||
     (typeof process.getuid==='function'&&s.uid!==process.getuid()))throw Error('input_invalid');
  const raw=fs.readFileSync(fd);
  if(raw.length!==s.size)throw Error('input_changed');
  const input=JSON.parse(raw);
  if(input.schema!=='evercraft.one-body.advancement-review-input.v1'||
     !Array.isArray(input.contributions)||!input.contributions.length||input.contributions.length>12||
     new Set(input.contributions.map(x=>x.key)).size!==input.contributions.length||
     !input.contributions.every(x=>KEY.test(x?.key||'')))throw Error('input_invalid');
  const installedRevision=git(root,['rev-parse','HEAD']).trim();
  if(git(root,['status','--porcelain','--untracked-files=no']).trim())
   return {status:'held',reviews:[],findings:[hold('advancement-input','Checkout has tracked modifications; exact source review held.')],coverage_complete:false};
  const reviews=[],findings=[];
  for(const contribution of input.contributions){
   try{const review=reviewAdvancement({root,installedRevision,contribution});
       reviews.push(review);findings.push(...advancementFindings(review))}
   catch{findings.push(hold(contribution.key,'Exact reviewed refs or bounded Git ancestry unavailable; preserve contribution and fetch on an isolated review checkout.'))}
  }
  return {status:findings.length?'attention_required':'no_reviewed_contributions',reviews,findings,coverage_complete:false};
 }catch{return {status:'held',reviews:[],findings:[hold('advancement-input','Owner review input or checkout could not be validated.')],coverage_complete:false}}
 finally{fs.closeSync(fd)}
}

// Discover repository freshness using the existing Sentinel GitHub scan. Main is
// an upstream observation, not the approved deployment target. Never send local refs
// to GitHub, fetch, choose a release, or claim running-process identity from HEAD.
export function inspectOwnedSourceDrift({root,upstreamRevision}={}){
 const subject='one-body-owned-source';
 const report={schema:'evercraft.one-body.source-drift.v1',status:'held',
   installed_revision:null,upstream_revision:SHA.test(upstreamRevision||'')?upstreamRevision:null,
   local_ahead:null,upstream_ahead:null,live_deployment_verified:false,
   release_authority:false,production_mutation:false,findings:[]};
 const finding=(code,detail,severity='high')=>makeFinding({code,severity,subject,detail,
   evidence_refs:[report.installed_revision,report.upstream_revision].filter(Boolean).map(x=>'git:'+x),
   repair_mode:'human_review',human_gate_required:true});
 try{
   report.installed_revision=commit(root,git(root,['rev-parse','HEAD']).trim());
   if(git(root,['status','--porcelain','--untracked-files=no']).trim()){
     report.status='dirty_checkout_hold';
   }else if(!report.upstream_revision){
     report.status='upstream_observation_missing';
   }else if(report.installed_revision===report.upstream_revision){
     report.status='upstream_source_matches';
     return report;
   }else if(git(root,['rev-parse','--is-shallow-repository']).trim()!=='false'){
     report.status='ancestry_unverified';
   }else{
     try{
       commit(root,report.upstream_revision);
       const counts=git(root,['rev-list','--left-right','--count',report.installed_revision+'...'+report.upstream_revision]).trim().split(/\s+/).map(Number);
       if(counts.length!==2||!counts.every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('invalid_counts');
       [report.local_ahead,report.upstream_ahead]=counts;
       report.status=counts[0]&&counts[1]?'diverged':counts[0]?'local_ahead_review':'upstream_ahead';
     }catch{report.status='ancestry_unverified'}
   }
 }catch{report.status='checkout_unverified'}
 report.findings.push(finding('one_body_owned_source_drift',
   'Owned source review: '+report.status+'. Preserve local work, reconcile on an isolated checkout and verify approved release; do not pull or reset live source.',
   report.status==='local_ahead_review'?'medium':'high'));
 return report;
}


// Diagnostic only. Persist in existing Sentinel state, not a second ledger.
// A failed scan preserves the last usable baseline and reports no movement.
export function reconcileAdoptionObservation({mesh=null,previous=null,observedAt=new Date()}={}){
 const at=new Date(observedAt).toISOString();
 const report={schema:'evercraft.one-body.adoption-feedback.v1',status:'held',
  observed_at:at,baseline_at:null,current_counts:null,delta:null,
  runtime_verified:false,execution_authorized:false,throughput_verified:false};
 let prior=null,priorInvalid=false;
 if(previous!=null){
  try{
   if(!Number.isFinite(Date.parse(previous.observed_at))||Date.parse(previous.observed_at)>Date.parse(at))
    throw Error('adoption_baseline_time_invalid');
   compareCapabilityAdoption(null,previous.observation);
   prior={observed_at:previous.observed_at,observation:{
    schema:previous.observation.schema,
    products:previous.observation.products.map(({product_key,state})=>({product_key,state}))
   }};
  }catch{priorInvalid=true}
 }
 report.baseline_at=prior?.observed_at??null;
 let current;
 try{
  if(mesh?.schema!=='evercraft.capability-mesh.coverage.v1'||!Array.isArray(mesh.products))
   throw Error('adoption_mesh_unavailable');
  current=snapshotCapabilityAdoption(mesh.products);
  if(mesh.summary?.public_product_count!==current.counts.catalog_products)
   throw Error('adoption_catalog_count_mismatch');
 }catch{
  report.status='current_observation_unavailable';
  report.prior_baseline_invalid=priorInvalid;
  return {report,next_baseline:prior};
 }
 const next={observed_at:at,observation:{schema:current.schema,products:current.products}};
 report.current_counts=current.counts;
 if(priorInvalid)report.status='invalid_baseline_replaced';
 else if(!prior)report.status='baseline_established';
 else{
  report.delta=compareCapabilityAdoption(prior.observation,current);
  report.status='source_observations_compared';
 }
 return {report,next_baseline:next};
}
