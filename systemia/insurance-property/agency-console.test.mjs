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
