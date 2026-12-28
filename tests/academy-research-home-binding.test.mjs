import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {EvercraftIdentity} from "../systemia/identity/identity.mjs";
import {EvercraftExecutionGate} from "../systemia/execution-gate/gate.mjs";
import {createAcademyResearchAccess} from "../systemia/evercraft-home/academy-research-access.mjs";
import {bindAcademyResearchHome} from "../systemia/evercraft-home/academy-research-home-binding.mjs";
import {startEvercraftHomeServer} from "../systemia/evercraft-home/server.mjs";
test("operator-only Home binding uses real identity and gate; revoked or unavailable capacity cannot dispatch",async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"academy-home-binding-"));let runtime;
 try{
  const dirs=Object.fromEntries(["identity","passport","gate","meter","receipts"].map(k=>{const d=path.join(root,k);fs.mkdirSync(d,{mode:0o700});return [k,d]}));
  const identity=new EvercraftIdentity({stateDir:dirs.identity}),owner="user:owner",password="fixture password only for tests";
  identity.bootstrapOwner({subjectRef:owner,login:"owner",displayName:"Owner",password,authorityReceiptRef:"fixture:owner"});
  const subject=identity.provisionAcademyParticipant({ownerSubjectRef:owner,login:"researcher",displayName:"Synthetic researcher",password,
   authorityReceiptRef:"sha256:"+"a".repeat(64),consentReceiptRef:"sha256:"+"b".repeat(64),
   verifyEnrollment:x=>({...x,approved:true,adult_eligibility_verified:true,expires_at:new Date(Date.now()+60000).toISOString()})}).subject.subject_ref;
  const routeLedgerPath=path.join(root,"routes.json");
  const ledger={schema:"evercraft.direct-door-readiness.v1",products:[{slug:"academy-research",preferred_route:{registered_dispatcher:"academy-research"},direct_callable:false}]};
  fs.writeFileSync(routeLedgerPath,JSON.stringify(ledger),{mode:0o600});
  const gate=new EvercraftExecutionGate({stateDir:dirs.gate,passportStateDir:dirs.passport,meterStateDir:dirs.meter,routeLedgerPath});
  const startsAt=new Date(Date.now()-1000).toISOString(),endsAt=new Date(Date.now()+3600000).toISOString();
  const access=createAcademyResearchAccess({identity,gate,verifyAccessApproval:x=>({...x,approved:true,adult_eligibility_verified:true,expires_at:new Date(Date.now()+60000).toISOString()})})({ownerSubjectRef:owner,subjectRef:subject,approvalReceiptRef:"sha256:"+"c".repeat(64),startsAt,endsAt,requestLimit:1});
  let reservations=0;const outcomes=[];
  const config={gateStateDir:dirs.gate,meterStateDir:dirs.meter,receiptDir:dirs.receipts,routeLedgerPath,reserveLocal:async x=>{reservations++;return {reserved:false}}};
  const opts={identity,passportStateDir:dirs.passport,repoRoot:process.cwd(),config,ownerSubjectRef:owner};
  assert.throws(()=>bindAcademyResearchHome({...opts,config:{...config,receiptDir:dirs.identity}}),/state_overlap/);
  assert.throws(()=>bindAcademyResearchHome({...opts,config:{...config,receiptDir:process.cwd()}}),/private_state_required|state_overlaps_source/);
  fs.writeFileSync(routeLedgerPath,JSON.stringify({...ledger,products:[]}));
  assert.throws(()=>bindAcademyResearchHome(opts),/registered_route_required/);
  fs.writeFileSync(routeLedgerPath,JSON.stringify(ledger));
  const token=path.join(root,"bridge-token");fs.writeFileSync(token,"fixture-not-a-real-runtime-token-0123456789",{mode:0o600});
  runtime=await startEvercraftHomeServer({host:"127.0.0.1",port:0,authMode:"passport",identitySecret:"fixture-only-signing-secret-at-least-32-characters",
   identityStateDir:dirs.identity,passportStateDir:dirs.passport,ownerSubjectRef:owner,cookieSecure:true,cookiePath:"/home",
   serviceOrigins:{RAVEN_NEXUS_WORK_URL:"http://127.0.0.1:4321",RAVEN_NEXUS_WORK_TOKEN_FILE:token},academyResearchConfig:config});
  const call=(route,data,cookie="")=>fetch(runtime.url+"/api/academy/"+route,{method:"POST",headers:{cookie,origin:"https://fabric.systemiacommandcenters.com","content-type":"application/json"},body:JSON.stringify(data)});
  const question={question:"What evidence would test this hypothesis?",consent:true};
  assert.equal((await call("research",question)).status,401);
  assert.equal((await call("login",{login:"owner",password})).status,401);
  const logged=await call("login",{login:"researcher",password});assert.equal(logged.status,200);
  const cookie=logged.headers.get("set-cookie").split(";")[0];
  const denied=await call("research",question,cookie);assert.equal(denied.status,409);
  assert.equal((await denied.json()).reason,"admission_denied");assert.equal(reservations,1);
  assert.equal(gate.meter.getEntitlementState(access.entitlement_id).available,1);
  assert.equal(fs.readdirSync(dirs.receipts).length,0);
  identity.revokeSubjectSessions({subjectRef:subject});
  assert.equal((await call("research",question,cookie)).status,401);assert.equal(reservations,1);
  // Direct binding proof: an actual gate reservation can be admitted with an
  // explicitly synthetic capacity fixture, but no inference is invoked here.
  const bound=bindAcademyResearchHome({...opts,config:{...config,reserveLocal:async x=>({...x,reserved:true,local_only:true,isolated_data:true,reservation_id:"fixture:physical",finalize:async o=>outcomes.push(o.state)})}});
  const auth=identity.authenticatePassword({login:"researcher",password});
  await new Promise(resolve=>setTimeout(resolve,20));
  const s=identity.issueSession(auth,{signingSecret:"fixture-only-signing-secret-at-least-32-characters"}).session;
  const permit=await bound.admit({subject,grant_id:access.grant_id,scope:"home.research.pilot",question:question.question,session_id:s.session_id,issued_at:s.issued_at,expires_at:s.expires_at});
  assert.equal(permit.approved,true);assert.equal(await permit.finish({state:"analysis_draft",receipt_ref:"sha256:"+"e".repeat(64)}),true);
  assert.deepEqual(outcomes,["completed"]);assert.equal(gate.meter.getEntitlementState(access.entitlement_id).available,0);
 }finally{if(runtime)await runtime.close();fs.rmSync(root,{recursive:true,force:true})}
});
