import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {parseCanaryComment,runResidentPhoneCanary,verifyResidentPhoneCanaryReceipt} from './resident-phone-canary.mjs';
const now=new Date('2026-12-17T20:00:00Z');
const nonce='a'.repeat(32);
const fp='sha256:'+'b'.repeat(64);
const request={schema:'evercraft.phone-bridge.canary-request.v1',operation:'resident-heartbeat-canary',nonce};
const issue_url='https://api.github.com/repos/jgaethle10/forge-operator/issues/1332';
const row={id:17,issue_url,user:{id:42},created_at:'2026-12-17T19:59:00Z',updated_at:'2026-12-17T19:59:00Z',body:JSON.stringify(request)};
function fixture(t){
 const home=fs.mkdtempSync(path.join(os.tmpdir(),'resident-phone-'));
 t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
 const out=path.join(home,'kaidance-company-heartbeat');
 fs.mkdirSync(out,{mode:0o700});
 const write=(rel,value)=>{
  const file=path.join(home,rel);fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  fs.writeFileSync(file,typeof value==='string'?value:JSON.stringify(value),{mode:0o600});return file;
 };
 const token=write('.config/evercraft/fixture-token','ghp_'+'t'.repeat(40));
 const policy={schema:'evercraft.phone-bridge.owner-canary-policy.v1',enabled:true,request_actor_id:42,
 receipt_actor_id:43,node_id:'evercraft-node002-nextgen',device_fingerprint:fp,token_file:token,expires_at:'2026-12-17T21:00:00Z'};
 const policyFile=write('.config/evercraft/phone-bridge-canary.json',policy);
 write('.local/state/evercraft/organism/compute/nodeseed-receipt.json',{node_id:policy.node_id,device_fingerprint:fp});
 const calls=[];let post;
 const fetchImpl=async(url,opts)=>{
  const p=new URL(url);assert.equal(p.origin,'https://api.github.com');assert.equal(opts.redirect,'error');
  assert.equal(opts.headers.authorization,'Bearer ghp_'+'t'.repeat(40));
  calls.push({path:p.pathname,method:opts.method});
  if(p.pathname==='/user')return Response.json({id:43});
  if(p.pathname.endsWith('/issues/1332/comments')&&opts.method==='GET')return Response.json([row]);
  if(p.pathname.endsWith('/issues/1332/comments')&&opts.method==='POST'){
   post={id:99,user:{id:43},body:JSON.parse(opts.body).body};
   const receipt=JSON.parse(post.body);
   assert.equal(receipt.nonce,nonce);assert.equal(receipt.execution_authorized,false);
   assert.equal(receipt.heartbeat_observed,true);assert.equal(receipt.heartbeat_tick,1);
   assert.ok(!post.body.includes(fp)&&!post.body.includes('ghp_')&&!post.body.includes(home));
   return Response.json(post);
  }
  if(p.pathname.endsWith('/issues/comments/17'))return Response.json(row);
  if(p.pathname.endsWith('/issues/comments/99'))return Response.json(post);
  throw Error('unexpected endpoint');
 };
 return {args:{home,companyOutDir:out,tick:1,now,fetchImpl},calls,policy,policyFile,out};
}
test('only exact fresh unedited typed requests from bound actor are admitted',()=>{
 const opts={actorId:42,now:now.getTime()};
 assert.equal(parseCanaryComment(row,opts).nonce,nonce);
 for(const r of [
  {...row,user:{id:1}},
  {...row,issue_url:issue_url.replace('1332','1426')},
  {...row,updated_at:now.toISOString()},
  {...row,created_at:'2026-12-17T18:00:00Z',updated_at:'2026-12-17T18:00:00Z'},
  {...row,body:JSON.stringify({...request,command:'git status'})},
  {...row,body:JSON.stringify({...request,operation:'execute'})},
  {...row,body:JSON.stringify({...request,nonce:'../../escape'})},
 ])assert.equal(parseCanaryComment(r,opts),null);
});
test('CI, duplicate tick, absent or expired policy do not contact GitHub',async t=>{
 const f=fixture(t);
 for(const opts of [{githubActions:true},{companyDuplicate:true},{tick:-1}]){
  assert.equal((await runResidentPhoneCanary({...f.args,...opts})).status,'not_admitted');
 }
 assert.equal((await runResidentPhoneCanary({...f.args,now:new Date('2026-12-18')})).status,'policy_expired');
 fs.unlinkSync(f.policyFile);
 assert.equal((await runResidentPhoneCanary(f.args)).status,'not_admitted');
 assert.equal(f.calls.length,0);
});
test('fixed heartbeat canary returns only bounded receipt and never repeats POST',async t=>{
 const f=fixture(t);
 assert.equal((await runResidentPhoneCanary(f.args)).status,'receipt_readback_verified');
 assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
 assert.equal((await runResidentPhoneCanary({...f.args,tick:2})).status,'no_new_request');
 assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
 assert.equal(fs.readdirSync(path.join(f.out,'phone-bridge-canary')).length,2);
});
test('uncertain write is held and not retried',async t=>{
 const f=fixture(t),original=f.args.fetchImpl;
 f.args.fetchImpl=async(url,opts)=>{
  if(opts.method==='POST')throw Error('ambiguous');
  return original(url,opts);
 };
 assert.equal((await runResidentPhoneCanary(f.args)).status,'receipt_outcome_requires_reconciliation');
 assert.equal((await runResidentPhoneCanary({...f.args,tick:2})).status,'no_new_request');
});
test('wrong physical binding prevents any network call',async t=>{
 const f=fixture(t);fs.writeFileSync(f.policyFile,JSON.stringify({...f.policy,device_fingerprint:'sha256:'+'c'.repeat(64)}));
 assert.equal((await runResidentPhoneCanary(f.args)).status,'device_hold');
 assert.equal(f.calls.length,0);
});

