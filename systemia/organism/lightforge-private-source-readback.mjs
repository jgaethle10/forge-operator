// Owner-private, explicitly opt-in GitHub readback on the existing Kaidance
// company heartbeat. Read-only API GETs; never downloads private source,
// dispatches code edits, touches WLED devices, or publishes an installer.
import {spawnSync} from 'node:child_process';

export const LIGHTFORGE_SOURCE_REPO='jgaethle10/lightforge-studio';
export const LIGHTFORGE_BASELINE='9f16d420faa0a3ad183d0bbd31c2fc46249beb36';
const SHA=/^[0-9a-f]{40}$/;
const WORKFLOW='.github/workflows/source-proof.yml';

export function observeLightForgePrivateSource({
 enabled=false,githubActions=false,spawn=spawnSync
}={}){
 const report={
  schema:'evercraft.kaidance.lightforge-private-source-readback.v1',
  status:'not_configured',repository:LIGHTFORGE_SOURCE_REPO,
  baseline_commit:LIGHTFORGE_BASELINE,remote_head:null,
  visibility_verified:false,baseline_ancestry_verified:false,
  source_proof_status:'unverified',proof_run_id:null,
  app_source_downloaded:false,code_write_authorized:false,
  development_worker_dispatched:false,physical_wled_access:false,
  customer_release_authorized:false,public_source_exposed:false
 };
 if(enabled!==true)return report;
 if(githubActions===true||process.env.GITHUB_ACTIONS==='true')
  return {...report,status:'ci_private_readback_disabled'};
 const fetchJson=(endpoint)=>{
  const result=spawn('gh',['api','--method','GET',endpoint],{
   encoding:'utf8',timeout:7000,maxBuffer:262144,
   env:{PATH:process.env.PATH||'/usr/bin:/bin',
    HOME:process.env.HOME||'',GH_HOST:'github.com',
    ...(process.env.GH_TOKEN?{GH_TOKEN:process.env.GH_TOKEN}:{})}
  });
  if(result?.status!==0||result?.error||typeof result?.stdout!=='string'||
     result.stdout.length<2||result.stdout.length>262144)
   throw Error('lightforge_private_source_unavailable');
  return JSON.parse(result.stdout);
 };
 try{
  const repo=fetchJson('repos/'+LIGHTFORGE_SOURCE_REPO);
  if(repo?.full_name!==LIGHTFORGE_SOURCE_REPO||repo?.private!==true||
    repo?.visibility!=='private'||repo?.default_branch!=='main')
   return {...report,status:'private_visibility_or_owner_not_verified'};
  const ref=fetchJson('repos/'+LIGHTFORGE_SOURCE_REPO+'/git/ref/heads/main');
  const head=ref?.object?.sha;
  if(typeof head!=='string'||!SHA.test(head))
   return {...report,status:'private_source_ref_invalid'};
  const ancestry=fetchJson('repos/'+LIGHTFORGE_SOURCE_REPO+'/compare/'+
   LIGHTFORGE_BASELINE+'...'+head);
  if(!['ahead','identical'].includes(ancestry?.status)||ancestry?.behind_by!==0)
   return {...report,status:'private_baseline_ancestry_unverified'};
  // Exact-head CI is advisory. A green workflow cannot authorize code writes,
  // consumer shipping or physical hardware operations.
  let proofStatus='not_observed',proofRunId=null;
  try{
   const runs=fetchJson('repos/'+LIGHTFORGE_SOURCE_REPO+
    '/actions/runs?head_sha='+head+'&per_page=20');
   const row=Array.isArray(runs?.workflow_runs)?
    runs.workflow_runs.find(x=>x?.head_sha===head&&x?.path===WORKFLOW&&x?.event==='push'):null;
   if(row){
    proofStatus=row.status==='completed'&&row.conclusion==='success'?'passed':
     row.status==='completed'?'failed_or_cancelled':'pending';
    proofRunId=Number.isSafeInteger(row.id)&&row.id>0?row.id:null;
   }
  }catch{proofStatus='unverified'}
  return {...report,status:'verified_private_source_readback',
   remote_head:head,visibility_verified:true,baseline_ancestry_verified:true,
   source_proof_status:proofStatus,proof_run_id:proofRunId};
 }catch{
  return {...report,status:'private_readback_held'};
 }
}
