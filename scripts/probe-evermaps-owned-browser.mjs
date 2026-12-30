// Browser acceptance for the owned EverMaps preview served by a running Forge container.
// Deterministic, locally mocked NIFC incident responses allow UI testing without
// pretending that a third-party dataset is available or that flames are active.
// Real upstream/network verification belongs to probe-evermaps-owned-http.mjs.
// Usage: node scripts/probe-evermaps-owned-browser.mjs
// Requires playwright Chromium installed on test runner. No browser secrets used.
import { chromium } from 'playwright';
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const origin=process.env.EVERMAPS_SMOKE_ORIGIN||'http://127.0.0.1:3000';
const output=resolve(process.env.EVERMAPS_BROWSER_EVIDENCE_DIR||'artifacts/evermaps-browser-qa');
const timeoutMs=Number(process.env.EVERMAPS_BROWSER_TIMEOUT_MS||65000);
const controller=AbortSignal.timeout(timeoutMs);
const now=Date.now();
const modified=new Date(now-3600_000).toISOString();
const sample=(id,name,latitude,longitude)=>({
 incident_id:id,name,latitude,longitude,
 modified_at_utc:modified,
 reported_acres:150,
 reported_containment_percent:55,
 evidence_state:'SOURCE_REPORTED_INCIDENT_NOT_BURNING_CONFIRMATION'
});
const fixture={
 schema:'evercraft.evermaps.incident-observations.v1',
 count:3,
 records:[
  sample('qa1','Yakima Ridge',46.6021,-120.5059),
  sample('qa2','Rattlesnake Ridge',46.609,-120.526),
  sample('qa3','Seattle Hills',47.6062,-122.3321)
 ],
 fetched_at_utc:new Date(now).toISOString(),
 guarantees:{
  current_feed_is_burning_confirmation:false,
  location_is_fire_perimeter:false,
  evacuation_guidance:false,
  zero_records_proves_zero_fires:false
 }
};
function assert(condition,description){if(!condition)throw Error('BROWSER_QA_BLOCKED: '+description);}
const checkOrigin=new URL(origin);
assert(
 (checkOrigin.protocol==='http:'&&['localhost','127.0.0.1'].includes(checkOrigin.hostname))||
 (checkOrigin.protocol==='https:'&&!/\.base44\.app$/i.test(checkOrigin.hostname)),
 'origin must be loopback HTTP or owned HTTPS'
);
assert(!checkOrigin.username&&!checkOrigin.password&&['','/'].includes(checkOrigin.pathname)&&!checkOrigin.search&&!checkOrigin.hash,
 'origin must not include credentials or a path'
);
await mkdir(output,{recursive:true});
const receipt={
 schema:'evercraft.evermaps.owned-browser-qa.v1',
 observed_at_utc:new Date().toISOString(),
 origin:checkOrigin.origin,
 fixture_provenance:'synthetic local source response, for behavior regression only',
 live_source_verification:'SEPARATE_CONTAINER_HTTP_PROBE',
 base_raster_test:'Third-party OSM tile delivery deliberately unavailable; owned Natural Earth outline must render',
 browser:'Playwright Chromium, no physical iOS/Android or VR headset',
 safety_authority:false,
 published_release:false,
 scenarios:[]
};
let browser;
try{
 browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 for(const profile of [
  {name:'desktop',viewport:{width:1440,height:900},hasTouch:false,isMobile:false},
  {name:'phone-emulation',viewport:{width:390,height:844},hasTouch:true,isMobile:true}
 ]){
  if(controller.aborted)throw Error('Browser QA timed out');
  const context=await browser.newContext({
   viewport:profile.viewport,deviceScaleFactor:1,
   isMobile:profile.isMobile,hasTouch:profile.hasTouch
  });
  const page=await context.newPage();
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',e=>errors.push(String(e.message).slice(0,250)));
  // Force public tile delivery failure to verify an independently sourced fallback instead of a blank map.
  await page.route('https://tile.openstreetmap.org/**',route=>route.abort('failed'));
  // A controlled source response is necessary for deterministic UI behavior.
  let sourceDown=false;
  await page.route('**/api/evermaps/incidents/pnw',route=>
   route.fulfill({
    status:sourceDown?503:200,
    contentType:'application/json',
    body:JSON.stringify(sourceDown?{
     schema:'evercraft.evermaps.incident-observations.v1',
     status:'SOURCE_UNAVAILABLE',count:null,records:[],
     source:'NIFC WFIGS'
    }:fixture)
   })
  );
  const http=await page.goto(checkOrigin.origin+'/evermaps/',{waitUntil:'domcontentloaded',timeout:17000});
  assert(http?.status()===200,profile.name+' failed navigation');
  await page.waitForFunction(()=>document.querySelector('#em-count')?.textContent==='3',{timeout:16000});
  await page.waitForFunction(()=>document.querySelector('#em-fallback')?.dataset.source==='natural-earth-50m-public-domain'&&document.querySelectorAll('#em-fallback path').length>=1,null,{timeout:14000});
  await page.evaluate(()=>{
   const badge=document.createElement('div');
   badge.id='em-browser-qa-fixture-label';
   badge.textContent='SYNTHETIC QA DATA · NOT REAL FIRE INCIDENTS';
   badge.setAttribute('aria-hidden','true');
   badge.style.cssText='position:absolute;z-index:60;top:14px;right:12px;max-width:250px;padding:7px 10px;border-radius:9px;background:#4f3117ed;border:1px solid #f7ca84;color:#fff3dd;font-size:10px;font-weight:800;letter-spacing:.05em;line-height:1.5;pointer-events:none;text-align:center';
   document.querySelector('#em-map').appendChild(badge);
  });
  const initial=await page.evaluate(()=>{
   const map=document.querySelector('#em-map')?.getBoundingClientRect();
   const panel=document.querySelector('.em-panel')?.getBoundingClientRect();
   const hint=document.querySelector('.em-map-hint')?.getBoundingClientRect();
   const attribution=document.querySelector('.em-map-credit')?.getBoundingClientRect();
   const creditHintOverlap=!!(hint&&attribution&&hint.left<attribution.right&&hint.right>attribution.left&&hint.top<attribution.bottom&&hint.bottom>attribution.top);
   return{
    count:document.querySelector('#em-count')?.textContent,
    groups:document.querySelector('#em-groups')?.textContent,
    markers:document.querySelectorAll('.em-marker').length,
    clearly_marked_synthetic_fixture:document.querySelector('#em-browser-qa-fixture-label')?.textContent?.includes('NOT REAL FIRE INCIDENTS'),
    fallback_shapes:document.querySelectorAll('#em-fallback path').length,
    fallback_source:document.querySelector('#em-fallback')?.dataset.source,
    raster_display_state:document.querySelector('#em-tiles')?.dataset.state,
    raster_opacity:getComputedStyle(document.querySelector('#em-tiles')).opacity,
    source_status:document.querySelector('#em-source')?.dataset.state,
    width:innerWidth,document_width:document.documentElement.scrollWidth,
    map_width:map?.width,panel_width:panel?.width,credit_hint_overlap:creditHintOverlap,
    attribution:document.querySelector('.em-map-credit')?.textContent?.trim()||'',
    safety_language:document.body.innerText.includes('not a confirmation of ongoing combustion'),
    noindex:document.querySelector('meta[name="robots"]')?.content==='noindex,nofollow'
   };
  });
  assert(initial.count==='3',profile.name+' reported count was not 3');
  assert(initial.source_status==='ready',profile.name+' did not reach source ready state');
  assert(initial.markers>0,profile.name+' has no rendered incident marker');
  assert(initial.clearly_marked_synthetic_fixture===true,profile.name+' fixture screenshot missing visible synthetic-data disclosure');
  assert(initial.fallback_shapes>=1&&initial.fallback_source==='natural-earth-50m-public-domain',profile.name+' has no sourced geographic fallback');
  assert(initial.raster_display_state==='geography-fallback'&&Number(initial.raster_opacity)===0,profile.name+' showed partially loaded third-party tiles');
  assert(initial.document_width<=initial.width+3,profile.name+' horizontal overflow');
  assert(initial.map_width<=initial.width+3,profile.name+' map overflow');
  assert(initial.panel_width<=initial.width+3,profile.name+' panel overflow');
  assert(initial.noindex,profile.name+' preview not noindex');
  assert(initial.credit_hint_overlap===false,profile.name+' geographic attribution overlaps map controls');
  assert(initial.attribution.includes('OpenStreetMap contributors')&&initial.attribution.includes('Natural Earth'),profile.name+' missing both geographic source credits');
  assert(initial.safety_language,profile.name+' missing incident limitation');
  // Community exploration is a separate, source-linked public-place preview, not map incident data.
  const community=page.locator('#yakima-community');
  // Stub existing read-only CHUM transport, not a job provider or real opportunity.
  let needRequests=0,needUnavailable=false;
  await page.route('**/api/discover',async route=>{
   needRequests++;
   const body=route.request().postDataJSON();
   assert(route.request().method()==='POST'&&typeof body.problem==='string',profile.name+' needs discovery must use explicit POST');
   await route.fulfill({status:needUnavailable?503:200,contentType:'application/json',body:JSON.stringify(needUnavailable?{ok:false}:{ok:true,schema:'evercraft.chum.intent-routing.v3',matches:[{product_key:'career-command',name:'Evercraft Career Command'},{product_key:'../../private',name:'Rejected private route'}]})});
  });

  let householdRequests=0;
  await page.route('**/api/household-fabric/yakima/today?view=needs',async route=>{
   householdRequests++;
   assert(route.request().method()==='GET'&&new URL(route.request().url()).search==='?view=needs',profile.name+' household feed must not receive the need text');
   const stamp=new Date().toISOString(),observed=new Date(Date.now()-60000).toISOString();
   const row={id:'qa-work',title:'Synthetic recent work resource',category:'job',source_name:'Synthetic test source',source_url:'https://example.invalid/work',observed_at:observed,expires_at:null,evidence_label:'public'};
   await route.fulfill({status:needUnavailable?503:200,contentType:'application/json',body:JSON.stringify(needUnavailable?{ok:false}:{ok:true,schema:'evercraft.household-fabric.public-needs.v1',geography:'yakima-wa',generated_at:stamp,checked_at:stamp,availability_verified:false,opportunities:[row,{...row,id:'qa-meal',title:'Unrelated synthetic meal',category:'meal'},{...row,id:'qa-unsafe',title:'Rejected link',source_url:'javascript:alert(1)'}]})});
  });
  const need=page.locator('#yakima-need');
  await need.locator('#em-need-input').fill('I need a job in Yakima');
  assert(needRequests===0,profile.name+' typing triggered a request');
  await need.locator('#em-need-search').click();
  await need.getByRole('link',{name:/Synthetic recent work resource/}).waitFor();
  assert(needRequests===0&&householdRequests===1,profile.name+' default needs search disclosed text');
  assert(await need.getByRole('link',{name:'Search Washington job openings'}).count()===1,profile.name+' local work resources absent');
  assert(await need.getByRole('link',{name:/Evercraft Career Command/}).count()===0,profile.name+' catalog result appeared without explicit search');
  await need.locator('#em-need-catalog').click();
  await page.waitForFunction(()=>document.querySelector('#em-need-status')?.textContent.includes('Catalog suggestions returned'));
  assert(await need.getByRole('link',{name:'Search Washington job openings'}).count()===1,profile.name+' official employment path missing');
  assert(await need.getByRole('link',{name:'Explore Evercraft Opportunity Fabric'}).count()===1,profile.name+' opportunity fabric path missing');
  assert(await need.getByRole('link',{name:/Evercraft Career Command/}).count()===1,profile.name+' CHUM match missing');
  assert(await need.getByText('Rejected private route').count()===0,profile.name+' unapproved match exposed');
  await need.getByRole('link',{name:/Synthetic recent work resource/}).waitFor();
  assert(await need.getByText('Unrelated synthetic meal').count()===0,profile.name+' unrelated feed record surfaced');
  assert(await need.getByText('Rejected link').count()===0,profile.name+' unsafe feed link surfaced');
  await need.scrollIntoViewIfNeeded();
  await page.screenshot({path:output+'/'+profile.name+'-needs.png',animations:'disabled',timeout:10000});
  await need.locator('#em-need-input').fill('example@example.invalid');
  await need.locator('#em-need-catalog').click();
  assert((await need.locator('#em-need-status').innerText()).includes('Remove contact details'),profile.name+' basic privacy guard failed');
  assert(needRequests===1&&householdRequests===2,profile.name+' privacy test sent request');
  needUnavailable=true;
  await need.locator('[data-need-example="Necesito trabajo"]').click();
  await need.getByText('Household Fabric feed unavailable or stale. Use the source-linked resources instead.').waitFor();
  assert(needRequests===1&&householdRequests===3,profile.name+' example disclosed text');
  await need.locator('#em-need-catalog').click();
  await page.waitForFunction(()=>document.querySelector('#em-need-status')?.textContent.includes('Discovery service unavailable'));
  assert(await need.getByRole('link',{name:'Search Washington job openings'}).count()===1,profile.name+' offline local resource missing');
  assert(await need.getByRole('link',{name:/Evercraft Career Command/}).count()===0,profile.name+' stale catalog match remained');
  await need.getByText('Household Fabric feed unavailable or stale. Use the source-linked resources instead.').waitFor();
  assert(await need.getByText('Synthetic recent work resource').count()===0,profile.name+' stale household result remained');
  assert(householdRequests===4,profile.name+' household feed count mismatch');
  const essentialCases=[
   ['I need help paying rent','Yakima County rental assistance'],
   ['Necesito comida','Yakima County · food access'],
   ['I need help with my electric bill','Washington Commerce · energy assistance'],
   ['Necesito cuidado de niños','Washington Connection · public benefits'],
   ['I need food and housing assistance','Yakima County rental assistance']
  ];
  for(const [query,label] of essentialCases){
   await need.locator('#em-need-input').fill(query);
   await need.locator('#em-need-search').click();
   assert((await need.locator('#em-need-status').innerText()).includes('Local-only resource navigation'),profile.name+' essential need not local: '+query);
   assert(await need.locator('#em-need-results').getByRole('link',{name:new RegExp(label)}).count()===1,profile.name+' essential source missing: '+query);
   assert(await need.locator('#em-need-results').getByRole('link',{name:/Washington 211/}).count()===1,profile.name+' community referral missing');
   assert(await need.locator('#em-need-results').getByText('Catalog matches').count()===0,profile.name+' commercial match in essential search');
  }
  await need.locator('#em-need-catalog').click();
  assert((await need.locator('#em-need-status').innerText()).includes('Local-only resource navigation'),profile.name+' explicit catalog bypassed essential guard');
  await need.locator('#em-need-input').fill('I am not sure what to do next');
  await need.locator('#em-need-input').press('Enter');
  assert(await need.getByRole('link',{name:'Browse the local resource directory'}).count()===1,profile.name+' unknown query lacked fallback');
  assert(needRequests===2&&householdRequests===4,profile.name+' essential or unknown need sent to network');
  await need.locator('[data-need-example="I need help paying rent"]').click();
  await need.scrollIntoViewIfNeeded();
  await page.screenshot({path:output+'/'+profile.name+'-essential-assistance.png',animations:'disabled',timeout:10000});
  receipt.essential_checks??=[];
  receipt.essential_checks.push({profile:profile.name,status:'PASS',cases:essentialCases.length,discovery_requests_for_essential:0,screenshot:profile.name+'-essential-assistance.png'});

  receipt.need_checks??=[];
  receipt.need_checks.push({profile:profile.name,status:'PASS',requests:needRequests,screenshot:profile.name+'-needs.png',scope:'Synthetic CHUM and household feed responses; no actual job or placement claimed',household_requests:householdRequests});

  const resources=community.getByRole('region',{name:/What do you need today/});
  assert(await resources.locator('a[data-resource-id]').count()===9,profile.name+' missing community resource links');
  assert(await resources.locator('[data-resource-category]').count()===3,profile.name+' missing resource groups');
  assert(await resources.locator('[lang="es"]').count()===4,profile.name+' missing Spanish heading labels');
  assert(await resources.locator('a[data-resource-id]').evaluateAll(links=>links.every(a=>a.protocol==='https:'&&a.getBoundingClientRect().height>=44)),profile.name+' unsafe resource link or touch target');
  assert(await resources.innerText().then(s=>s.includes('No registration, payment, purchase or location access is needed')),profile.name+' resource access boundary missing');
  await resources.scrollIntoViewIfNeeded();
  await page.screenshot({path:output+'/'+profile.name+'-resources.png',animations:'disabled',timeout:10000});
  receipt.resource_checks??=[];
  receipt.resource_checks.push({profile:profile.name,links:9,groups:3,spanish_heading_labels:4,status:'PASS',screenshot:profile.name+'-resources.png',scope:'Source navigation and rendered touch targets, not live resource availability'});

  assert(await community.locator('.em-place').count()===3,profile.name+' missing three place records');
  const placeIds=['yakima-convention-center','yakima-air-terminal','yakima-central-library'];
  const checkedPlaces=[];
  for(const id of placeIds){
   const place=community.locator('[data-place-id="'+id+'"]');
   const summary=place.locator('summary');
   if(!(await place.evaluate(el=>el.open)))await summary.click();
   assert(await place.evaluate(el=>el.open),profile.name+' place did not open: '+id);
   assert(await place.locator('dd').count()===4,profile.name+' missing evidence limits: '+id);
   const states=await place.locator('dd').allTextContents();
   assert(states.filter(s=>s==='Unknown').length===3&&states.includes('Not established'),profile.name+' unsupported site conclusion: '+id);
   const sources=await place.locator('a[href^="https://"]').count();
   assert(sources>=1,profile.name+' missing official source: '+id);
   await summary.click();
   assert(!(await place.evaluate(el=>el.open)),profile.name+' place did not close: '+id);
   await summary.click();
   checkedPlaces.push({id,states,official_source_links:sources});
  }
  const resolved=await community.locator('a[href="../rewards/"]').first().evaluate(el=>new URL(el.href).pathname);
  assert(resolved==='/rewards/',profile.name+' incorrect rewards link resolution');
  const communityWidth=await page.evaluate(()=>({viewport:innerWidth,document:document.documentElement.scrollWidth}));
  assert(communityWidth.document<=communityWidth.viewport+3,profile.name+' expanded community overflow');
  await community.locator('[data-place-id="yakima-convention-center"] > summary').scrollIntoViewIfNeeded();
  await page.screenshot({path:output+'/'+profile.name+'-community.png',animations:'disabled',timeout:10000});
  receipt.community_checks??=[];
  receipt.community_checks.push({profile:profile.name,places:checkedPlaces,rewards_path:resolved,width:communityWidth,status:'PASS',screenshot:profile.name+'-community.png',scope:'Disclosure controls and source links only; no live parcel or partner verification'});
  await page.screenshot({path:output+'/'+profile.name+'-normal.png',animations:'disabled',timeout:10000});
  await page.locator('#em-increase').click();
  await page.waitForFunction(()=>document.querySelector('#em-zoom-label')?.textContent?.includes('6'));
  const zoomLevel=await page.locator('#em-zoom-label').textContent();
  await page.locator('#em-layer-toggle').uncheck();
  await page.waitForFunction(()=>document.querySelectorAll('.em-marker').length===0&&document.querySelector('#em-groups')?.textContent==='Off');
  const off=await page.locator('#em-list').innerText();
  assert(off.includes('layer is off'),profile.name+' layer off state not communicated');
  await page.locator('#em-layer-toggle').check();
  await page.waitForFunction(()=>document.querySelector('#em-count')?.textContent==='3');
  sourceDown=true;
  await page.locator('#em-refresh').click();
  await page.waitForFunction(()=>document.querySelector('#em-source')?.dataset.state==='unavailable');
  const failure=await page.evaluate(()=>({
   count:document.querySelector('#em-count')?.textContent,
   marker_count:document.querySelectorAll('.em-marker').length,
   source:document.querySelector('#em-source')?.innerText?.trim(),
   list:document.querySelector('#em-list')?.innerText?.trim()
  }));
  assert(failure.count==='—',profile.name+' displayed stale numeric count during upstream outage');
  assert(failure.marker_count===0,profile.name+' retained incident markers after source failure');
  assert(failure.list.includes('cleared'),profile.name+' missing fail-closed explanation');
  assert(errors.length===0,profile.name+' JavaScript page exceptions: '+errors.join('; '));
  await page.screenshot({path:output+'/'+profile.name+'-source-unavailable.png',animations:'disabled',timeout:10000});
  receipt.scenarios.push({profile:profile.name,status:'PASS',initial,zoomLevel,layerOffCommunicated:true,
   unavailable:failure,uncaught_page_errors:errors,
   screenshot_normal:profile.name+'-normal.png',
   screenshot_unavailable:profile.name+'-source-unavailable.png'});
  await context.close();
 }

 // Test the exact GitHub Pages *subpath* with the production HTML and asset files.
 // Mock only transport, not the normalizer: direct NIFC browser mode uses the
 // identical source adapter shipped by the first-party Forge server.
 {
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const page=await context.newPage();
  page.setDefaultTimeout(16000);
  const pageErrors=[];
  page.on('pageerror',e=>pageErrors.push(String(e.message)));
  const files=new Set(['index.html','app.js','style.css','incident-source.mjs','pnw-land.geojson']);
  await page.route('https://jgaethle10.github.io/forge-operator/evermaps/**',async route=>{
   const name=new URL(route.request().url()).pathname.replace('/forge-operator/evermaps/','')||'index.html';
   if(!files.has(name)){await route.fulfill({status:404,body:'No such preview file'});return;}
   const content=await readFile(resolve('public/evermaps',name));
   const contentType=name.endsWith('.mjs')||name.endsWith('.js')?'application/javascript':
    name.endsWith('.css')?'text/css':name.endsWith('.json')?'application/json':'text/html';
   await route.fulfill({status:200,body:content,contentType});
  });
  await page.route('https://tile.openstreetmap.org/**',route=>route.abort('failed'));
  let directSourceDown=false,directCalls=0;
  await page.route('https://services3.arcgis.com/**',async route=>{
   directCalls++;
   const features=fixture.records.map(r=>({
    attributes:{IncidentTypeCategory:'WF',IrwinID:r.incident_id,IncidentName:r.name,
     ModifiedOnDateTime_dt:Date.parse(r.modified_at_utc),FireOutDateTime:null,
     IncidentSize:r.reported_acres,PercentContained:r.reported_containment_percent,POOState:'US-WA'},
    geometry:{x:r.longitude,y:r.latitude}
   }));
   await route.fulfill({
    status:directSourceDown?503:200,contentType:'application/json',
    headers:{'access-control-allow-origin':'*'},
    body:JSON.stringify(directSourceDown?{error:{code:503,message:'Upstream outage'}}:{features})
   });
  });
  let forbiddenApiCalls=0;
  await page.route('https://jgaethle10.github.io/api/evermaps/**',async route=>{
   forbiddenApiCalls++;await route.fulfill({status:503,body:'No backend on Pages'});
  });
  const response=await page.goto('https://jgaethle10.github.io/forge-operator/evermaps/',{waitUntil:'domcontentloaded',timeout:18000});
  assert(response?.status()===200,'Pages subpath did not load');
  await page.waitForFunction(()=>document.querySelector('#em-count')?.textContent==='3',{timeout:17000});
  await page.waitForFunction(()=>document.querySelector('#em-fallback')?.dataset.source==='natural-earth-50m-public-domain',{timeout:14000});
  const initial=await page.evaluate(()=>({
   count:document.querySelector('#em-count')?.textContent,
   path:location.pathname,
   source:document.querySelector('#em-fetched')?.textContent,
   markers:document.querySelectorAll('.em-marker').length,
   noindex:document.querySelector('meta[name="robots"]')?.content==='noindex,nofollow',
   fallback:document.querySelector('#em-fallback')?.dataset.source,
   width:innerWidth,scrollWidth:document.documentElement.scrollWidth
  }));
  assert(initial.path==='/forge-operator/evermaps/','Wrong Pages subpath');
  assert(initial.source.includes('NIFC direct staging'),'Pages incorrectly claims Forge API transport');
  assert(initial.markers>0&&initial.fallback==='natural-earth-50m-public-domain','Pages has no geographic or incident data');
  assert(initial.noindex&&initial.scrollWidth<=initial.width+3,'Pages exceeds mobile width or is indexable');
  assert(directCalls===1&&forbiddenApiCalls===0,'Pages must use direct read-only NIFC, never an unavailable first-party backend');
  const badge=await page.evaluate(()=>{
   const el=document.createElement('div');el.id='em-qa-pages-fixture';
   el.textContent='SYNTHETIC PAGES-STAGING QA · NO REAL FIRE CLAIMS';
   el.style.cssText='position:absolute;z-index:50;top:12px;right:12px;background:#533719ed;color:#fff4df;border:1px solid #ffd58d;border-radius:8px;padding:8px;font-size:10px;font-weight:800;max-width:260px';
   document.querySelector('#em-map').append(el);return !!el;
  });
  assert(badge,'Pages staging screenshot lacked synthetic warning');
  await page.screenshot({path:output+'/pages-subpath-synthetic.png',animations:'disabled',timeout:10000});
  directSourceDown=true;
  await page.locator('#em-refresh').click();
  await page.waitForFunction(()=>document.querySelector('#em-source')?.dataset.state==='unavailable');
  const failed=await page.evaluate(()=>({
   records:document.querySelector('#em-count')?.textContent,
   markers:document.querySelectorAll('.em-marker').length
  }));
  assert(failed.records==='—'&&failed.markers===0,'Direct-source outage retained stale incident data');
  assert(pageErrors.length===0,'Pages script exceptions '+pageErrors.join('; '));
  receipt.scenarios.push({profile:'github-pages-subpath-synthetic',status:'PASS',initial,
   unavailable:{marker_count:failed.markers},uncaught_page_errors:pageErrors,
   screenshot_normal:'pages-subpath-synthetic.png',
   notice:'Preview route simulated locally; NOT external GitHub Pages hosting proof'});
  await context.close();
 }
 receipt.status='PASS';
}catch(error){
 receipt.status='BLOCKED';
 receipt.error=String(error?.message||error).slice(0,1000);
 process.exitCode=1;
}finally{
 await browser?.close().catch(()=>{});
 await writeFile(output+'/receipt.json',JSON.stringify(receipt,null,2)+'\n');
 console.log(JSON.stringify({schema:receipt.schema,status:receipt.status,scenarios:receipt.scenarios.map(x=>({profile:x.profile,status:x.status,markers:x.initial.markers,overflow:x.initial.document_width>x.initial.width+3,unavailableMarkers:x.unavailable.marker_count})),error:receipt.error||null}));
}
