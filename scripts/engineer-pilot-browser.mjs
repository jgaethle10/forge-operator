// Exercise the actual owned Fabric HTTP route in isolated browser contexts.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium,webkit} from 'playwright';
import {startFabricLocalRuntime} from '../systemia/mcp/fabric-local-runtime.mjs';
const out='artifacts/academy-browser';
await mkdir(out,{recursive:true});
const server=await startFabricLocalRuntime({host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false});
const receipts=[];
const curriculum=JSON.parse(await readFile(new URL('../docs/education/academy-evidence-lessons.v1.json',import.meta.url),'utf8'));
const expectedLessons=curriculum.lessons.filter(l=>l.audiences.includes('engineer'));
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
   const lessonArea=page.locator('#evidence-lessons');
   const lessons=lessonArea.locator('details[data-lesson-id]');
   assert.deepEqual(await lessons.evaluateAll(nodes=>nodes.map(n=>n.dataset.lessonId)),expectedLessons.map(l=>l.id));
   assert.equal(await lessonArea.locator('audio,video,iframe,script').count(),0);
   for(const lesson of expectedLessons){
    const card=lessonArea.locator('details[data-lesson-id="'+lesson.id+'"]');
    assert.equal(await card.getAttribute('data-lesson-version'),curriculum.version);
    const summary=card.locator(':scope > summary');
    await summary.focus();
    await summary.press('Enter');
    assert.equal(await card.evaluate(el=>el.open),true);
    assert.ok(await card.getByText(lesson.question,{exact:true}).isVisible());
    const answer=card.locator('details').filter({hasText:'Reveal example answer'});
    await answer.locator('summary').click();
    assert.ok(await answer.getByText(lesson.answer,{exact:true}).isVisible());
    await answer.locator('summary').click();
    const narration=card.locator('details').filter({hasText:'Read the planned narration'});
    await narration.locator('summary').click();
    assert.ok(await narration.getByText(lesson.narration,{exact:true}).isVisible());
    await narration.locator('summary').click();
    assert.ok(await card.getByText(/Video and voice production pending/).isVisible());
    await summary.press('Enter');
    assert.equal(await card.evaluate(el=>el.open),false);
   }
   const example=lessonArea.locator('details[data-lesson-id="EC-MAT-010"]');
   await example.locator(':scope > summary').click();
   await example.locator('details').filter({hasText:'Reveal example answer'}).locator('summary').click();
   if(name==='phone'){
    await page.setViewportSize({width:320,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'lesson at 320px');
    await page.setViewportSize(viewport);
   }
   await page.screenshot({path:out+'/'+name+'-curriculum.png',fullPage:true});
   await example.locator(':scope > summary').click();
   await page.locator('#devices button').first().click();
   assert.equal(await page.locator('#next').isVisible(),true);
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
   receipts.push({device:name,engine:engine.name(),route:'loopback_owned_fabric',curriculum_version:curriculum.version,lesson_count:expectedLessons.length,lesson_keyboard_review:true,lesson_answers_and_transcripts:true,website_preview:true,download:true,reload:true,no_external_requests:true,physical_device:false,public_deployment:false});
  }finally{await browser.close()}
 }
 await writeFile(out+'/receipt.json',JSON.stringify(receipts,null,2));
}finally{await server.close()}
