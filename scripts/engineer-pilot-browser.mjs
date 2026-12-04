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
   assert.deepEqual(await page.locator('.future-nav a').allTextContents(),['Explore','Build','World','My work']);
   assert.equal(await page.locator('#lab-result').textContent(),'200 Wh short');
   const storedBefore=await page.evaluate(()=>JSON.stringify(Object.entries(localStorage).sort()));
   await page.locator('#lab-power').fill('250');
   assert.equal(await page.locator('#lab-result').textContent(),'Daily energy balances');
   await page.locator('#lab-sun').fill('6');
   assert.equal(await page.locator('#lab-result').textContent(),'500 Wh surplus');
   assert.equal(await page.locator('#lab-coverage').getAttribute('max'),'100');
   assert.equal(await page.locator('#lab-coverage').evaluate(el=>el.value),100);
   await page.locator('#lab-reset').click();
   assert.equal(await page.locator('#lab-result').textContent(),'200 Wh short');
   assert.equal(await page.evaluate(()=>JSON.stringify(Object.entries(localStorage).sort())),storedBefore,'model must not persist inputs');
   if(name==='phone'){
    for(const width of [320,390,430]){
     await page.setViewportSize({width,height:844});
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'future doors overflow at '+width);
    }
    await page.setViewportSize(viewport);
   }
   await page.screenshot({path:out+'/'+name+'-future-doors.png',fullPage:true});
   await page.locator('#projects button').filter({hasText:'FindMyPart'}).click();
   await page.locator('#observed').fill('Fictional browser test observation.');
   await page.locator('#change-topic').click();
   await page.locator('#resume-local').click();
   assert.equal(await page.locator('#observed').inputValue(),'Fictional browser test observation.');
   await page.locator('#finish').click();
   assert.equal(await page.locator('#receipt').isVisible(),true);
   await page.locator('#again').click();
   assert.equal(await page.locator('#resume-local').isVisible(),false);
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
   receipts.push({device:name,engine:engine.name(),route:'loopback_owned_fabric',future_doors:true,energy_model:true,model_inputs_not_persisted:true,website_preview:true,download:true,reload:true,no_external_requests:true,physical_device:false,public_deployment:false});
  }finally{await browser.close()}
 }
 await writeFile(out+'/receipt.json',JSON.stringify(receipts,null,2));
}finally{await server.close()}
