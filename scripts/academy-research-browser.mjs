// CI-only HTTPS ingress fixture. Real Home, Identity, Passport, Meter, Gate,
// Raven and inference-gateway code; synthetic allocation evidence and model output.
// Never run against production or use real participant data.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import https from "node:https";
import http from "node:http";
import {execFileSync} from "node:child_process";
import {chromium,webkit} from "playwright";
import {EvercraftIdentity} from "../systemia/identity/identity.mjs";
import {EvercraftExecutionGate} from "../systemia/execution-gate/gate.mjs";
import {createAcademyResearchAccess} from "../systemia/evercraft-home/academy-research-access.mjs";
import {createAcademyLocalResearchSlot} from "../systemia/evercraft-home/academy-local-research-slot.mjs";
import {startEvercraftHomeServer} from "../systemia/evercraft-home/server.mjs";
import {startRavenPrivateRuntime} from "../systemia/raven/private-runtime.mjs";
import {startRavenInferenceGateway} from "../systemia/raven/inference-gateway.mjs";
import {createHttpInferenceAdapter,createRavenTeamReviewExecutor} from "../systemia/raven/team-review-runtime.mjs";
const root=fs.mkdtempSync(path.join(os.tmpdir(),"academy-browser-"));
const out="artifacts/academy-research-browser";fs.mkdirSync(out,{recursive:true});
const closes=[],results=[];
const hash=c=>"sha256:"+c.repeat(64);
const token="synthetic-raven-control-token-for-ci-only-0123456789",gatewayToken="synthetic-gateway-token-for-ci-only-0123456789";
const password="synthetic participant password only";
const question="What evidence could distinguish two competing hypotheses?";
const output="Synthetic analysis: compare predictions and record uncertainty. <img src=x onerror=alert(1)>";
let providerCalls=0,allocationApproved=false;const roles=new Map();
const expectedRoles=["Question & scope","Hypotheses","Methods","Evidence","Uncertainty","Critical review","synthesis"];
try{
 const dirs=Object.fromEntries(["identity","passport","gate","meter","receipts","slot","raven"].map(k=>{const d=path.join(root,k);fs.mkdirSync(d,{mode:0o700});return [k,d]}));
 const identity=new EvercraftIdentity({stateDir:dirs.identity});
 const owner="user:owner";
 identity.bootstrapOwner({subjectRef:owner,login:"owner",displayName:"Synthetic owner",password,authorityReceiptRef:"fixture:owner"});
 const subject=identity.provisionAcademyParticipant({ownerSubjectRef:owner,login:"researcher",displayName:"Synthetic researcher",password,authorityReceiptRef:hash("a"),consentReceiptRef:hash("b"),verifyEnrollment:x=>({...x,approved:true,adult_eligibility_verified:true,expires_at:new Date(Date.now()+600000).toISOString()})}).subject.subject_ref;
 const routeLedgerPath=path.join(root,"routes.json");
 fs.writeFileSync(routeLedgerPath,JSON.stringify({schema:"evercraft.direct-door-readiness.v1",products:[{slug:"academy-research",preferred_route:{registered_dispatcher:"academy-research"},direct_callable:false}]}),{mode:0o600});
 const gate=new EvercraftExecutionGate({stateDir:dirs.gate,passportStateDir:dirs.passport,meterStateDir:dirs.meter,routeLedgerPath});
 const access=createAcademyResearchAccess({identity,gate,verifyAccessApproval:x=>({...x,approved:true,adult_eligibility_verified:true,expires_at:new Date(Date.now()+600000).toISOString()})})({ownerSubjectRef:owner,subjectRef:subject,approvalReceiptRef:hash("c"),startsAt:new Date(Date.now()-1000).toISOString(),endsAt:new Date(Date.now()+3600000).toISOString(),requestLimit:3});
 const gw=await startRavenInferenceGateway({host:"127.0.0.1",port:4322,controlToken:gatewayToken,provider:"ollama",model:"synthetic-ci-model",fetchImpl:async(url,opts)=>{
  assert.equal(url,"http://127.0.0.1:11434/api/generate");assert.equal(opts.redirect,"error");
  const b=JSON.parse(opts.body);assert.equal(b.model,"synthetic-ci-model");assert.equal(b.stream,false);
  assert.ok(b.prompt.includes(question));providerCalls++;
  // The inference engine normalizes control characters, including newlines.
  const role=b.prompt.startsWith("SYSTEMIA-ADMITTED LOCAL RESEARCH SYNTHESIS")?"synthesis":expectedRoles.slice(0,-1).find(label=>b.prompt.includes("ROLE: "+label+" "));
  assert.ok(role,"expected an exact research role label");roles.set(role,(roles.get(role)||0)+1);
  return {ok:true,json:async()=>({response:output,done:true,done_reason:"stop",model:"synthetic-ci-model"})};
 }});closes.push(()=>gw.close());
 const raven=await startRavenPrivateRuntime({host:"127.0.0.1",port:4321,stateDir:dirs.raven,controlToken:token,teamReviewExecutor:createRavenTeamReviewExecutor({inferenceAdapter:createHttpInferenceAdapter({origin:gw.url,token:gatewayToken})})});closes.push(()=>raven.close());
 const tokenFile=path.join(root,"bridge-token");fs.writeFileSync(tokenFile,token,{mode:0o600});
 const reserveLocal=createAcademyLocalResearchSlot({stateDir:dirs.slot,repoRoot:process.cwd(),verifyResidentAllocation:async x=>({...x,approved:allocationApproved,owned_allocation_active:true,local_only:true,isolated_data:true,resource_limits_enforced:true,allocation_receipt_ref:hash("d"),expires_at:new Date(Date.now()+60000).toISOString()})});
 const home=await startEvercraftHomeServer({host:"127.0.0.1",port:0,authMode:"passport",identitySecret:"fixture-signing-secret-at-least-32-characters",identityStateDir:dirs.identity,passportStateDir:dirs.passport,ownerSubjectRef:owner,cookieSecure:true,cookiePath:"/home",serviceOrigins:{RAVEN_NEXUS_WORK_URL:raven.url,RAVEN_NEXUS_WORK_TOKEN_FILE:tokenFile},academyResearchConfig:{gateStateDir:dirs.gate,meterStateDir:dirs.meter,receiptDir:dirs.receipts,routeLedgerPath,reserveLocal}});closes.push(()=>home.close());
 // Translate only this isolated fixture's HTTPS origin to the configured
 // production origin for same-origin checks. This does not prove public ingress.
 const key=path.join(root,"key.pem"),cert=path.join(root,"cert.pem");
 execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-keyout",key,"-out",cert,"-days","1","-subj","/CN=127.0.0.1"],{stdio:"ignore"});
 let origin;
 const proxy=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},(req,res)=>{
  if(!req.url.startsWith("/home/api/academy/")){res.writeHead(404);res.end();return}
  const headers={...req.headers,host:new URL(home.url).host};
  if(req.method==="POST"){
   if(headers.origin!==origin){res.writeHead(403);res.end();return}
   headers.origin="https://fabric.systemiacommandcenters.com";
  }
  const upstream=http.request(home.url+req.url.slice(5),{method:req.method,headers},reply=>{
   res.writeHead(reply.statusCode,reply.headers);reply.pipe(res);
  });
  upstream.on("error",()=>{if(!res.headersSent)res.writeHead(502);res.end()});req.pipe(upstream);
 });
 await new Promise((resolve,reject)=>{proxy.once("error",reject);proxy.listen(0,"127.0.0.1",resolve)});
 closes.push(()=>new Promise(resolve=>proxy.close(resolve)));
 origin="https://127.0.0.1:"+proxy.address().port;
 for(const [name,engine,viewport] of [["desktop",chromium,{width:1440,height:900}],["phone",webkit,{width:390,height:844}],["narrow",webkit,{width:320,height:720}]]){
  const browser=await engine.launch({headless:true});
  try{
   const context=await browser.newContext({viewport,isMobile:name!=="desktop",hasTouch:name!=="desktop",ignoreHTTPSErrors:true});
   const outside=[],errors=[];
   await context.route("**/*",route=>{if(new URL(route.request().url()).origin===origin)return route.continue();outside.push(route.request().url());return route.abort()});
   const page=await context.newPage();page.on("pageerror",e=>errors.push(e.message));
   const response=await page.goto(origin+"/home/api/academy/workspace");assert.equal(response.status(),200);
   assert.equal(response.headers()["cache-control"],"no-store");
   await page.locator("#login-panel").waitFor({state:"visible"});
   await page.locator("#login").fill("researcher");await page.locator("#password").fill(password);
   await page.locator("#sign-in").click();await page.locator("#research-panel").waitFor({state:"visible"});
   assert.equal(await page.locator("#password").inputValue(),"");
   const cookies=await context.cookies();const session=cookies.find(c=>c.name==="evercraft_academy_session");
   assert.equal(session.httpOnly,true);assert.equal(session.secure,true);assert.equal(session.sameSite,"Strict");assert.equal(session.path,"/home/api/academy/");
   await page.locator("#question").fill(question);assert.equal(await page.locator("#ask").isDisabled(),true);
   const before=gate.meter.getEntitlementState(access.entitlement_id).available,prior=providerCalls;
   allocationApproved=false;
   await page.locator("#consent").check();await page.locator("#ask").click();
   await page.waitForFunction(()=>document.querySelector("#status").textContent.includes("No verified research response"));
   assert.equal(providerCalls,prior);assert.equal(gate.meter.getEntitlementState(access.entitlement_id).available,before);
   assert.equal(await page.locator("#question").inputValue(),question);
   allocationApproved=true;
   await page.locator("#consent").check();await page.locator("#ask").click();
   await page.locator("#result").waitFor({state:"visible",timeout:30000});
   assert.match(await page.locator("#answer").textContent(),/Synthetic analysis/);
   assert.equal(await page.locator("#answer img").count(),0);
   assert.match(await page.locator("#receipt").textContent(),/sha256:[a-f0-9]{64}/);
   assert.equal(providerCalls-prior,7);assert.equal(gate.meter.getEntitlementState(access.entitlement_id).available,before-1);
   assert.equal(await page.locator("#consent").isChecked(),false);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
   assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
   await page.screenshot({path:out+"/"+name+"-synthetic-answer.png",fullPage:true});
   await page.locator("#sign-out").click();await page.locator("#login-panel").waitFor({state:"visible"});
   assert.equal(await page.locator("#question").inputValue(),"");assert.equal(await page.locator("#answer").textContent(),"");
   const check=await context.request.get(origin+"/home/api/academy/session");assert.equal(check.status(),401);
   assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
   results.push({viewport:name,passed:true,provider_calls:7,synthetic_model:true,synthetic_allocation:true,external_requests:0});
  }finally{await browser.close()}
 }
 assert.equal(providerCalls,21);assert.equal(roles.size,7);
 for(const role of expectedRoles)assert.equal(roles.get(role),3,"expected exactly one "+role+" call per viewport");
 assert.equal(gate.meter.getEntitlementState(access.entitlement_id).available,0);
 assert.equal(fs.readdirSync(path.join(dirs.slot,"history")).length,3);
 assert.equal(fs.existsSync(path.join(dirs.slot,"active")),false);
 fs.writeFileSync(out+"/receipt.json",JSON.stringify({state:"passed",results,real_browser:true,real_home_gate_and_raven:true,physical_allocation_verified:false,real_model_inference:false,public_ingress_verified:false,production_changed:false},null,2));
 console.log(JSON.stringify({state:"passed",viewports:results.length,synthetic_provider_calls:providerCalls}));
}finally{
 for(const close of closes.reverse())await close();
 fs.rmSync(root,{recursive:true,force:true});
}
