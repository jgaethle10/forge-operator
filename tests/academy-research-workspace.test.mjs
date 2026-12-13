import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {serveAcademyResearchWorkspace} from "../systemia/evercraft-home/academy-research-workspace.mjs";
import {createAcademyParticipantHttp} from "../systemia/evercraft-home/academy-participant-http.mjs";
function response(){return {writeHead(status,headers){this.status=status;this.headers=headers},end(body){this.body=body}}}
test("disabled workspace has no credential form or active script; enabled page is no-store nonce protected",async()=>{
 const off=response();serveAcademyResearchWorkspace(off);assert.equal(off.status,503);assert.doesNotMatch(off.body,/<script|type="password"/);
 const on=response();serveAcademyResearchWorkspace(on,{enabled:true});assert.equal(on.status,200);assert.equal(on.headers["cache-control"],"no-store");
 const nonce=on.body.match(/<script nonce="([^"]+)">/)[1];assert.ok(on.headers["content-security-policy"].includes("'nonce-"+nonce+"'"));
 const head=response();serveAcademyResearchWorkspace(head,{enabled:true,head:true});assert.equal(head.body,undefined);
 const handler=createAcademyParticipantHttp({respond:(res,status)=>res.writeHead(status,{})});
 for(const method of ["GET","HEAD","POST"]){const res=response();assert.equal(await handler({req:{method,headers:{}},res,url:{pathname:"/api/academy/workspace"}}),true);assert.equal(res.status,method==="POST"?405:503)}
});
test("research view checks scope, requests consent, renders text and discards late response after logout",async()=>{
 const res=response();serveAcademyResearchWorkspace(res,{enabled:true});
 const source=res.body.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)[1];
 const el=new Map(),events={},calls=[];
 const get=id=>{if(!el.has(id))el.set(id,{value:"",checked:false,hidden:true,disabled:false,textContent:""});return el.get(id)};
 let logged=false,release=null,hold=false;
 const answer={ok:true,state:"analysis_draft",output:"<img src=x onerror=alert(1)>",receipt_ref:"sha256:"+"a".repeat(64),independently_verified:false,external_actions_authorized:false};
 const reply=(status,b)=>({status,json:async()=>b});
 const fetch=async(url,opts)=>{
  assert.equal(url.origin,"https://fabric.systemiacommandcenters.com");assert.equal(opts.redirect,"error");
  const route=url.pathname.split("/").pop();calls.push({route,opts});
  if(route==="session")return logged?reply(200,{ok:true,scopes:["home.research.pilot"]}):reply(401,{});
  if(route==="login"){logged=true;return reply(200,{ok:true})}
  if(route==="logout"){logged=false;return reply(200,{state:"signed_out"})}
  if(route==="research"){assert.deepEqual(JSON.parse(opts.body),{question:"What would test this hypothesis?",consent:true});if(hold)return new Promise(resolve=>{release=()=>resolve(reply(200,answer))});return reply(200,answer)}
  throw Error("unexpected route");
 };
 vm.runInNewContext(source,{document:{getElementById:get},location:{href:"https://fabric.systemiacommandcenters.com/home/api/academy/workspace"},URL,fetch,addEventListener:(k,v)=>{events[k]=v}});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(get("login-panel").hidden,false);
 get("login").value="researcher";get("password").value="fixture password";await get("sign-in").onclick();
 assert.equal(get("password").value,"");assert.equal(get("research-panel").hidden,false);
 get("question").value="What would test this hypothesis?";get("question").oninput();assert.equal(get("ask").disabled,true);
 get("consent").checked=true;get("consent").onchange();assert.equal(get("ask").disabled,false);
 await get("ask").onclick();assert.equal(get("answer").textContent,answer.output);assert.equal(get("result").hidden,false);assert.equal(get("consent").checked,false);
 hold=true;get("consent").checked=true;get("consent").onchange();const pending=get("ask").onclick();await new Promise(resolve=>setImmediate(resolve));
 await get("sign-out").onclick();release();await pending;
 assert.equal(get("answer").textContent,"");assert.equal(get("question").value,"");assert.equal(get("research-panel").hidden,true);
 assert.deepEqual(calls.map(x=>x.route),["session","login","session","research","research","logout"]);
 events.pagehide();assert.equal(get("login").value,"");
});
