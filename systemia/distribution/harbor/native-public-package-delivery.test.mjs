import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {deliverApprovedHarborPackage} from './native-public-package-delivery.mjs';
const now='2026-12-16T18:00:00Z';
const issue='/repos/jgaethle10/forge-operator/issues/2348/comments';
function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'harbor-native-'));fs.chmodSync(root,0o700);
 const approvalFile=path.join(root,'approval.json'),tokenFile=path.join(root,'token');
 const bytes=Buffer.from(JSON.stringify({batch_id:'GRAVITY-20261216-001',publication_authority:false}));
 const approval={schema:'evercraft.harbor.public-package-delivery-approval.v1',package_id:'GRAVITY-20261216-001',
 revision:1,commit:'a'.repeat(40),manifest_path:'systemia/distribution/harbor/gravity-example.json',
 manifest_sha256:createHash('sha256').update(bytes).digest('hex'),approved_at:'2026-12-16T17:00:00Z',
 expires_at:'2026-12-16T19:00:00Z',github_actor_id:123,destination:'harbor-issue-2348',
 public_projection_reviewed:true,delivery_approved:true};
 const write=()=>fs.writeFileSync(approvalFile,JSON.stringify(approval),{mode:0o600});
 write();fs.writeFileSync(tokenFile,'test-token',{mode:0o600});
 let posted=null,attempts=0;const options={approvalFile,tokenFile,stateDir:root,now};
 const response=v=>new Response(JSON.stringify(v),{status:200});
 const fetchImpl=async(url,o)=>{
  const u=new URL(url);assert.equal(u.origin,'https://api.github.com');assert.equal(o.redirect,'error');
  assert.equal(o.headers.authorization,'Bearer test-token');
  if(u.pathname==='/user')return response({id:123});
  if(u.pathname.includes('/contents/'))return response({encoding:'base64',content:bytes.toString('base64')});
  if(u.pathname===issue&&o.method==='GET')return response([]);
  if(u.pathname===issue&&o.method==='POST'){attempts++;posted=JSON.parse(o.body).body;return response({id:77});}
  if(u.pathname.endsWith('/issues/comments/77'))return response({id:77,user:{id:123},body:posted});
  throw Error('unexpected route');
 };
 return {root,options,approval,write,fetchImpl,response,get attempts(){return attempts},close:()=>fs.rmSync(root,{recursive:true,force:true})};
}
test('exact approved source is handed off once; readback is not a Harbor pickup',async()=>{
 const f=fixture();try{
 const r=await deliverApprovedHarborPackage({...f.options,fetchImpl:f.fetchImpl});
 assert.equal(r.state,'issue_handoff_verified');assert.equal(r.comment_id,77);assert.equal(r.harbor_pickup_verified,false);
 assert.equal(r.provider_publication_verified,false);assert.equal(r.publication_authority,false);
 const replay=await deliverApprovedHarborPackage({...f.options,fetchImpl:async()=>{throw Error('no network on replay')}});
 assert.equal(replay.replayed,true);assert.equal(f.attempts,1);
 }finally{f.close()}
});
test('an uncertain POST is durably held and never repeated',async()=>{
 const f=fixture();try{
 let attempted=0;
 const fetchImpl=async(url,o)=>{if(o.method==='POST'){attempted++;throw Error('connection lost')}return f.fetchImpl(url,o)};
 const r=await deliverApprovedHarborPackage({...f.options,fetchImpl});
 assert.equal(r.state,'claimed_outcome_unknown');
 const replay=await deliverApprovedHarborPackage({...f.options,fetchImpl});assert.equal(replay.replayed,true);assert.equal(attempted,1);
 }finally{f.close()}
});
test('existing issue reference holds even without local claim',async()=>{
 const f=fixture();try{
 const r=await deliverApprovedHarborPackage({...f.options,fetchImpl:async(url,o)=>new URL(url).pathname===issue&&o.method==='GET'?f.response([{body:'Already assigned GRAVITY-20261216-001'}]):f.fetchImpl(url,o)});
 assert.equal(r.state,'existing_issue_reference_requires_reconciliation');assert.equal(f.attempts,0);
 }finally{f.close()}
});
test('wrong actor, modified digest, expired approval, and nonprivate file do not send',async()=>{
 const f=fixture();try{
 await assert.rejects(deliverApprovedHarborPackage({...f.options,fetchImpl:async(url,o)=>new URL(url).pathname==='/user'?f.response({id:999}):f.fetchImpl(url,o)}),/github_actor_mismatch/);
 f.approval.manifest_sha256='b'.repeat(64);f.write();
 await assert.rejects(deliverApprovedHarborPackage({...f.options,fetchImpl:f.fetchImpl}),/manifest_digest_mismatch/);
 f.approval.expires_at='2026-12-16T17:30:00Z';f.write();
 await assert.rejects(deliverApprovedHarborPackage({...f.options,fetchImpl:f.fetchImpl}),/approval_expired/);
 fs.chmodSync(f.options.approvalFile,0o644);
 await assert.rejects(deliverApprovedHarborPackage({...f.options,fetchImpl:f.fetchImpl}),/private_file_required/);
 assert.equal(f.attempts,0);
 }finally{f.close()}
});
test('concurrent calls in same owner state directory make at most one POST',async()=>{
 const f=fixture();try{
 const res=await Promise.all([deliverApprovedHarborPackage({...f.options,fetchImpl:f.fetchImpl}),deliverApprovedHarborPackage({...f.options,fetchImpl:f.fetchImpl})]);
 assert.equal(f.attempts,1);
 assert.ok(res.some(r=>r.state==='issue_handoff_verified'));
 assert.ok(res.some(r=>r.delivery_performed===false));
 }finally{f.close()}
});
