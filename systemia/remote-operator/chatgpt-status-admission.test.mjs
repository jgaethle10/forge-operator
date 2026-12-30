import test from 'node:test';
import assert from 'node:assert/strict';
import {createStatusAdmission} from './chatgpt-status-admission.mjs';
function fixture(){
 const issuer="https://issuer.example.test",resource="https://mcp.example.test/mcp",clientId="client-test",issuerSubject="issuer-owner",ownerSubjectRef="user:owner",nodeId="node-test",now=1800000000000;
 const scope="remote_operator.remote_operator_status",product="evercraft.remote-operator",resource_ref="node:"+nodeId;
 const state={now,claims:{iss:issuer,sub:issuerSubject,client_id:clientId,aud:resource,scope,session_id:"session-test",iat:now/1000-60,exp:now/1000+60},session:{subject_ref:ownerSubjectRef,session_id:"session-test",issued_at:new Date(now-60000).toISOString(),expires_at:new Date(now+60000).toISOString()},subject:{status:"active"},active:{active:true,subject_ref:ownerSubjectRef,session_id:"session-test"},decision:{decision:"allow",subject_ref:ownerSubjectRef,product,scope,resource_ref,grant_id:"grant-test",mutation_performed:false},grant:{grant_id:"grant-test",active:true,product,scopes:[scope],resource_refs:[resource_ref],starts_at:new Date(now-60000).toISOString(),ends_at:new Date(now+60000).toISOString()},verifyThrows:false,passportThrows:false,viewThrows:false,advanceOnView:0,viewSubject:ownerSubjectRef,staleDecision:false,staleView:false,duplicate:false};
 const input={authorization:"Bearer test-token",tool:"remote_operator_status",arguments:{}};
 const admit=createStatusAdmission({issuer,resource,clientId,issuerSubject,ownerSubjectRef,nodeId,clock:()=>state.now,verifyAccessToken:async()=>{if(state.verifyThrows)throw Error("signature");return state.claims},resolveOwnerSession:async()=>state.session,identity:{getSubject:()=>state.subject,assertSessionActive:()=>state.active},passport:{authorize:({at})=>{if(state.passportThrows)throw Error("offline");return {...state.decision,evaluated_at:state.staleDecision?new Date(now-1000).toISOString():at}},getSubjectPassport:(subject,{at})=>{if(state.viewThrows)throw Error("offline");state.now+=state.advanceOnView;return {subject_ref:state.viewSubject,observed_at:state.staleView?new Date(now-1000).toISOString():at,grants:state.duplicate?[state.grant,state.grant]:[state.grant]}}}});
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
  ["file reading tool",f=>f.input.tool="remote_read_file",false],
  ["missing token session binding",f=>delete f.state.claims.session_id,false],
  ["substituted owner session",f=>{f.state.session.session_id="other";f.state.active.session_id="other"},false],
  ["wildcard underlying grant",f=>f.state.grant.scopes=["remote_operator.*"],false],
  ["extra underlying scope",f=>f.state.grant.scopes.push("remote_operator.remote_exec"),false],
  ["unbounded underlying resource",f=>f.state.grant.resource_refs=[],false],
  ["extra underlying resource",f=>f.state.grant.resource_refs.push("node:other"),false],
  ["inactive grant view",f=>f.state.grant.active=false,false],
  ["wrong grant id",f=>f.state.grant.grant_id="other",false],
  ["wrong grant view owner",f=>f.state.viewSubject="other",false],
  ["duplicate grant view",f=>f.state.duplicate=true,false],
  ["authorization service unavailable",f=>f.state.passportThrows=true,false],
  ["grant view unavailable",f=>f.state.viewThrows=true,false],
  ["stale decision",f=>f.state.staleDecision=true,false],
  ["stale grant view",f=>f.state.staleView=true,false],
  ["token expires during lookup",f=>f.state.advanceOnView=61000,false],
  ["clock rollback",f=>f.state.advanceOnView=-1000,false],
  ["grant expires during lookup",f=>{f.state.grant.ends_at=new Date(f.state.now+1000).toISOString();f.state.advanceOnView=2000},false]
];
for(const [name,change,expect] of cases)test(name,async()=>{const f=fixture();change(f);if(!expect){await assert.rejects(f.admit(f.input),/remote_operator_status_denied/);return;}const r=await f.admit(f.input);assert.equal(r.admitted,true);assert.equal(r.execution_authorized,false);assert.equal(r.mutation_authorized,false);});
