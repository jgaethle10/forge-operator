import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {EvercraftIdentity} from "../systemia/identity/identity.mjs";
import {EvercraftExecutionGate} from "../systemia/execution-gate/gate.mjs";
import {createAcademyExecutionAdmission} from "../systemia/evercraft-home/academy-execution-admission.mjs";
test("actual gate consumes one bounded research entitlement; exhausted quota holds",async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"academy-gate-"));
 try{
  const routeLedgerPath=path.join(root,"routes.json");
  fs.writeFileSync(routeLedgerPath,JSON.stringify({schema:"evercraft.direct-door-readiness.v1",products:[{slug:"academy-research",preferred_route:{registered_dispatcher:"academy-research"},direct_callable:false}]}));
  const gate=new EvercraftExecutionGate({stateDir:path.join(root,"gate"),passportStateDir:path.join(root,"passport"),meterStateDir:path.join(root,"meter"),routeLedgerPath});
  const starts_at=new Date(Date.now()-1000).toISOString(),ends_at=new Date(Date.now()+3600000).toISOString(),subject="user:academy-fixture";
  const grant=gate.passport.issueGrant({idempotency_key:"fixture-grant",subject_ref:subject,issuer_ref:"fixture:authority",product:"evercraft-home",scopes:["home.research.pilot"],starts_at,ends_at,max_delegation_depth:0,authority_state:"verified_identity_authority",authority_receipt_ref:"fixture:authorized"}).grant;
  gate.meter.registerEntitlement({idempotency_key:"fixture-quota",entitlement_id:"fixture-quota",subject_ref:subject,product:"evercraft-home",metric:"academy_research_requests",limit:1,starts_at,ends_at,authority_state:"authoritative_verified",authority_receipt_ref:"fixture:zero-spend-quota"});
  const outcomes=[];let active=true;
  const admit=createAcademyExecutionAdmission({gate,assertSessionActive:async()=>active,reserveLocal:async req=>({...req,reserved:true,local_only:true,isolated_data:true,reservation_id:"fixture:physical",finalize:async o=>outcomes.push(o.state)})});
  const req={subject,grant_id:grant.grant_id,scope:"home.research.pilot",question:"Synthetic research question",session_id:"fixture:session",issued_at:starts_at,expires_at:ends_at};
  const result=await admit(req);assert.equal(result.approved,true);
  assert.equal(await result.finish({state:"analysis_draft",receipt_ref:"sha256:"+"a".repeat(64)}),true);
  assert.equal((await admit(req)).approved,false);assert.deepEqual(outcomes,["completed","not_dispatched"]);
  active=false;assert.equal((await admit(req)).approved,false);assert.equal(outcomes.length,2);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});

test("real Identity revocation prevents physical dispatch even when revoked during reservation",async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"academy-gate-identity-"));
 try{
  const routeLedgerPath=path.join(root,"routes.json");
  fs.writeFileSync(routeLedgerPath,JSON.stringify({schema:"evercraft.direct-door-readiness.v1",products:[{slug:"academy-research",preferred_route:{registered_dispatcher:"academy-research"},direct_callable:false}]}));
  const gate=new EvercraftExecutionGate({stateDir:path.join(root,"gate"),passportStateDir:path.join(root,"passport"),meterStateDir:path.join(root,"meter"),routeLedgerPath});
  const identity=new EvercraftIdentity({stateDir:path.join(root,"identity")});
  const subject="user:synthetic-researcher",password="synthetic password only for test";
  identity.bootstrapOwner({subjectRef:subject,login:"researcher",displayName:"Synthetic researcher",password,authorityReceiptRef:"fixture:identity"});
  const starts_at=new Date(Date.now()-1000).toISOString(),ends_at=new Date(Date.now()+3600000).toISOString();
  const grant=gate.passport.issueGrant({idempotency_key:"fixture-grant",subject_ref:subject,issuer_ref:"fixture:authority",product:"evercraft-home",scopes:["home.research.pilot"],starts_at,ends_at,max_delegation_depth:0,authority_state:"verified_identity_authority",authority_receipt_ref:"fixture:authorized"}).grant;
  gate.meter.registerEntitlement({idempotency_key:"fixture-quota",entitlement_id:"fixture-quota",subject_ref:subject,product:"evercraft-home",metric:"academy_research_requests",limit:1,starts_at,ends_at,authority_state:"authoritative_verified",authority_receipt_ref:"fixture:quota"});
  const auth=identity.authenticatePassword({login:"researcher",password});
  const session=identity.issueSession(auth,{signingSecret:"fixture-only-signing-secret-at-least-32-chars",now:new Date(Date.now()-500)}).session;
  const req={subject,grant_id:grant.grant_id,scope:"home.research.pilot",question:"Synthetic research question",session_id:session.session_id,issued_at:session.issued_at,expires_at:session.expires_at};
  let reservations=0;const finalized=[];
  const admit=createAcademyExecutionAdmission({gate,assertSessionActive:async s=>identity.getSubject(s.subject)?.status==="active"&&identity.assertSessionActive({subject_ref:s.subject,session_id:s.session_id,issued_at:s.issued_at}).active===true,reserveLocal:async x=>{
   reservations++;
   identity.revokeSubjectSessions({subjectRef:subject});
   return {...x,reserved:true,local_only:true,isolated_data:true,reservation_id:"fixture:physical",finalize:async o=>finalized.push(o.state)};
  }});
  for(const invalid of [undefined,"invalid",new Date(Date.now()+60000).toISOString()])assert.equal((await admit({...req,issued_at:invalid})).approved,false);
  assert.equal(reservations,0);
  assert.equal((await admit(req)).approved,false);
  assert.deepEqual(finalized,["not_dispatched"]);
  assert.equal((await admit(req)).approved,false);
  assert.equal(reservations,1);
  const fresh=identity.issueSession(auth,{signingSecret:"fixture-only-signing-secret-at-least-32-chars",now:new Date(Date.now()+1000)}).session;
  // Confirm that the first denied request did not consume the single entitlement.
  const freshAdmit=createAcademyExecutionAdmission({gate,assertSessionActive:async s=>identity.assertSessionActive({subject_ref:s.subject,session_id:s.session_id,issued_at:s.issued_at}).active===true,reserveLocal:async x=>({...x,reserved:true,local_only:true,isolated_data:true,reservation_id:"fixture:second",finalize:async o=>finalized.push(o.state)})});
  // Wait until a session issued after the revocation cutoff is no longer future-dated.
  await new Promise(resolve=>setTimeout(resolve,1050));
  const accepted=await freshAdmit({...req,session_id:fresh.session_id,issued_at:fresh.issued_at,expires_at:fresh.expires_at});
  assert.equal(accepted.approved,true);
  assert.equal(await accepted.finish({state:"analysis_draft",receipt_ref:"sha256:"+"b".repeat(64)}),true);
  assert.deepEqual(finalized,["not_dispatched","completed"]);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
