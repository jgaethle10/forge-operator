'use strict';
// Actual browser interactions, not just network 200s. Screenshots only of
// the public beta; no credentials, private nodes or production writes.
const fs=require('node:fs');
const path=require('node:path');
const {chromium,webkit}=require('playwright');
const URL='https://fabric.systemiacommandcenters.com/infrastructure-watch/';
const OUTPUT=path.resolve(process.env.AIW_QA_OUT||'./qa-output');
fs.mkdirSync(OUTPUT,{recursive:true});
const RUNS=[
 {name:'desktop-chromium',engine:chromium,settings:{viewport:{width:1280,height:800}}},
 {name:'mobile-webkit',engine:webkit,settings:{viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2}},
];

function ensure(condition,message){if(!condition)throw Error(message)}
function log(s){console.log('AIW_BROWSER_QA '+s)}
async function runBrowser({name,engine,settings}){
 let browser=null,ctx=null,page=null;
 let errors=[],requests=[],responses=[],out={name,status:'STARTED',mapPaths:null};
 try{
  browser=await engine.launch({headless:true});
  ctx=await browser.newContext({...settings,locale:'en-US',ignoreHTTPSErrors:false});
  page=await ctx.newPage();
  page.on('pageerror',e=>errors.push('JS '+String(e.message).slice(0,280)));
  page.on('console',m=>{if(m.type()==='error')errors.push('CONSOLE '+m.text().slice(0,280))});
  page.on('requestfailed',r=>requests.push(r.url().slice(0,170)+' '+(r.failure()?.errorText||'failed')));
  page.on('response',r=>{if(r.status()>=400)responses.push(String(r.status())+' '+r.url().slice(0,160))});
  const response=await page.goto(URL,{waitUntil:'domcontentloaded',timeout:30000});
  out.http_status=response?.status()||null;
  log(name+' PAGE_STATUS '+out.http_status);
  ensure(out.http_status===200,'Public homepage does not return HTTP 200');
  await page.waitForTimeout(2800);
  out.title=await page.title();
  out.mapPaths=await page.locator('#state-map path.leaflet-interactive').count();
  out.loadText=(await page.locator('#load-note').textContent().catch(()=>null))?.trim()||null;
  out.dropdownOptions=await page.locator('#state-choice option').count();
  out.leafletLoaded=await page.evaluate(()=>typeof window.L==='object');
  await page.screenshot({path:path.join(OUTPUT,name+'-initial.png'),fullPage:true,timeout:10000});
  log(name+' MAP_PATHS '+out.mapPaths+' OPTIONS '+out.dropdownOptions+' LOAD_TEXT '+JSON.stringify(out.loadText));
  ensure(out.leafletLoaded,'Leaflet not loaded');
  ensure(out.mapPaths>=40,'US state geometry not rendered in browser');
  ensure(out.dropdownOptions>=50,'State dropdown did not populate');

  await page.locator('#state-choice').selectOption('Washington');
  await page.waitForTimeout(350);
  out.stateName=await page.locator('#state-name').textContent();
  out.bridgesTotal=await page.locator('#bridges-total').textContent();
  out.bridgesPoor=await page.locator('#bridges-poor').textContent();
  log(name+' WASHINGTON '+JSON.stringify({state:out.stateName,total:out.bridgesTotal,poor:out.bridgesPoor}));
  ensure(out.stateName==='Washington','Washington selection failed');
  ensure(out.bridgesTotal?.includes('8,619')&&out.bridgesPoor?.includes('403'),'Washington validated counts not present');
  await page.locator('#go-deep').click({timeout:10000});
  await page.waitForTimeout(2500);
  out.deepVisible=await page.locator('#deep-panel').isVisible();
  out.bridgeRows=await page.locator('#record-list button.record').count();
  out.deepText=(await page.locator('#record-list').textContent()).slice(0,220);
  await page.screenshot({path:path.join(OUTPUT,name+'-washington.png'),fullPage:true,timeout:10000});
  log(name+' DEEP '+JSON.stringify({visible:out.deepVisible,rows:out.bridgeRows,preview:out.deepText}));
  ensure(out.deepVisible,'Washington deeper-evidence panel hidden');
  ensure(out.bridgeRows>0,'Washington deep bridge list did not render');
  await page.locator('#record-list button.record').first().click({timeout:10000});
  out.bridgeDetailVisible=await page.locator('#record-detail').isVisible();
  ensure(out.bridgeDetailVisible,'Bridge detail view did not open');
  out.status='PASS';
  log(name+' PASS');
 }catch(e){
  out.status='FAIL';out.failure=String(e.stack||e).slice(0,700);
  log(name+' FAIL '+String(e.message).slice(0,450));
  if(page){try{await page.screenshot({path:path.join(OUTPUT,name+'-failure.png'),fullPage:true,timeout:10000})}catch{}}
 }finally{
  out.pageErrors=errors.slice(0,12);
  out.failedRequests=requests.slice(0,12);
  out.httpErrors=responses.slice(0,12);
  if(page)out.finalUrl=page.url();
  if(browser)await browser.close().catch(()=>{});
  fs.writeFileSync(path.join(OUTPUT,name+'.json'),JSON.stringify(out,null,2)+'\n');
  for(const e of out.pageErrors)log(name+' JS_ERROR '+e);
  for(const e of out.failedRequests)log(name+' REQUEST_FAILED '+e);
  for(const e of out.httpErrors)log(name+' HTTP_ERROR '+e);
 }
 return out.status==='PASS';
}
(async()=>{
 let passed=true;
 for(const entry of RUNS)if(!await runBrowser(entry))passed=false;
 log('FINAL '+(passed?'PASS':'FAIL'));
 process.exitCode=passed?0:1;
})().catch(e=>{console.error('AIW_BROWSER_QA FATAL',e);process.exitCode=1});
