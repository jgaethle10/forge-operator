#!/usr/bin/env node
// Saban bounded browser gauntlet: real public site + MOCKED partner application API.
// Never sends real contact data, signs partners, charges, or posts to social channels.
import {chromium} from 'playwright';
import http from 'node:http';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const publicUrl='https://jgaethle10.github.io/forge-operator/partners/';
const frontendDir=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../public');
const local=http.createServer((req,res)=>{
 const allowed={'/partners/':'partners/index.html','/partners/index.html':'partners/index.html','/partners/app.mjs':'partners/app.mjs',
  '/partners/terms.html':'partners/terms.html','/partners/mark.svg':'partners/mark.svg','/partners/social-card.svg':'partners/social-card.svg',
  '/opportunity-directory/':'opportunity-directory/index.html','/opportunity-directory/interest-context.mjs':'opportunity-directory/interest-context.mjs'};
 const file=allowed[new URL(req.url,'http://local').pathname];
 if(!file||!['GET','HEAD'].includes(req.method)){res.writeHead(404);return res.end()}
 const target=path.join(frontendDir,file);
 const bytes=fs.readFileSync(target);
 res.writeHead(200,{'content-type':file.endsWith('.mjs')?'text/javascript':file.endsWith('.svg')?'image/svg+xml':'text/html',
  'content-length':bytes.length,'cache-control':'no-store'});
 res.end(req.method==='HEAD'?null:bytes);
});
await new Promise(resolve=>local.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+local.address().port+'/partners/';
const targetDir=path.resolve('artifacts/saban/partners-browser');
fs.mkdirSync(targetDir,{recursive:true});
const scenarios=[
 {name:'desktop-received',viewport:{width:1440,height:900},mode:'received'},
 {name:'mobile-received',viewport:{width:390,height:844},mode:'received',mobile:true},
 {name:'mobile-offline',viewport:{width:390,height:844},mode:'offline',mobile:true},
 {name:'desktop-rejected',viewport:{width:1365,height:850},mode:'rejected'},
 {name:'mobile-duplicate',viewport:{width:375,height:812},mode:'duplicate',mobile:true},
 {name:'directory-mobile-received',viewport:{width:390,height:844},mode:'received',mobile:true,directory:true},
 {name:'directory-desktop-legacy-fallback',viewport:{width:1365,height:850},mode:'offline',directory:true,legacy:true},
 {name:'directory-missing-context-receipt',viewport:{width:390,height:844},mode:'rejected',directory:true,missingContext:true},
];
const receipt={schema:'evercraft.saban.partners-browser-gauntlet.v1',
 verified_at:new Date().toISOString(),
 source:'exact release-candidate local static HTML + controlled synthetic API doubles; public Pages inspected independently',
 public_applicant_post_attempted:false,real_applicant_created:false,provider_publish_attempted:false,
 tests:[]};
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
try{
 const p=await fetch(publicUrl,{redirect:'follow',signal:AbortSignal.timeout(15000)});
 receipt.public_page_status=p.status;
 if(p.status!==200)throw Error('existing published Partners page returned '+p.status);
 receipt.public_page_usable=true;
}catch(error){
 receipt.public_page_usable=false;
 receipt.public_page_error=String(error?.message||error).slice(0,160);
}
function digest(p){return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')}
try{
 for(const scenario of scenarios){
  const errors=[];let postedContext=null;
  const context=await browser.newContext({viewport:scenario.viewport,
    isMobile:Boolean(scenario.mobile),hasTouch:Boolean(scenario.mobile),
    deviceScaleFactor:1,acceptDownloads:false,serviceWorkers:'block'});
  const page=await context.newPage();
  page.on('pageerror',e=>errors.push(String(e.message).slice(0,180)));
  await page.route('https://fabric.systemiacommandcenters.com/api/partners/**',async route=>{
   const request=route.request();
   if(request.method()==='OPTIONS')return route.fulfill({status:204,
    headers:{'access-control-allow-origin':'*',
     'access-control-allow-headers':'content-type, accept',
     'access-control-allow-methods':'GET, POST, OPTIONS'}});
   if(request.url().endsWith('/readiness')){
    return route.fulfill({status:200,contentType:'application/json',
     headers:{'access-control-allow-origin':'*'},
     body:JSON.stringify({schema:'evercraft.partners.intake-readiness.v1',
      intake_available:scenario.legacy||scenario.mode!=='offline',opportunity_context_v1:!scenario.legacy})});
   }
   if(request.method()==='POST'&&request.url().endsWith('/inquiry')){
    postedContext=request.postDataJSON()?.opportunity_context||null;
    if(scenario.mode==='rejected'&&!scenario.missingContext)return route.fulfill({status:503,contentType:'application/json',
      headers:{'access-control-allow-origin':'*'},
      body:JSON.stringify({ok:false,error:'intake_unavailable'})});
    return route.fulfill({status:scenario.mode==='duplicate'?200:201,
     contentType:'application/json',headers:{'access-control-allow-origin':'*'},
     body:JSON.stringify({ok:true,received:true,reference:'EVP-AABBCCDDEEFF001122334455',
      duplicate:scenario.mode==='duplicate',opportunity_context_recorded:!scenario.missingContext})});
   }
   return route.abort();
  });
  let status=0,overflow=false,caption='',shot='';
  try{
   const response=await page.goto(scenario.directory?new URL('../opportunity-directory/',url).href:url,{waitUntil:'domcontentloaded',timeout:35000});
   status=response?.status()||0;
   if(status!==200)throw Error('public page returned '+status);
   if(scenario.directory){
    await page.getByRole('button',{name:'Pause clouds'}).click();
    if(await page.locator('body').getAttribute('data-motion')!=='paused')throw Error('cloud pause failed');
    await page.getByRole('button',{name:'Resume clouds'}).click();
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({latitude:46.6021,longitude:-120.5059});
    let pointSeen=false;
    await page.route('https://api.weather.gov/**',async route=>{
     const u=route.request().url();
     const payload=u.includes('/points/')?(pointSeen=u.endsWith('/46.6,-120.5'),{properties:{relativeLocation:{properties:{city:'Yakima',state:'WA'}},observationStations:'https://api.weather.gov/gridpoints/PDT/1,1/stations'}}):u.endsWith('/stations')?{features:[{properties:{stationIdentifier:'KYKM'}}]}:{properties:{timestamp:new Date().toISOString(),textDescription:'Light Rain'}};
     return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(payload)});
    });
    await page.getByRole('button',{name:'Use my location for local resources & sky'}).click();
    await page.waitForFunction(()=>document.body.dataset.condition==='rain');
    if(!pointSeen||await page.locator('#path-region').inputValue()!=='yakima')throw Error('coarse local resource selection failed');
    await page.getByRole('button',{name:'Return to quiet sky'}).click();
    if(await page.locator('#path-region').inputValue()!=='unsure')throw Error('location reset failed');
    if(!await page.locator('#path-goal').isVisible()||await page.locator('#path-skill').isVisible())throw Error('guided first question missing');
    await page.locator('#path-goal').selectOption('paid_now');
    await page.locator('#path-next').click();
    if(!await page.locator('#path-skill').isVisible())throw Error('guided continue failed');
    await page.locator('#path-back').click();
    if(await page.locator('#path-goal').inputValue()!=='paid_now')throw Error('guided back lost choice');
    await page.locator('#path-mode-toggle').click();
    if(!await page.locator('#path-region').isVisible())throw Error('all questions mode missing');
    await page.locator('#path-goal').selectOption('paid_now');
    await page.locator('#path-skill').selectOption('logistics');
    await page.getByRole('button',{name:'Build my path'}).click();
    if(!/actual paid assignment/.test(await page.locator('#path-result').innerText()))throw Error('paid path lacks real-work check');
    if(!/no current work/i.test(await page.locator('#path-result').innerText()))throw Error('path lacks verification disclaimer');
    if(!/not%20authorized%20an%20external%20referral/.test(await page.getByRole('link',{name:'Discuss my path with Evercraft'}).getAttribute('href')))throw Error('path consent boundary missing');
    await page.locator('#path-goal').selectOption('learn');
    if(await page.locator('#path-result').isVisible())throw Error('stale path remains visible');
    await page.getByRole('button',{name:'Build my path'}).click();
    if(!/difference 2/.test(await page.locator('#path-result').innerText()))throw Error('practice completion criteria missing');
    await page.locator('#path-goal').selectOption('school');
    await page.locator('#path-region').selectOption('yakima');
    await page.getByRole('button',{name:'Build my path'}).click();
    if(!await page.getByRole('link',{name:'Yakima Valley College workforce education'}).isVisible())throw Error('local school resource missing');
    if(!await page.getByRole('button',{name:'Save my path'}).isVisible())throw Error('portable path missing');
    await page.locator('#path-region').selectOption('other');
    await page.getByRole('button',{name:'Build my path'}).click();
    if(await page.getByRole('link',{name:'Yakima Valley College workforce education'}).count())throw Error('wrong-region school link');
    await page.locator('#business-open').click();
    if(!await page.locator('#business-prepare').isDisabled())throw Error('empty resource inquiry enabled');
    await page.locator('#business-need').selectOption('payroll');
    await page.locator('#business-region').selectOption('Yakima');
    if(!await page.locator('#business-prepare').isEnabled())throw Error('valid business inquiry unavailable');
    await page.locator('#business-open').click();
    if(await page.locator('#cards article').count()!==12)throw Error('initial directory must be bounded');
    await page.locator('#show-more').click();
    if(await page.locator('#cards article').count()!==24)throw Error('show more failed');
    await page.locator('#fit-fields summary').click();
    await page.locator('#fit-intent').selectOption({label:'Short-term paid work'});
    await page.locator('#fit-experience').fill('Synthetic warehouse experience');
    await page.locator('#fit-fields summary').click();
    await page.getByRole('button',{name:/Warehouse & logistics/}).click();
    if(!await page.locator('article').filter({has:page.getByRole('heading',{name:'FindMyPart',exact:true})}).count())throw Error('warehouse fit misses sourcing');
    if(await page.locator('article').filter({has:page.getByRole('heading',{name:'Evercraft AI Boardroom',exact:true})}).count())throw Error('warehouse fit admits unrelated AI boardroom');
    if(!/Skill%20interest/.test(await page.locator('#fit-link').getAttribute('href')))throw Error('fit inquiry loses chosen skill');
    await page.locator('#reset-filters').click();
    await page.locator('#query').fill('forklift');
    if(!await page.locator('article').filter({has:page.getByRole('heading',{name:'FindMyPart',exact:true})}).count())throw Error('skill synonym search missing');
    await page.locator('#reset-filters').click();
    await page.locator('#query').fill('FindMyPart');
    const card=page.locator('article').filter({has:page.getByRole('heading',{name:'FindMyPart',exact:true})});
    await card.getByRole('button').click();
    await page.locator('#role').selectOption({label:'Sales or referrals'});
    if(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+3))throw Error('directory horizontal overflow');
    await page.screenshot({path:path.join(targetDir,scenario.name+'-directory.png'),fullPage:true,animations:'disabled'});
    await page.locator('#partner-link').click();
    await page.waitForURL('**/partners/#interest=*');
    if(!/product:findmypart/.test(await page.locator('#opportunity-interest-review').innerText()))throw Error('selection lost');
   }
   await page.waitForSelector('#partner-application button:not([disabled])',{timeout:12000});
   await page.locator('#full-name').fill('Synthetic Browser Applicant');
   await page.locator('#email').fill('synthetic@example.test');
   await page.locator('#audience').selectOption({label:'Business owners & executives'});
   await page.locator('#region').fill('Test region');
   await page.locator('#understand').check();
   if(scenario.mode==='offline'){
    caption=await page.locator('#send-note').innerText();
    if(!/email/i.test(caption)||!/Send/i.test(caption))throw Error('offline fallback not clearly stated');
    if(postedContext)throw Error('offline application unexpectedly posted');
    if(!/Prepare my application email/.test(await page.locator('button[type=submit]').innerText()))
      throw Error('offline submit mislabeled');
   }else{
    await page.locator('button[type=submit]').click();
    await page.waitForFunction(()=>/received|could not confirm/.test(document.querySelector('#send-note')?.textContent||''),{timeout:12000});
    caption=await page.locator('#send-note').innerText();
    if(scenario.directory&&(!postedContext||postedContext.ids?.[0]!=='product:findmypart'))throw Error('context missing from submitted payload');
    if(scenario.mode==='rejected'){
     if(!/could not confirm/i.test(caption))throw Error('failure falsely acknowledged');
     if(!await page.locator('#partner-application').isVisible())throw Error('lost application inputs after failure');
    }else{
     if(!caption.includes('EVP-AABBCCDDEEFF001122334455'))throw Error('no reference receipt');
     if(await page.locator('#partner-application').isVisible())throw Error('confirmed form did not close');
    }
   }
   overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+3);
   if(overflow)throw Error('horizontal overflow');
   shot=path.join(targetDir,scenario.name+'.png');
   await page.screenshot({path:shot,fullPage:true,animations:'disabled'});
  }catch(e){errors.push(String(e?.message||e).slice(0,250))}
  receipt.tests.push({name:scenario.name,http_status:status,overflow,caption:caption.slice(0,200),
   screenshot:shot?path.basename(shot):null,screenshot_sha256:shot&&fs.existsSync(shot)?digest(shot):null,
   errors});
  await context.close();
 }
}finally{await browser.close()}
await new Promise(resolve=>local.close(resolve));
receipt.summary={cases:receipt.tests.length,
 passed:receipt.tests.filter(x=>x.http_status===200&&x.errors.length===0&&x.screenshot).length,
 failed:receipt.tests.filter(x=>x.errors.length||x.http_status!==200).map(x=>x.name),
 actual_backend_submission_confirmed:false};
fs.writeFileSync(path.join(targetDir,'receipt.json'),JSON.stringify(receipt,null,2)+'\n');
console.log('SABAN_PARTNERS_BROWSER_RECEIPT '+JSON.stringify(receipt.summary));
if(receipt.summary.failed.length||receipt.summary.passed!==scenarios.length||receipt.public_page_usable!==true)process.exitCode=2;
