import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const root=fs.mkdtempSync(path.join(os.tmpdir(),"academy-isolation-"));
test.after(()=>fs.rmSync(root,{recursive:true,force:true}));
import {createAcademyResearchPilot,RESEARCH_SCOPE} from "../systemia/evercraft-home/academy-research-pilot.mjs";
const session={ok:true,mode:"passport",scope:RESEARCH_SCOPE,subject:"fixture:participant",grant_id:"fixture:grant",session_id:"fixture:session",issued_at:new Date(Date.now()-1000).toISOString(),expires_at:new Date(Date.now()+60000).toISOString()};
const request={question:"What evidence would support this hypothesis?",consent:true};
const permit=async({subject,grant_id,scope})=>({approved:true,subject,grant_id,scope,isolated_data:true,local_only:true,compute_reserved:true,reservation_id:"fixture:reservation",finish:async x=>x.state==="analysis_draft"});
const config={admit:permit,bridgeUrl:"http://127.0.0.1:4321",bridgeToken:"fixture",receiptDir:root,repoRoot:"fixture"};
function output(provider="ollama"){return {state:"executed",execution_performed:true,external_side_effects_authorized:false,output:{provider,summary:"Hypothesis; evidence needed.",receipt_path:"private-path",raven_receipt:{review_profile:"academy_research_v1",external_side_effects_authorized:false,receipt_hash:"sha256:"+"a".repeat(64)}}}}
test("scope and consent are mandatory; no provider override",async()=>{
 let calls=0;const pilot=createAcademyResearchPilot({...config,execute:async()=>{calls++;return output()}});
 assert.equal((await pilot({session:{...session,scope:"home.raven.execute"},request})).reason,"participant_scope_required");
 assert.equal((await pilot({session:{...session,mode:"local-loopback"},request})).reason,"participant_scope_required");
 assert.equal((await pilot({session,request:{...request,provider:"openai"}})).reason,"invalid_question_or_consent");
 assert.equal((await pilot({session,request:{...request,consent:false}})).reason,"invalid_question_or_consent");
 assert.equal(calls,0);
});
test("unconfigured, remote bridge and mismatched admission fail closed",async()=>{
 let calls=0;const execute=async()=>{calls++;return output()};
 assert.equal((await createAcademyResearchPilot({...config,admit:null,execute})({session,request})).reason,"pilot_not_configured");
 assert.equal((await createAcademyResearchPilot({...config,bridgeUrl:"https://external.example",execute})({session,request})).reason,"pilot_not_configured");
 assert.equal((await createAcademyResearchPilot({...config,admit:async x=>({...await permit(x),subject:"other"}),execute})({session,request})).reason,"admission_denied");
 assert.equal((await createAcademyResearchPilot({...config,admit:async x=>({...await permit(x),compute_reserved:false}),execute})({session,request})).reason,"admission_denied");
 assert.equal(calls,0);
});
test("approved research reaches existing executor with fixed lane and bounded projection",async()=>{
 const pilot=createAcademyResearchPilot({...config,execute:async x=>{assert.equal(x.lane,"research");assert.equal(x.localOnly,true);assert.equal(x.reviewProfile,"academy_research_v1");assert.equal(x.bridgeUrl,"http://127.0.0.1:4321");assert.ok(x.message.includes(request.question));return output()}});
 const result=await pilot({session,request});
 assert.equal(result.ok,true);
 assert.equal(result.state,"analysis_draft");
 assert.equal(result.independently_verified,false);
 assert.equal(result.evidence_search_performed,false);
 assert.equal(JSON.stringify(result).includes("private-path"),false);
});
test("unexpected provider, missing receipt and execution error are blocked",async()=>{
 const p=createAcademyResearchPilot({...config,execute:async()=>output("openai")});
 assert.equal((await p({session,request})).reason,"execution_receipt_not_verified");
 const q=createAcademyResearchPilot({...config,execute:async()=>{const v=output();delete v.output.raven_receipt;return v}});
 assert.equal((await q({session,request})).reason,"execution_receipt_not_verified");
 const e=createAcademyResearchPilot({...config,execute:async()=>{throw Error("private error")}});
 assert.deepEqual(await e({session,request}),{ok:false,state:"blocked",reason:"execution_failed",output:null,independently_verified:false,external_actions_authorized:false});
});

test("a successful inference must reconcile its reservation before exposing output",async()=>{const p=createAcademyResearchPilot({...config,admit:async x=>({...await permit(x),finish:async()=>false}),execute:async()=>output()});assert.equal((await p({session,request})).reason,"reservation_reconciliation_failed")});


test("identical questions use distinct private receipt directories and downstream request identities",async()=>{
 const executions=[];
 const p=createAcademyResearchPilot({...config,execute:async x=>{executions.push(x);return output()}});
 for(const subject of ["fixture:first","fixture:second","fixture:first"]){
  const r=await p({session:{...session,subject},request});
  assert.equal(r.ok,true);
  assert.equal(JSON.stringify(r).includes(root),false);
  assert.equal(JSON.stringify(r).includes(subject),false);
 }
 assert.equal(new Set(executions.map(x=>x.receiptDir)).size,3);
 assert.equal(new Set(executions.map(x=>x.message)).size,3);
 assert.equal(path.dirname(executions[0].receiptDir),path.dirname(executions[2].receiptDir));
 assert.notEqual(path.dirname(executions[0].receiptDir),path.dirname(executions[1].receiptDir));
 for(const x of executions){
  assert.equal(fs.statSync(x.receiptDir).mode&0o077,0);
  assert.equal(fs.statSync(path.dirname(x.receiptDir)).mode&0o077,0);
  assert.ok(x.receiptDir.startsWith(root+path.sep));
  assert.ok(!x.message.includes("fixture:first")&&!x.message.includes("fixture:second"));
 }
});
test("a nonprivate receipt root blocks execution and reconciles the admission",async()=>{
 const unsafe=path.join(root,"unsafe");fs.mkdirSync(unsafe,{mode:0o755});fs.chmodSync(unsafe,0o755);
 let called=0,finished=null;
 const p=createAcademyResearchPilot({...config,receiptDir:unsafe,admit:async x=>({...await permit(x),finish:async o=>{finished=o;return false}}),execute:async()=>{called++;return output()}});
 const r=await p({session,request});assert.equal(r.reason,"receipt_isolation_unavailable");assert.equal(called,0);assert.equal(finished.reason,"receipt_isolation_unavailable");
});

test("the adapter forwards verified session issuance to admission",async()=>{
 const p=createAcademyResearchPilot({...config,admit:async x=>{
  assert.equal(x.session_id,session.session_id);
  assert.equal(x.issued_at,session.issued_at);
  assert.equal(x.expires_at,session.expires_at);
  return permit(x);
 },execute:async()=>output()});
 assert.equal((await p({session,request})).ok,true);
});
