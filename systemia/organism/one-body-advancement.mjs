// One Body advancement feedback: compare immutable Git trees, not release claims.
// No fetch, merge, checkout, process restart, grant, or dispatch.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {makeFinding} from './portfolio-sentinel.mjs';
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
 if(review.status==='exact_delta_present')return [];
 return [makeFinding({code:'one_body_advancement_unreconciled',severity:'high',subject:review.contribution_key,
  detail:review.unresolved_files+' changed paths require review; '+review.overlap_files+' overlap or deletion holds.',
  evidence_refs:['git:'+review.base,'git:'+review.head,'git:'+review.installed_revision],
  repair_mode:'human_review',human_gate_required:true,
  metadata:{event_key:review.event_key,consumers:review.consumers.map(x=>x.lane),source_status:review.status}})];
}
