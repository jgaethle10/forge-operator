// Exercise the actual owned Fabric HTTP route in isolated browser contexts.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import {startFabricLocalRuntime} from '../systemia/mcp/fabric-local-runtime.mjs';
const out='artifacts/academy-browser';
await mkdir(out,{recursive:true});
const server=await startFabricLocalRuntime({host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false});
const receipts=[];
try{
 for(const [name,engine,viewport] of [['desktop',chromium,{width:1440,height:900}],['phone',webkit,{width:390,height:844}]]){
  const browser=await engine.launch({headless:true});
  try{
   const context=await browser.newContext({viewport,acceptDownloads:true,isMobile:name==='phone',hasTouch:name==='phone'});
   const outside=[];
   await context.route('**/*',route=>{const u=new URL(route.request().url());if(u.origin===server.url||['about:','data:','blob:'].includes(u.protocol))return route.continue();outside.push(u.origin);return route.abort()});
   const page=await context.newPage();
   const errors=[];
   page.on('pageerror',err=>errors.push(err.message));
   const response=await page.goto(server.url+'/engineer/');
   assert.equal(response.status(),200);
   assert.match(await page.title(),/Engineer with Evercraft/);
   await page.locator('#devices button').first().click();
   assert.equal(await page.locator('#next').isVisible(),true);
   // Research prompt preparation remains local; never navigate to a third party.
   const goal=page.locator('#chatgpt-research-goal');
   const prepare=page.locator('#chatgpt-research-prepare');
   const preview=page.locator('#chatgpt-research-prompt');
   const copy=page.locator('#chatgpt-research-copy');
   await goal.fill('Synthetic seed germination experiment');
   await prepare.click();
   assert.equal(await preview.isVisible(),true);
   assert.match(await preview.inputValue(),/Synthetic seed germination experiment/);
   assert.match(await preview.inputValue(),/Never invent citations/);
   assert.equal(await copy.isEnabled(),true);
   await page.locator('#chatgpt-research-mode').selectOption('manuscript');
   assert.equal(await preview.isVisible(),false);
   assert.equal(await copy.isEnabled(),false);
   await prepare.click();
   assert.match(await preview.inputValue(),/manuscript outline/);
   await goal.fill('');
   assert.equal(await copy.isEnabled(),false);
   await page.locator('#chatgpt-research-bridge summary').click();
   await page.locator('#build-now').click();
   await page.locator('#site-name').fill('My test <site>');
   await page.locator('#site-description').fill('Fictional engineering demonstration.');
   await page.locator('#site-action').fill('Learn more');
   await page.locator('#site-preview').click();
   const frame=page.frameLocator('#site-frame');
   await frame.locator('h1').waitFor({state:'visible'});
   assert.equal(await frame.locator('h1').textContent(),'My test <site>');
   assert.equal(await frame.locator('script').count(),0);
   const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#site-download').click()]);
   const bytes=await readFile(await download.path(),'utf8');
   assert.match(bytes,/My test &lt;site&gt;/);
   assert.equal(download.suggestedFilename(),'my-evercraft-website.html');
   await page.screenshot({path:out+'/'+name+'-builder.png',fullPage:true});
   await page.reload();
   assert.equal(await page.locator('#site-name').inputValue(),'My test <site>');
   await page.locator('#site-back').click();
   await page.screenshot({path:out+'/'+name+'-directions.png',fullPage:true});
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'horizontal overflow');
   assert.deepEqual(errors,[]);
   assert.deepEqual(outside,[]);
   receipts.push({device:name,engine:engine.name(),route:'loopback_owned_fabric',research_prompt_preview:true,consent_invalidation:true,website_preview:true,download:true,reload:true,no_external_requests:true,physical_device:false,public_deployment:false});
  }finally{await browser.close()}
 }
 await writeFile(out+'/receipt.json',JSON.stringify(receipts,null,2));
}finally{await server.close()}
