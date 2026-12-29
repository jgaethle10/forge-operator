// Isolated source-only HTTP/browser acceptance. This is NOT a Fabric/public deployment.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {chromium,webkit} from 'playwright';
import {startFabricLocalRuntime} from '../systemia/mcp/fabric-local-runtime.mjs';

const root=resolve('public'), base='/apps/evercraft-academy/';
const catalog=JSON.parse(await readFile(resolve(root,'apps/evercraft-academy/learning-catalog.json'),'utf8'));
const pathFor=href=>new URL(href,'http://local.invalid'+base).pathname;
const allowed=new Set([base+'learning.html',base+'library.html',...catalog.entries.map(e=>pathFor(e.href))]);
const out='artifacts/academy-browser/shared-learning';
await mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{
 const pathname=new URL(req.url,'http://local.invalid').pathname;
 if(!['GET','HEAD'].includes(req.method)||!allowed.has(pathname)){res.writeHead(404);return res.end()}
 try{
  const file=resolve(root,'.'+pathname);
  assert.ok(file.startsWith(root+'/'));
  const bytes=await readFile(file);
  res.writeHead(200,{'content-type':'text/html; charset=utf-8','content-length':bytes.length,'cache-control':'no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"});
  return res.end(req.method==='HEAD'?undefined:bytes);
 }catch{res.writeHead(404);return res.end()}
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
const receipt=[];
const noOverflow=page=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
try{
 for(const [name,engine,viewport] of [['desktop',chromium,{width:1280,height:900}],['phone',webkit,{width:390,height:844}],['narrow',webkit,{width:320,height:720}]]){
  const browser=await engine.launch();
  try{
   const context=await browser.newContext({viewport,isMobile:name!=='desktop',hasTouch:name!=='desktop'});
   const outside=[],errors=[];
   await context.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin===origin||u.protocol==='data:')return route.continue();
    outside.push(u.href);return route.abort();
   });
   const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
   assert.equal((await page.goto(origin+base+'learning.html')).status(),200);
   assert.equal(await noOverflow(page),true);
   assert.equal(await page.getByRole('heading',{name:'What would you like to learn?'}).count(),1);
   await page.screenshot({path:out+'/'+name+'-entrance.png',fullPage:true});
   // Keyboard focus follows actual anchors; mobile tap/click uses the same link.
   if(name==='desktop'){
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),'Practice using Copilot');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/lessons/copilot-first-meeting.html');
   }else await page.getByRole('link',{name:'Practice using Copilot'}).click();
   assert.equal(await noOverflow(page),true);
   await page.locator('#start').click();
   await page.locator('#open').click();
   assert.equal(await page.locator('#question').evaluate(el=>el===document.activeElement),true);
   await page.locator('#other').click();
   assert.match(await page.locator('#reply').textContent(),/Thursday/);
   await page.locator('#question').click();
   assert.match(await page.locator('#reply').textContent(),/Friday/);
   await page.locator('#next').click();
   assert.equal(await page.locator('#practice-title').evaluate(el=>el===document.activeElement),true);
   await page.locator('#wrong').click();
   assert.match(await page.locator('#feedback').textContent(),/Try again/);
   await page.locator('#right').click();
   assert.match(await page.locator('#feedback').textContent(),/caught the AI mistake/);
   assert.equal(await page.locator('#finish').isVisible(),true);
   await page.screenshot({path:out+'/'+name+'-lesson.png',fullPage:true});
   await page.locator('#finish').click();
   await page.locator('#restart').click();
   assert.equal(await page.locator('#open').isEnabled(),true);
   assert.equal(await page.locator('#check').isVisible(),false);
   await page.goto(origin+base+'learning.html');
   await page.getByRole('link',{name:'Explore the full learning library'}).click();
   assert.equal(await noOverflow(page),true);
   assert.equal(await page.locator('[data-lesson]').count(),catalog.entries.length);
   // Verify real HTTP navigation targets without running unrelated simulations.
   for(const entry of catalog.entries){
    const link=page.locator('[data-lesson="'+entry.id+'"]');
    assert.equal(await link.getAttribute('href'),entry.href);
    const response=await context.request.get(origin+pathFor(entry.href));
    assert.equal(response.status(),200,entry.id);
    assert.match(response.headers()['content-type'],/text\/html/);
   }
   await page.screenshot({path:out+'/'+name+'-library.png',fullPage:true});
   await page.getByRole('link',{name:'Back to learning home'}).click();
   assert.equal(await page.getByRole('heading',{name:'What would you like to learn?'}).isVisible(),true);
   assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
   await context.close();
   const fallback=await browser.newContext({viewport,javaScriptEnabled:false});
   const f=await fallback.newPage();
   await f.goto(origin+base+'lessons/copilot-first-meeting.html');
   assert.equal(await f.getByText('Practice without buttons:',{exact:true}).isVisible(),true);
   assert.equal(await noOverflow(f),true);
   await fallback.close();
   receipt.push({device:name,engine:engine.name(),source_http:true,lesson_interaction:true,focus_transition:true,keyboard_entry:name==='desktop',catalog_http_targets:catalog.entries.length,no_external_requests:true,no_horizontal_overflow:true,no_javascript_fallback:true,physical_device:false,public_deployment:false,other_exhibit_interactivity_tested:false});
  }finally{await browser.close()}
 }
 await writeFile(out+'/receipt.json',JSON.stringify(receipt,null,2)+'\n');
}finally{await new Promise(r=>server.close(r))}


