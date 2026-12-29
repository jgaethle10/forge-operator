import test from "node:test";
import assert from "node:assert/strict";
import {parseInput,reportRows,renderPage,demoResearch,requestAllowed} from "./agency-console.mjs";
test("valid address",()=>assert.equal((()=>parseInput(new Map([["street","100 Synthetic Ave"],["city","Toppenish"]])).address.city==="Toppenish")(),true));
test("reject malformed street",()=>assert.equal((()=>{try{parseInput(new Map([["street","100 <script>"],["city","Toppenish"]]));return false}catch{return true}})(),true));
test("reject partial point",()=>assert.equal((()=>{try{parseInput(new Map([["street","100 Synthetic Ave"],["city","Toppenish"],["parcel","12345678901"]]));return false}catch{return true}})(),true));
test("accept bounded asserted point",()=>assert.equal((()=>parseInput(new Map(Object.entries({street:"100 Synthetic Ave",city:"Toppenish",parcel:"12345678901",latitude:"46.3",longitude:"-120.3",point_source:"synthetic:point",point_method:"building_rooftop"}))).point.parcel_number==="12345678901")(),true));
test("demo cannot fabricate arbitrary address",()=>assert.equal((()=>demoResearch({address:{street:"101 Synthetic Ave",city:"Toppenish"}}).identity.status==="not_found")(),true));
test("separate areas and unknown responding station",()=>assert.equal((()=>{const r=reportRows(demoResearch({address:{street:"100 Synthetic Ave",city:"Toppenish"}}));return r.find(x=>x.label==="Main floor square feet").value==="1200"&&r.find(x=>x.label==="Basement square feet").value==="600"&&r.find(x=>x.label==="Responding station and road mileage").value==="Not established"})(),true));
test("ambiguous characteristics never promoted",()=>assert.equal((()=>{const d=demoResearch({address:{street:"100 Synthetic Ave",city:"Toppenish"}});d.assessor.characteristics.status="multiple_records_review";return reportRows(d).find(x=>x.label==="Recorded construction year").value==="Not established"})(),true));
test("malicious evidence escaped",()=>assert.equal((()=>{const d=demoResearch({address:{street:"100 Synthetic Ave",city:"Toppenish"}});d.identity.parcel.SITUS_ADDR="<script>alert(1)</script>";return !renderPage({token:"x",report:d}).includes("<script>")&&renderPage({token:"x",report:d}).includes("&lt;script&gt;")})(),true));
test("reject cross-origin POST",()=>assert.equal((()=>!requestAllowed({host:"127.0.0.1:8787",origin:"https://example.com",method:"POST",port:8787}))(),true));
test("reject rebinding host",()=>assert.equal((()=>!requestAllowed({host:"example.com:8787",method:"GET",port:8787}))(),true));
test("allow local POST",()=>assert.equal((()=>requestAllowed({host:"127.0.0.1:8787",origin:"http://127.0.0.1:8787",method:"POST",port:8787}))(),true));
test("missing identity suppresses all property values",()=>assert.equal((()=>reportRows(demoResearch({address:{street:"99 Synthetic Ave",city:"Toppenish"}})).length===1)(),true));

