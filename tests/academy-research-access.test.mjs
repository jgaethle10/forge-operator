import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {EvercraftIdentity} from "../systemia/identity/identity.mjs";
import {EvercraftExecutionGate} from "../systemia/execution-gate/gate.mjs";
import {createAcademyResearchAccess} from "../systemia/evercraft-home/academy-research-access.mjs";
import {createAcademyExecutionAdmission} from "../systemia/evercraft-home/academy-execution-admission.mjs";
test("one operator-approved research entitlement per independent enrolled identity, no wider authority",async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"academy-access-"));
 try{
  const identity=new EvercraftIdentity({stateDir:path.join(root,"identity")});
  const owner="user:owner",password="synthetic test password 2026",approval="sha256:"+"c".repeat(64);
  identity.bootstrapOwner({subjectRef:owner,login:"owner",displayName:"Owner",password,authorityReceiptRef:"fixture:owner"});
  const participant=identity.provisionAcademyParticipant({ownerSubjectRef:owner,login:"researcher",displayName:"Synthetic researcher",password,
    authorityReceiptRef:"sha256:"+"a".repeat(64),consentReceiptRef:"sha256:"+"b".repeat(64),
    verifyEnrollment:x=>({...x,approved:true,adult_eligibility_verified:true,expires_at:new Date(Date.now()+60000).toISOString()})}).subject.subject_ref;
  const routeLedgerPath=path.join(root,"routes.json");
  fs.writeFileSync(routeLedgerPath,JSON.stringify({schema:"evercraft.direct-door-readiness.v1",products:[{slug:"academy-research",preferred_route:{registered_dispatcher:"academy-research"},direct_callable:false}]}));
  const gate=new EvercraftExecutionGate({stateDir:path.join(root,"gate"),passportStateDir:path.join(root,"passport"),meterStateDir:path.join(root,"meter"),routeLedgerPath});
  let approved=false;
  const activate=createAcademyResearchAccess({identity,gate,verifyAccessApproval:x=>({...x,approved,adult_eligibility_verified:true,expires_at:new Date(Date.now()+60000).toISOString()})});
  const req={ownerSubjectRef:owner,subjectRef:participant,approvalReceiptRef:approval,requestLimit:1,
    startsAt:new Date(Date.now()-1000).toISOString(),endsAt:new Date(Date.now()+3600000).toISOString()};
  const check=scope=>gate.passport.authorize({subject_ref:participant,product:"evercraft-home",scope}).decision;
  assert.throws(()=>activate(req),/approval_denied/);
  assert.equal(check("home.research.pilot"),"deny");
  assert.equal(gate.meter.quoteAuthorization({subject_ref:participant,product:"evercraft-home",metric:"academy_research_requests",quantity:1}).state,"insufficient_entitlement");
  approved=true;
  assert.throws(()=>activate({...req,requestLimit:11}),/terms_invalid/);
  assert.throws(()=>activate({...req,endsAt:new Date(Date.now()+8*86400000).toISOString()}),/window_invalid/);
  assert.throws(()=>activate({...req,subjectRef:owner}),/enrolled_participant_required/);
  const first=activate(req),again=activate(req);
  assert.equal(first.grant_id,again.grant_id);assert.equal(first.entitlement_id,again.entitlement_id);
  assert.equal(first.available_requests,1);assert.equal(first.physical_compute_reserved,false);
  assert.equal(first.payment_verified,false);assert.equal(first.external_spend_authorized,false);
  assert.throws(()=>activate({...req,requestLimit:2}),/entitlement_idempotency_conflict/);
  assert.throws(()=>activate({...req,approvalReceiptRef:"sha256:"+"d".repeat(64)}),/entitlement_idempotency_conflict/);
  for(const scope of ["home.read","home.raven.execute","home.contribution.submit","home.*"])assert.equal(check(scope),"deny");
  assert.equal(check("home.research.pilot"),"allow");
  const auth=identity.authenticatePassword({login:"researcher",password});
  const session=identity.issueSession(auth,{signingSecret:"fixture-only-signing-secret-at-least-32-characters"}).session;
  const admit=createAcademyExecutionAdmission({gate,assertSessionActive:async s=>identity.assertSessionActive({subject_ref:s.subject,session_id:s.session_id,issued_at:s.issued_at}).active===true,
    reserveLocal:async x=>({...x,reserved:true,local_only:true,isolated_data:true,reservation_id:"fixture:physical",finalize:async()=>{}})});
  const request={subject:participant,grant_id:first.grant_id,scope:"home.research.pilot",question:"Synthetic research question",session_id:session.session_id,issued_at:session.issued_at,expires_at:session.expires_at};
  const permit=await admit(request);assert.equal(permit.approved,true);
  assert.equal(await permit.finish({state:"analysis_draft",receipt_ref:"sha256:"+"f".repeat(64)}),true);
  assert.equal(activate(req).available_requests,0);
  assert.equal((await admit(request)).approved,false);
  gate.passport.revokeGrant({idempotency_key:"fixture:revoke",grant_id:first.grant_id,actor_ref:owner,authority_state:"manual_authorized",authority_receipt_ref:"fixture:revocation"});
  assert.equal(check("home.research.pilot"),"deny");
  assert.throws(()=>activate(req),/access_not_active/);
  assert.equal((await admit(request)).approved,false);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