// Exercise the real opt-in route on an isolated instance of the existing Fabric runtime.
const fabric=await startFabricLocalRuntime({host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false,academyLearningRouteEnabled:true});
const routeReceipts=[];
try{
 for(const [name,engine,viewport] of [['desktop',chromium,{width:1280,height:900}],['phone',webkit,{width:390,height:844}]]){
  const browser=await engine.launch();
  try{
   const context=await browser.newContext({viewport,isMobile:name==='phone',hasTouch:name==='phone'});
   const outside=[],errors=[],cspViolations=[];
   await context.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin===fabric.url||u.protocol==='data:')return route.continue();
    outside.push(u.href);return route.abort();
   });
   const page=await context.newPage();
   page.on('pageerror',e=>errors.push(e.message));
   page.on('console',m=>{if(m.type()==='error'&&/content.security.policy|refused to execute|script-src/i.test(m.text()))cspViolations.push(m.text())});
   assert.equal((await page.goto(fabric.url+'/learn/')).status(),200);
   assert.equal(await noOverflow(page),true);
   await page.getByRole('link',{name:'Practice using Copilot'}).click();
   await page.waitForURL('**/learn/copilot/');
   await page.locator('#start').click();
   await page.locator('#open').click();
   await page.locator('#question').click();
   assert.match(await page.locator('#reply').textContent(),/Friday/);
   await page.locator('#next').click();
   await page.locator('#wrong').click();
   assert.match(await page.locator('#feedback').textContent(),/Try again/);
   await page.locator('#right').click();
   assert.match(await page.locator('#feedback').textContent(),/caught the AI mistake/);
   await page.locator('#finish').click();
   await page.locator('#restart').click();
   assert.equal(await page.locator('#open').isEnabled(),true);
   await page.screenshot({path:out+'/'+name+'-fabric-lesson.png',fullPage:true});
   await page.goto(fabric.url+'/learn/');
   await page.getByRole('link',{name:'Explore the full learning library'}).click();
   assert.equal(await page.locator('[data-lesson]').count(),6);
   assert.equal(await page.getByText('Hosted exhibit pending dependency review.',{exact:true}).count(),3);
   assert.equal(await noOverflow(page),true);
   await page.screenshot({path:out+'/'+name+'-fabric-library.png',fullPage:true});
   assert.deepEqual(errors,[]);assert.deepEqual(cspViolations,[]);assert.deepEqual(outside,[]);
   routeReceipts.push({device:name,engine:engine.name(),existing_fabric_route:true,owner_opt_in:true,lesson_executed_under_hosted_csp:true,hosted_catalog_entries:6,held_exhibits:3,physical_device:false,public_deployment:false});
   await context.close();
  }finally{await browser.close()}
 }
 await writeFile(out+'/fabric-route-receipt.json',JSON.stringify(routeReceipts,null,2)+'\n');
}finally{await fabric.close()}