import {createAgencyConsole} from "./agency-console.mjs";
import {once} from "node:events";
test("loopback HTTP demo renders and rejects bad requests",async()=>{
 const port=18787,host="127.0.0.1",url="http://"+host+":"+port;
 const server=createAgencyConsole({port,research:async()=>{throw Error("demo must not invoke live sources")}});
 server.listen(port,host);await once(server,"listening");
 try{
  const home=await fetch(url);assert.equal(home.status,200);assert.equal(home.headers.get("cache-control"),"no-store");
  const html=await home.text(),token=html.match(/name="token" value="([a-f0-9]{64})"/)?.[1];assert.ok(token);
  const form=new URLSearchParams({token,street:"100 Synthetic Ave",city:"Toppenish"});
  const send=(body,origin=url)=>fetch(url+"/research",{method:"POST",headers:{origin},body});
  const result=await send(form);assert.equal(result.status,200);const report=await result.text();assert.match(report,/Property evidence worksheet/);assert.match(report,/1972/);assert.match(report,/synthetic:demo/);assert.match(report,/Not established/);assert.match(report,/Which system are you quoting in/);assert.match(report,/dossier-data/);assert.match(report,/quote-ui.mjs/);const ui=await fetch(url+"/quote-ui.mjs");assert.equal(ui.status,200);assert.match(await ui.text(),/projectQuote/);const engine=await fetch(url+"/quote-workflow.mjs");assert.equal(engine.status,200);assert.match(await engine.text(),/makeDossier/);assert.equal((await fetch(url+"/README.md")).status,404);
  assert.equal((await send(form,"https://example.invalid")).status,403);
  form.set("token","wrong");assert.equal((await send(form)).status,403);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test("local console renders existing bilingual drafts without contacting sources or recipients",async()=>{
 const port=18788,host="127.0.0.1",url="http://"+host+":"+port;
 let liveCalls=0;
 const server=createAgencyConsole({port,live:true,research:async()=>{liveCalls++;throw Error("must not research")}});
 server.listen(port,host);await once(server,"listening");
 try{
  const home=await fetch(url);const html=await home.text(),token=html.match(/name="token" value="([a-f0-9]{64})"/)?.[1];assert.ok(token);
  assert.match(html,/Agency correspondence/);
  const post=(values,origin=url)=>fetch(url+"/contact-draft",{method:"POST",headers:{origin},body:new URLSearchParams(values)});
  const base={token,scenario:"renewal_documents",language:"both",channel:"email"};
  const ok=await post(base);assert.equal(ok.status,200);assert.equal(ok.headers.get("cache-control"),"no-store");
  const body=await ok.text();assert.match(body,/Hello, we would like to review your insurance renewal/);assert.match(body,/Hola, nos gustaría revisar la renovación/);
  assert.match(body,/agency approved cc and recipient review/);assert.match(body,/No message has been sent/);
  assert.doesNotMatch(body,/mailto:/);
  const spanish=await post({...base,language:"es",channel:"sms"});assert.equal(spanish.status,200);const es=await spanish.text();
  assert.match(es,/Hola, nos gustaría/);assert.doesNotMatch(es,/Hello, we would like/);assert.doesNotMatch(es,/agency approved cc and recipient review/);
  assert.equal((await post(base,"https://example.invalid")).status,403);
  assert.equal((await post({...base,token:"wrong"})).status,403);
  for(const extra of [{recipient:"synthetic@example.invalid"},{customer_name:"synthetic"},{send_authorized:"true"},{scenario:"bind_coverage"},{language:"other"}]){
   const bad=await post({...base,...extra});assert.equal(bad.status,400);assert.doesNotMatch(await bad.text(),/synthetic@example.invalid/);
  }
  const duplicate=new URLSearchParams(base);duplicate.append("scenario","billing_review");
  const denied=await fetch(url+"/contact-draft",{method:"POST",headers:{origin:url},body:duplicate});assert.equal(denied.status,400);
  assert.equal(liveCalls,0);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test("existing local console reviews an opaque task snapshot with priority and note filters",async()=>{
 const port=18789,host="127.0.0.1",url="http://"+host+":"+port;
 let liveCalls=0;const server=createAgencyConsole({port,live:true,research:async()=>{liveCalls++;throw Error("no property calls")}});
 server.listen(port,host);await once(server,"listening");
 const tenant="fixture_tenant",as_of="2026-12-24T18:00:00Z";
 const request=(task_id,kind)=>({schema:"evercraft.insurance.task.v1",task_id,tenant_ref:tenant,private_context_ref:"fixture_private_context",kind});
 const snapshot={tenant_ref:tenant,as_of,items:[
  {request:request("fixture_quote_01","quote_preparation")},
  {request:request("fixture_cancel_01","cancellation_review"),due_at:"2026-12-24T17:00:00Z"},
  {request:request("fixture_contact_01","correspondence_draft"),prepared_ref:"fixture_prepared_01",authorization_ref:"fixture_authority_01",action_ref:"fixture_action_01",action_at:"2026-12-24T16:00:00Z"}
 ]};
 try{
  const html=await (await fetch(url)).text(),token=html.match(/name="token" value="([a-f0-9]{64})"/)?.[1];assert.ok(token);assert.match(html,/Daily agency work queue/);
  const base={token,snapshot:JSON.stringify(snapshot),filter:"all"};
  const post=(values,origin=url)=>fetch(url+"/queue-review",{method:"POST",headers:{origin},body:new URLSearchParams(values)});
  const result=await post(base);assert.equal(result.status,200);assert.equal(result.headers.get("cache-control"),"no-store");
  const text=await result.text();assert.match(text,/Showing 3 of 3 tasks/);
  assert.ok(text.indexOf("fixture_cancel_01")<text.indexOf("fixture_contact_01")&&text.indexOf("fixture_contact_01")<text.indexOf("fixture_quote_01"));
  assert.match(text,/review actual contact and prepare note/);assert.match(text,/Receipt authenticity and snapshot completeness are not verified/);
  for(const privateValue of [tenant,"fixture_private_context","fixture_prepared_01","fixture_authority_01","fixture_action_01"])assert.ok(!text.includes(privateValue));
  const filtered=await post({...base,filter:"account_note_required"});assert.equal(filtered.status,200);const filteredText=await filtered.text();
  assert.match(filteredText,/Showing 1 of 3 tasks/);assert.match(filteredText,/fixture_contact_01/);assert.doesNotMatch(filteredText,/fixture_quote_01|fixture_cancel_01/);
  const urgent=await post({...base,filter:"urgent"});assert.equal(urgent.status,200);assert.match(await urgent.text(),/Showing 2 of 3 tasks/);
  for(const bad of [{...snapshot,unknown:"synthetic-private-text"},{...snapshot,items:[...snapshot.items,{request:{...request("fixture_other_01","billing_review"),tenant_ref:"other_tenant"}}]},{...snapshot,items:[{...snapshot.items[0],customer_name:"synthetic-private-text"}]}]){
   const denied=await post({...base,snapshot:JSON.stringify(bad)});assert.equal(denied.status,400);assert.doesNotMatch(await denied.text(),/synthetic-private-text|other_tenant/);
  }
  assert.equal((await post({...base,filter:"invalid"})).status,400);
  assert.equal((await post({...base,token:"wrong"})).status,403);
  assert.equal((await post(base,"https://example.invalid")).status,403);
  assert.equal(liveCalls,0);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test("selected task HTTP handoff recomputes fresh queue and exposes only review metadata",async()=>{
 const port=18790,host="127.0.0.1",url="http://"+host+":"+port;
 let calls=0;const server=createAgencyConsole({port,live:true,research:async()=>{calls++;throw Error("unexpected lookup")}});
 server.listen(port,host);await once(server,"listening");
 const tenant="fixture_tenant",as_of=new Date(Date.now()-1000).toISOString();
 const request=(task_id,kind)=>({schema:"evercraft.insurance.task.v1",task_id,tenant_ref:tenant,private_context_ref:"fixture_private_context",kind});
 const snapshot={tenant_ref:tenant,as_of,items:[
  {request:request("fixture_renewal_01","renewal_review")},
  {request:request("fixture_prepared_02","quote_preparation"),prepared_ref:"fixture_prepared_ref"},
  {request:request("fixture_note_01","account_note_draft")}
 ]};
 try{
  const home=await (await fetch(url)).text(),token=home.match(/name="token" value="([a-f0-9]{64})"/)?.[1];assert.ok(token);assert.match(home,/Prepare selected task plan/);
  const base={token,snapshot:JSON.stringify(snapshot),task_id:"fixture_renewal_01"};
  const post=(values,origin=url)=>fetch(url+"/task-plan",{method:"POST",headers:{origin},body:new URLSearchParams(values)});
  const result=await post(base);assert.equal(result.status,200);const text=await result.text();
  assert.match(text,/review only control plane plan/);assert.match(text,/No execution authority or worker dispatch/);
  assert.doesNotMatch(text,/fixture_private_context|fixture_tenant|fixture_prepared_ref|insurance-[a-f0-9]{64}/);
  for(const task_id of ["fixture_prepared_02","fixture_note_01"]){
   const held=await post({...base,task_id});assert.equal(held.status,200);assert.match(await held.text(),/reconcile before planning/);
  }
  for(const values of [{...base,task_id:"fixture_missing_01"},{...base,send_authorized:"true"},{...base,snapshot:JSON.stringify({...snapshot,as_of:new Date(Date.now()-3600000).toISOString()})},{...base,snapshot:JSON.stringify({...snapshot,as_of:new Date(Date.now()+3600000).toISOString()})}]){
   const denied=await post(values);assert.equal(denied.status,400);assert.doesNotMatch(await denied.text(),/fixture_private_context|fixture_tenant/);
  }
  assert.equal((await post({...base,token:"wrong"})).status,403);
  assert.equal((await post(base,"https://example.invalid")).status,403);assert.equal(calls,0);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test("containment: rejected requests expose neither token nor private marker and never reach live research",async()=>{
 const port=18791,host="127.0.0.1",url="http://"+host+":"+port;
 const calls=[];const server=createAgencyConsole({port,live:true,research:async input=>{calls.push(input);return demoResearch({address:{street:"100 Synthetic Ave",city:"Toppenish"}})}});
 server.listen(port,host);await once(server,"listening");
 try{
  const home=await fetch(url),html=await home.text(),token=html.match(/name="token" value="([a-f0-9]{64})"/)?.[1];assert.ok(token);
  assert.equal(home.headers.get("cross-origin-resource-policy"),"same-origin");
  assert.match(home.headers.get("content-security-policy"),/connect-src 'none'/);
  const marker="fixture_private_marker_7dd4";
  const base={token,street:"21 W 1st Ave",city:"Toppenish"};
  const post=(fields,origin=url)=>fetch(url+"/research",{method:"POST",headers:{origin},body:new URLSearchParams(fields)});
  const held=async(response,status)=>{assert.equal(response.status,status);const body=await response.text();assert.ok(!body.includes(token));assert.ok(!body.includes(marker));assert.doesNotMatch(body,/<form|dossier-data/);assert.equal(response.headers.get("cache-control"),"no-store");};
  await held(await post(base,"https://example.invalid"),403);
  await held(await post({...base,token:"wrong"}),403);
  await held(await post({...base,customer_name:marker}),400);
  const duplicate=new URLSearchParams(base);duplicate.append("street","100 Synthetic Ave");await held(await post(duplicate),400);
  await held(await post({...base,street:"999 Fictional Test Lane"}),400);
  await held(await post({...base,parcel:"12345678901",latitude:"46.3",longitude:"-120.3",point_source:marker,point_method:"building_rooftop"}),400);
  await held(await fetch(url+"/unlisted"),404);
  await held(await fetch(url+"/research",{method:"POST",headers:{origin:url,"content-type":"application/json"},body:JSON.stringify({token,marker})}),415);
  assert.equal(calls.length,0);
  // Even an allowlisted civic lookup must not display a mismatched parcel.
  await held(await post(base),400);
  assert.deepEqual(calls,[{address:{street:"21 W 1st Ave",city:"Toppenish"}}]);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
test("containment: fixed civic request canonicalized and matching synthetic response rendered",async()=>{
 const port=18792,host="127.0.0.1",url="http://"+host+":"+port,calls=[];
 const server=createAgencyConsole({port,live:true,research:async input=>{
  calls.push(input);const report=demoResearch({address:{street:"100 Synthetic Ave",city:"Toppenish"}});
  report.identity.parcel.SITUS_ADDR=input.address.street;report.identity.parcel.SITUS_CITY=input.address.city;return report;
 }});
 server.listen(port,host);await once(server,"listening");
 try{
  const html=await(await fetch(url)).text(),token=html.match(/name="token" value="([a-f0-9]{64})"/)?.[1];
  const result=await fetch(url+"/research",{method:"POST",headers:{origin:url},body:new URLSearchParams({token,street:"21  w 1st ave",city:"toppenish"})});
  assert.equal(result.status,200);assert.match(await result.text(),/Property evidence worksheet/);
  assert.deepEqual(calls,[{address:{street:"21 W 1st Ave",city:"Toppenish"}}]);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test("civic identity holds distinguish unavailable, empty, ambiguous and incomplete responses without disclosing source contents",async()=>{
 const port=18793,host="127.0.0.1",url="http://"+host+":"+port;
 const marker="synthetic_private_source_marker",cases=[
  ["source_response_unavailable_or_unreadable",502,/response unavailable or unreadable/],
  ["not_found",400,/returned no matching record/],
  ["ambiguous",400,/Multiple parcel records matched/],
  ["invalid_or_incomplete",502,/response was incomplete or invalid/],
  ["identity_mismatch",400,/identity could not be established/],
  [marker,400,/identity could not be established/]
 ];
 let current,calls=0;
 const server=createAgencyConsole({port,live:true,research:async()=>{
  calls++;return {schema:"evercraft.insurance.yakima-research.v1",retrieved_at:"2026-12-22T00:00:00Z",identity:{status:current,source_ref:marker,parcel:null},blockers:[marker]};
 }});
 server.listen(port,host);await once(server,"listening");
 try{
  const html=await(await fetch(url)).text(),token=html.match(/name="token" value="([a-f0-9]{64})"/)?.[1];assert.ok(token);
  for(const [state,status,pattern] of cases){
   current=state;
   const response=await fetch(url+"/research",{method:"POST",headers:{origin:url},body:new URLSearchParams({token,street:"21 W 1st Ave",city:"Toppenish"})});
   assert.equal(response.status,status);assert.equal(response.headers.get("cache-control"),"no-store");
   assert.match(response.headers.get("content-type"),/^text\/plain/);
   const body=await response.text();assert.match(body,pattern);
   assert.ok(!body.includes(token)&&!body.includes(marker));assert.doesNotMatch(body,/<form|dossier-data/);
  }
  assert.equal(calls,cases.length);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
