import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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
  const req={subject,grant_id:grant.grant_id,scope:"home.research.pilot",question:"Synthetic research question",session_id:"fixture:session",expires_at:ends_at};
  const result=await admit(req);assert.equal(result.approved,true);
  assert.equal(await result.finish({state:"analysis_draft",receipt_ref:"sha256:"+"a".repeat(64)}),true);
  assert.equal((await admit(req)).approved,false);assert.deepEqual(outcomes,["completed","not_dispatched"]);
  active=false;assert.equal((await admit(req)).approved,false);assert.equal(outcomes.length,2);
 }finally{fs.rmSync(root,{recursive:true,force:true})}
});