test('Penguin policy cannot activate a competing company clock',async t=>{
 const f=fixture(t);fs.writeFileSync(f.policyFile,JSON.stringify({...f.policy,node_id:'chromebook-penguin'}));
 assert.equal((await runResidentPhoneCanary(f.args)).status,'canary_held');
 assert.equal(f.calls.length,0);
});

import {createHash} from 'node:crypto';
test('owner pause during inbox poll prevents claim and post',async t=>{
 const f=fixture(t),original=f.args.fetchImpl;
 f.args.fetchImpl=async(url,opts)=>{
  const response=await original(url,opts);
  if(url.includes('/issues/1332/comments?'))fs.writeFileSync(f.policyFile,JSON.stringify({...f.policy,enabled:false}));
  return response;
 };
 assert.equal((await runResidentPhoneCanary(f.args)).status,'policy_or_binding_changed');
 assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
 assert.deepEqual(fs.readdirSync(path.join(f.out,'phone-bridge-canary')),[]);
});
test('independent receipt verification binds issue, actors, nonce, tick and digest',()=>{
 const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
 const issue_url='https://api.github.com/repos/jgaethle10/forge-operator/issues/1332';
 const requestComment={...row,issue_url};
 const body={schema:'evercraft.phone-bridge.canary-receipt.v1',nonce,request_comment_id:row.id,request_sha256:sha(request),
 operation:'resident-heartbeat-canary',heartbeat_observed:true,heartbeat_tick:123,local_device_binding_verified:true,
 execution_authorized:false,observed_at:'2026-12-17T20:00:00Z'};
 const receiptComment={id:99,user:{id:43},issue_url,created_at:'2026-12-17T20:00:01Z',updated_at:'2026-12-17T20:00:01Z',body:JSON.stringify({...body,receipt_sha256:sha(body)})};
 const input={requestComment,receiptComment,expectedNonce:nonce,requestActorId:42,receiptActorId:43,
  notBefore:'2026-12-17T19:58:00Z',minimumTick:123,now:new Date('2026-12-17T20:00:02Z')};
 const ok=verifyResidentPhoneCanaryReceipt(input);
 assert.equal(ok.status,'CARRIER_RECEIPT_VERIFIED');assert.equal(ok.execution_authorized,false);assert.equal(ok.hardware_attestation_verified,false);
 for(const change of [{expectedNonce:'f'.repeat(32)},{minimumTick:124},{receiptActorId:44},{requestActorId:44},
  {notBefore:'2026-12-17T19:59:30Z'},{now:new Date('2026-12-17T21:00:00Z')},
  {receiptComment:{...receiptComment,issue_url:issue_url.replace('1332','1426')}},
  {receiptComment:{...receiptComment,updated_at:'2026-12-17T20:00:02Z'}},
  {receiptComment:{...receiptComment,body:JSON.stringify({...body,receipt_sha256:'0'.repeat(64)})}},
  {receiptComment:{...receiptComment,body:JSON.stringify({...body,execution_authorized:true,receipt_sha256:sha(body)})}},
 ])assert.equal(verifyResidentPhoneCanaryReceipt({...input,...change}).status,'HOLD');
});

test('request edited, replaced, deleted or moved after inbox poll cannot be claimed',async t=>{
 for(const changed of [
  {...row,updated_at:now.toISOString()},
  {...row,id:18},
  {...row,body:JSON.stringify({...request,nonce:'c'.repeat(32)})},
  {...row,issue_url:issue_url.replace('1332','1426')},
  null,
 ]){
  const f=fixture(t),original=f.args.fetchImpl;
  f.args.fetchImpl=async(url,opts)=>{
   if(url.endsWith('/issues/comments/17'))return changed?Response.json(changed):new Response(null,{status:404});
   return original(url,opts);
  };
  assert.equal((await runResidentPhoneCanary(f.args)).status,changed?'request_changed_or_expired':'canary_held');
  assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
  assert.deepEqual(fs.readdirSync(path.join(f.out,'phone-bridge-canary')),[]);
 }
});
test('owner pause during exact request readback prevents claim and post',async t=>{
 const f=fixture(t),original=f.args.fetchImpl;
 f.args.fetchImpl=async(url,opts)=>{
  const response=await original(url,opts);
  if(url.endsWith('/issues/comments/17'))fs.writeFileSync(f.policyFile,JSON.stringify({...f.policy,enabled:false}));
  return response;
 };
 assert.equal((await runResidentPhoneCanary(f.args)).status,'policy_or_binding_changed');
 assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
 assert.deepEqual(fs.readdirSync(path.join(f.out,'phone-bridge-canary')),[]);
});
