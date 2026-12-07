import test from 'node:test';
import assert from 'node:assert/strict';
import {
 observeLightForgePrivateSource,LIGHTFORGE_SOURCE_REPO,LIGHTFORGE_BASELINE
} from '../systemia/organism/lightforge-private-source-readback.mjs';

const HEAD='4265a02bece5830d2c79b93ab8d5617bd7ce3bed';
const WORKFLOW='.github/workflows/source-proof.yml';

function fakeGh({visibility='private',ancestry='ahead',head=HEAD,conclusion='success'}={}){
 const calls=[];
 const spawn=(program,args,opts)=>{
  assert.equal(program,'gh');
  assert.deepEqual(args.slice(0,3),['api','--method','GET']);
  assert.equal(opts.env.GH_HOST,'github.com');
  assert.equal(opts.timeout,7000);
  const endpoint=args[3];calls.push(endpoint);
  let response;
  if(endpoint==='repos/'+LIGHTFORGE_SOURCE_REPO)
   response={full_name:LIGHTFORGE_SOURCE_REPO,private:visibility==='private',
    visibility,default_branch:'main'};
  else if(endpoint==='repos/'+LIGHTFORGE_SOURCE_REPO+'/git/ref/heads/main')
   response={object:{sha:head}};
  else if(endpoint==='repos/'+LIGHTFORGE_SOURCE_REPO+'/compare/'+
    LIGHTFORGE_BASELINE+'...'+head)
   response={status:ancestry,behind_by:ancestry==='diverged'?1:0};
  else if(endpoint==='repos/'+LIGHTFORGE_SOURCE_REPO+'/actions/runs?head_sha='+head+'&per_page=20')
   response={workflow_runs:[{id:42,head_sha:head,path:WORKFLOW,event:'push',
    status:conclusion==='pending'?'in_progress':'completed',
    conclusion:conclusion==='pending'?null:conclusion}]};
  else throw Error('unexpected readback endpoint '+endpoint);
  return {status:0,stdout:JSON.stringify(response)};
 };
 return {spawn,calls};
}

function withOwnerEnvironment(fn){
 const saved=process.env.GITHUB_ACTIONS;
 delete process.env.GITHUB_ACTIONS;
 try{return fn()}finally{
  if(saved===undefined)delete process.env.GITHUB_ACTIONS;
  else process.env.GITHUB_ACTIONS=saved;
 }
}

test('private LightForge reader is inert by default and disabled in CI',()=>{
 const spawn=()=>{throw Error('no git API allowed')};
 const disabled=observeLightForgePrivateSource({spawn});
 assert.equal(disabled.status,'not_configured');
 assert.equal(disabled.app_source_downloaded,false);
 assert.equal(disabled.development_worker_dispatched,false);
 const ci=observeLightForgePrivateSource({enabled:true,githubActions:true,spawn});
 assert.equal(ci.status,'ci_private_readback_disabled');
 assert.equal(ci.remote_head,null);
});

test('owner-private reader proves exact repo, baseline ancestry and exact-head CI without dispatch',()=>{
 withOwnerEnvironment(()=>{
  const fake=fakeGh();
  const r=observeLightForgePrivateSource({enabled:true,spawn:fake.spawn});
  assert.equal(r.status,'verified_private_source_readback');
  assert.equal(r.remote_head,HEAD);
  assert.equal(r.visibility_verified,true);
  assert.equal(r.baseline_ancestry_verified,true);
  assert.equal(r.source_proof_status,'passed');
  assert.equal(r.proof_run_id,42);
  assert.equal(fake.calls.length,4);
  for(const key of ['app_source_downloaded','code_write_authorized',
   'development_worker_dispatched','physical_wled_access',
   'customer_release_authorized','public_source_exposed'])
   assert.equal(r[key],false,key);
 });
});

test('public GitHub, invalid refs, divergent history and failed API all hold',()=>{
 withOwnerEnvironment(()=>{
  for(const variant of [
   {input:{visibility:'public'},status:'private_visibility_or_owner_not_verified'},
   {input:{head:'../../bad'},status:'private_source_ref_invalid'},
   {input:{ancestry:'diverged'},status:'private_baseline_ancestry_unverified'}
  ]){
   const fake=fakeGh(variant.input);
   const r=observeLightForgePrivateSource({enabled:true,spawn:fake.spawn});
   assert.equal(r.status,variant.status);
   assert.equal(r.code_write_authorized,false);
   assert.equal(r.customer_release_authorized,false);
  }
  const failed=observeLightForgePrivateSource({enabled:true,spawn:()=>({status:1,stdout:''})});
  assert.equal(failed.status,'private_readback_held');
 });
});

test('pending or failed exact-head CI never becomes shipping permission',()=>{
 withOwnerEnvironment(()=>{
  for(const conclusion of ['pending','failure']){
   const fake=fakeGh({conclusion});
   const r=observeLightForgePrivateSource({enabled:true,spawn:fake.spawn});
   assert.equal(r.status,'verified_private_source_readback');
   assert.equal(r.source_proof_status,
    conclusion==='pending'?'pending':'failed_or_cancelled');
   assert.equal(r.customer_release_authorized,false);
   assert.equal(r.code_write_authorized,false);
  }
 });
});
