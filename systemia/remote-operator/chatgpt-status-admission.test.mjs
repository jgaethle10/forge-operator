import test from 'node:test';
import assert from 'node:assert/strict';
import {createStatusAdmission} from './chatgpt-status-admission.mjs';
function fixture(){
 const issuer="https://issuer.example.test",resource="https://mcp.example.test/mcp",clientId="client-test",issuerSubject="issuer-owner",ownerSubjectRef="user:owner",nodeId="node-test",now=1800000000000;
 const scope="remote_operator.remote_operator_status",product="evercraft.remote-operator",resource_ref="node:"+nodeId;
 const state={claims:{iss:issuer,sub:issuerSubject,client_id:clientId,aud:resource,scope,iat:now/1000-60,exp:now/1000+60},session:{subject_ref:ownerSubjectRef,session_id:"session-test",issued_at:new Date(now-60000).toISOString(),expires_at:new Date(now+60000).toISOString()},subject:{status:"active"},active:{active:true,subject_ref:ownerSubjectRef,session_id:"session-test"},decision:{decision:"allow",subject_ref:ownerSubjectRef,product,scope,resource_ref,grant_id:"grant-test",mutation_performed:false},verifyThrows:false};
 const input={authorization:"Bearer test-token",tool:"remote_operator_status",arguments:{}};
 const admit=createStatusAdmission({issuer,resource,clientId,issuerSubject,ownerSubjectRef,nodeId,clock:()=>now,verifyAccessToken:async()=>{if(state.verifyThrows)throw Error("signature");return state.claims},resolveOwnerSession:async()=>state.session,identity:{getSubject:()=>state.subject,assertSessionActive:()=>state.active},passport:{authorize:()=>state.decision}});
 return {state,input,admit};
}
const cases=[
  ["exact status",()=>{},true],
  ["missing bearer",f=>delete f.input.authorization,false],
  ["verifier rejects signature",f=>f.state.verifyThrows=true,false],
  ["wrong issuer",f=>f.state.claims.iss="https://other.example.test",false],
  ["wrong audience",f=>f.state.claims.aud="https://other.example.test",false],
  ["extra audience",f=>f.state.claims.aud=[f.state.claims.aud,"other"],false],
  ["wrong client",f=>f.state.claims.client_id="other",false],
  ["wrong subject",f=>f.state.claims.sub="other",false],
  ["missing scope",f=>delete f.state.claims.scope,false],
  ["broader scope",f=>f.state.claims.scope+=" remote_exec",false],
  ["expired token",f=>f.state.claims.exp=f.state.claims.iat,false],
  ["future token",f=>f.state.claims.nbf=f.state.claims.exp,false],
  ["inactive owner",f=>f.state.subject.status="disabled",false],
  ["revoked session",f=>f.state.active.active=false,false],
  ["wrong mapped owner",f=>f.state.session.subject_ref="user:other",false],
  ["expired session",f=>f.state.session.expires_at=f.state.session.issued_at,false],
  ["Passport deny",f=>f.state.decision.decision="deny",false],
  ["wrong node grant",f=>f.state.decision.resource_ref="node:other",false],
  ["mutating receipt",f=>f.state.decision.mutation_performed=true,false],
  ["execution tool",f=>f.input.tool="remote_exec",false],
  ["arbitrary node argument",f=>f.input.arguments.node_id="other",false],
  ["file reading tool",f=>f.input.tool="remote_read_file",false]
];
for(const [name,change,expect] of cases)test(name,async()=>{const f=fixture();change(f);if(!expect){await assert.rejects(f.admit(f.input),/remote_operator_status_denied/);return;}const r=await f.admit(f.input);assert.equal(r.admitted,true);assert.equal(r.execution_authorized,false);assert.equal(r.mutation_authorized,false);});
