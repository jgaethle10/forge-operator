import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {proveDecisionLab} from './source-proof.mjs';
import {runInternalOpsContinuity} from './continuity.mjs';
import {internalOpsCoreBindings} from './core-bindings.mjs';
import {runLocalReview,REVIEW_MAX_TOKENS,REVIEW_HTTP_TIMEOUT_MS} from './local-review.mjs';
import {checkMemory,acquireLease,releaseLease} from './owned-model-lease.mjs';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const base=path.join(root,'systemia/internal-ops/decision-lab');
const html=fs.readFileSync(path.join(base,'index.html'),'utf8');
const at=new Date('2026-11-29T20:00:00Z');
test('exact shipped source: six simulator proofs',()=>assert.equal(proveDecisionLab(html).checks.length,6));
test('existing tick dedupe, proof cadence, persistent memory and bounded AI',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'internal-ops-proof-'));
 try{
  const outDir=path.join(dir,'kaidance-company-heartbeat');
  const calls=[];
  const advice='Check demand and recurring expenses.';
  const spawn=(cmd,args,opts)=>{
   calls.push({script:path.basename(args[0]),timeout:opts.timeout});
   const data=args[0].endsWith('source-proof.mjs')?proveDecisionLab(html):{
    schema:'evercraft.systemia.internal-ops.local-review.v1',synthetic_only:true,provider:'llama.cpp',model:'synthetic-test-model',
    advice,advice_sha256:createHash('sha256').update(advice).digest('hex'),receipt:'sha256:'+'a'.repeat(64)};
   return {status:0,stdout:JSON.stringify(data)};
  };
  const args={root,outDir,now:at,spawn};
  assert.equal(runInternalOpsContinuity(args).state,'not_admitted');
  assert.equal(fs.existsSync(outDir),false);
  const first=runInternalOpsContinuity({...args,enabled:true,allowAI:true});
  assert.equal(first.simulator_status,'passed');assert.equal(first.ai_status,'completed');
  assert.equal(first.memory_records,1);assert.equal(calls.length,2);
  assert.equal(runInternalOpsContinuity({...args,enabled:true,allowAI:true}).state,'duplicate_tick');
  assert.equal(calls.length,2);
  const second=runInternalOpsContinuity({...args,enabled:true,allowAI:true,now:new Date(+at+300000)});
  assert.equal(second.memory_records,2);assert.equal(second.simulator_proof_this_tick,false);assert.equal(calls.length,2);
  const third=runInternalOpsContinuity({...args,enabled:true,allowAI:true,now:new Date(+at+3600000)});
  assert.equal(third.memory_records,3);assert.equal(calls.length,4);
  assert.equal(runInternalOpsContinuity({...args,enabled:true,allowAI:true}).state,'held');
  const memory=path.join(outDir,'internal-ops','memory.json');
  assert.equal(fs.statSync(memory).mode&0o777,0o600);
  assert.equal(JSON.parse(fs.readFileSync(memory,'utf8')).ai.advice,advice);
  assert.equal(JSON.stringify(third).includes(advice),false);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('AI disabled and source failure hold without inference',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'internal-ops-held-'));
 try{
  let calls=0;
  const outDir=path.join(dir,'kaidance-company-heartbeat');
  const r=runInternalOpsContinuity({root,outDir,now:at,enabled:true,allowAI:true,spawn:()=>{calls++;return {status:1}}});
  assert.equal(r.simulator_status,'held');assert.equal(r.ai_status,'held_simulator_proof');assert.equal(calls,1);
  const next=runInternalOpsContinuity({root,outDir,now:new Date(+at+300000),enabled:true,allowAI:false,spawn:()=>{throw Error('unexpected')}});
  assert.equal(next.ai_status,'not_admitted');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Core admission is off by default and fixes path inside owned workspace',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'internal-ops-bindings-'));
 try{
  assert.deepEqual(internalOpsCoreBindings({workspaceRoot:dir}),{});
  assert.equal(fs.readdirSync(dir).length,0);
  assert.throws(()=>internalOpsCoreBindings({workspaceRoot:dir,admission:{enabled:true,local_ai:true,outDir:'/tmp/other'}}));
  const env=internalOpsCoreBindings({workspaceRoot:dir,admission:{enabled:true,local_ai:false}});
  assert.equal(env.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR,path.join(dir,'kaidance-company-heartbeat'));
  assert.equal(env.SYSTEMIA_KAIDANCE_INTERNAL_OPS_ENABLED,'true');
  assert.equal(env.SYSTEMIA_KAIDANCE_INTERNAL_OPS_LOCAL_AI,'false');
  assert.equal(fs.statSync(env.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR).mode&0o777,0o700);
  assert.equal(internalOpsCoreBindings({workspaceRoot:dir,admission:{enabled:true,local_ai:true}}).SYSTEMIA_KAIDANCE_INTERNAL_OPS_LOCAL_AI,'true');
  fs.chmodSync(env.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR,0o755);
  assert.throws(()=>internalOpsCoreBindings({workspaceRoot:dir,admission:{enabled:true,local_ai:true}}));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('bounded authenticated CPU review reuses native adapter without returning truncated thinking',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'internal-ops-key-'));
 try{
  const keyFile=path.join(dir,'key');
  fs.writeFileSync(keyFile,'a'.repeat(64),{mode:0o600});
  const calls=[];
  const fetchImpl=async(url,opts)=>{
   calls.push({url,opts});
   if(url.endsWith('/v1/models'))return Response.json({data:[{id:'test-model'}]});
   return Response.json({choices:[{finish_reason:'stop',message:{content:'Check demand. Verify expenses.'}}]});
  };
  const r=await runLocalReview({keyFile,fetchImpl});
  assert.equal(r.provider,'llama.cpp');assert.equal(r.synthetic_only,true);
  assert.equal(r.advice,'Check demand. Verify expenses.');
  assert.equal(calls.length,2);assert.ok(REVIEW_HTTP_TIMEOUT_MS<90000);
  assert.equal(calls[1].opts.headers.authorization,'Bearer '+'a'.repeat(64));
  assert.equal(calls[1].opts.redirect,'error');
  const body=JSON.parse(calls[1].opts.body);
  assert.equal(body.max_tokens,REVIEW_MAX_TOKENS);
  assert.equal(body.chat_template_kwargs.enable_thinking,false);
  assert.equal(JSON.stringify(r).includes('a'.repeat(64)),false);
  const truncated=async(url,opts)=>url.endsWith('/v1/models')?fetchImpl(url,opts):Response.json({choices:[{finish_reason:'length',message:{content:'partial'}}]});
  await assert.rejects(runLocalReview({keyFile,fetchImpl:truncated}),/model_answer_incomplete/);
  await assert.rejects(runLocalReview({keyFile,fetchImpl:async()=>new Response('',{status:401})}),/model_auth_held/);
  await assert.rejects(runLocalReview({keyFile,fetchImpl:async()=>{throw new DOMException('timeout','TimeoutError')}}),/model_request_timeout/);
  fs.chmodSync(keyFile,0o644);
  await assert.rejects(runLocalReview({keyFile,fetchImpl}),/model_key_not_admitted/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('owned model lease preserves memory floor and excludes concurrent owned launch',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'internal-ops-lease-'));
 try{
  assert.equal(checkMemory('MemAvailable: 4194303 kB'),false);
  assert.equal(checkMemory('MemAvailable: 4194304 kB'),true);
  assert.equal(checkMemory('MemTotal: 8000000 kB'),false);
  const lock=acquireLease(dir);
  assert.throws(()=>acquireLease(dir),/lease_busy/);
  releaseLease(lock);
  releaseLease(acquireLease(dir));
  fs.chmodSync(dir,0o755);
  assert.throws(()=>acquireLease(dir),/lease_private_root_held/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('opt-in local AI binds on-demand model lifecycle while default remains off',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'internal-ops-lease-bind-'));
 try{
  assert.deepEqual(internalOpsCoreBindings({workspaceRoot:dir}),{});
  assert.equal(internalOpsCoreBindings({workspaceRoot:dir,admission:{enabled:true,local_ai:false}}).SYSTEMIA_INTERNAL_OPS_ON_DEMAND_MODEL,'false');
  assert.equal(internalOpsCoreBindings({workspaceRoot:dir,admission:{enabled:true,local_ai:true}}).SYSTEMIA_INTERNAL_OPS_ON_DEMAND_MODEL,'true');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
