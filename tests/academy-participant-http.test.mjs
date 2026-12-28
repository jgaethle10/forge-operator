import test from "node:test";
import assert from "node:assert/strict";
import {createAcademyParticipantHttp} from "../systemia/evercraft-home/academy-participant-http.mjs";
import {EvercraftIdentity} from "../systemia/identity/identity.mjs";
import {EvercraftPassport} from "../systemia/passport/passport.mjs";
import {verifyEvercraftSession} from "../systemia/evercraft-home/identity.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const secret="fixture-academy-session-secret-0123456789";
test("real Identity and Passport isolate pilot cookie and recheck revocation",async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"academy-http-"));
 try{
 const identity=new EvercraftIdentity({stateDir:path.join(dir,"identity")});
 const participant=identity.bootstrapOwner({subjectRef:"user:pilot-fixture",login:"pilot",displayName:"Synthetic pilot",password:"fixture password long enough 2026",authorityReceiptRef:"manual:test"});
 const passport=new EvercraftPassport({stateDir:path.join(dir,"passport")});
 passport.issueGrant({idempotency_key:"pilot-fixture",subject_ref:"user:pilot-fixture",issuer_ref:"evercraft:identity-authority",product:"evercraft-home",scopes:["home.research.pilot"],starts_at:new Date(Date.now()-1000).toISOString(),ends_at:new Date(Date.now()+3600000).toISOString(),max_delegation_depth:0,authority_state:"verified_identity_authority",authority_receipt_ref:participant.receipt.receipt_hash});
 let executions=0;
 const settings={identity,passport,signingKeys:{primary:secret},identitySecret:secret,identityKeyId:"primary",cookieBase:"/home",readBody:async req=>req.body,respond:(res,status,body)=>{res.status=status;res.body=body},research:async({session,request})=>{executions++;assert.equal(session.scope,"home.research.pilot");assert.equal(session.subject,"user:pilot-fixture");return {ok:true,state:"analysis_draft",output:request.question}}};
 let contributions=0;
 const contribution=async({session,request})=>{contributions++;assert.equal(session.scope,"home.contribution.submit");return {ok:true,state:"received_for_private_review",admitted:false}};
 const both=createAcademyParticipantHttp({...settings,enabled:true,contributionEnabled:true,contribute:contribution});
 const contributionOnly=createAcademyParticipantHttp({...settings,contributionEnabled:true,contribute:contribution});
 const disabled=createAcademyParticipantHttp(settings);
 const enabled=createAcademyParticipantHttp({...settings,enabled:true});
 async function call(route,{method="POST",cookie="",origin="https://fabric.systemiacommandcenters.com",body={},handler=enabled}={}){
  const res={writeHead(status,headers){this.status=status;this.headers=headers},end(text){this.body=JSON.parse(text)}};
  await handler({req:{method,headers:{origin,cookie,"content-type":"application/json"},body},res,url:{pathname:"/api/academy/"+route}});return res
 }
 assert.equal((await call("research",{handler:disabled})).status,503);
 assert.equal((await call("research")).status,401);
 assert.equal((await call("login",{origin:"https://example.org"})).status,403);
 const logged=await call("login",{body:{login:"pilot",password:"fixture password long enough 2026"}});
 assert.equal(logged.status,200);
 const cookie=logged.headers["set-cookie"].split(";")[0];
 assert.match(logged.headers["set-cookie"],/^evercraft_academy_session=.*Path=\/home\/api\/academy\/; HttpOnly; SameSite=Strict; Secure/);
 assert.equal((await call("research",{cookie:cookie.replace("evercraft_academy_session","evercraft_session")})).status,401);
 assert.equal((await call("session",{method:"GET",cookie})).status,200);
 const token=decodeURIComponent(cookie.slice(cookie.indexOf("=")+1));
 assert.throws(()=>verifyEvercraftSession(token,{primary:secret}),/session_signing_key_unknown/);
 const home=identity.issueSession(identity.authenticatePassword({login:"pilot",password:"fixture password long enough 2026"}),{signingSecret:secret,signingKeyId:"primary"});
 assert.equal((await call("session",{method:"GET",cookie:"evercraft_academy_session="+encodeURIComponent(home.token)})).status,401);
 assert.equal((await call("research",{cookie,body:{question:"Synthetic only",consent:true}})).status,200);
 assert.equal(executions,1);
 assert.equal((await call("contribution",{cookie})).status,503);
 assert.equal((await call("contribution",{cookie,handler:both})).status,401);
 assert.equal(contributions,0);
 passport.issueGrant({idempotency_key:"contribution-fixture",subject_ref:"user:pilot-fixture",issuer_ref:"evercraft:identity-authority",product:"evercraft-home",scopes:["home.contribution.submit"],starts_at:new Date(Date.now()-1000).toISOString(),ends_at:new Date(Date.now()+3600000).toISOString(),max_delegation_depth:0,authority_state:"verified_identity_authority",authority_receipt_ref:participant.receipt.receipt_hash});
 assert.deepEqual((await call("session",{method:"GET",cookie,handler:both})).body.scopes,["home.research.pilot","home.contribution.submit"]);
 assert.equal((await call("contribution",{cookie,handler:both,origin:"https://example.org"})).status,403);
 assert.equal((await call("contribution",{cookie,handler:both})).body.state,"received_for_private_review");
 assert.equal((await call("research",{cookie,handler:contributionOnly})).status,503);
 assert.equal((await call("login",{handler:contributionOnly,body:{login:"pilot",password:"fixture password long enough 2026"}})).status,200);
 assert.equal(contributions,1);
 assert.equal((await call("logout",{cookie})).status,200);
 assert.equal((await call("contribution",{cookie,handler:both})).status,401);
 assert.equal(contributions,1);
 assert.equal((await call("research",{cookie})).status,401);
 assert.equal(executions,1);
 assert.equal(passport.authorize({subject_ref:"user:pilot-fixture",product:"evercraft-home",scope:"home.read"}).decision,"deny");
 assert.equal(passport.authorize({subject_ref:"user:pilot-fixture",product:"evercraft-home",scope:"home.raven.execute"}).decision,"deny");
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
