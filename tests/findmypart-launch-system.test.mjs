import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startFabricLocalRuntime } from '../systemia/mcp/fabric-local-runtime.mjs';

const landing=fs.readFileSync('public/findmypart/index.html','utf8');
const mark=fs.readFileSync('public/findmypart/brand/mark.svg','utf8');
const art=fs.readFileSync('public/findmypart/brand/launch-landscape.svg','utf8');
const story=fs.readFileSync('public/findmypart/brand/launch-portrait.svg','utf8');
const wordmark=fs.readFileSync('public/findmypart/brand/wordmark.svg','utf8');

test('practical orange blue black identity is consistent across customer surfaces',()=>{
  assert.match(landing,/<title>FindMyPart \| No more waste\. We source the solution\.<\/title>/);
  assert.match(landing,/--ink:#151c25/);
  assert.match(landing,/--orange:#f16b27/);
  assert.match(landing,/--blue:#2565a3/);
  assert.match(landing,/--paper:#fff/);
  assert.match(landing,/class="hero-photo"/);
  assert.match(landing,/brand\/hero-gear.jpg/);
  assert.doesNotMatch(landing,/class="diagram"|aria-label="FindMyPart locator"/);
  assert.doesNotMatch(landing,/testimonials?|They found a discontinued controller/i);
  for(const asset of [mark,art,story,wordmark]){
    assert.match(asset,/^<svg /);
    assert.match(asset,/role="img"/);
    assert.match(asset,/<title/);
    assert.doesNotMatch(asset,/<script|<foreignObject|(?:href|xlink:href)=["']https?:\/\//i);
    assert.doesNotMatch(asset,/#7358eb|#a38cff|#caf1ad/i,'obsolete brand colors should not reappear');
  }
  assert.match(mark,/viewBox="0 0 256 256"/);
  assert.match(art,/viewBox="0 0 1200 628"/);
  assert.match(story,/viewBox="0 0 1080 1350"/);
});

test('working-customer homepage is genuinely short and action focused',()=>{
  assert.match(landing,/For the part nobody can find/);
  assert.match(landing,/No more waste\./);
  assert.match(landing,/We source the solution\./);
  assert.match(landing,/Search parts free/);
  assert.ok(landing.includes('href="/findmypart/search/"'));
  assert.match(landing,/Need us to investigate instead/);
  assert.match(landing,/How it works/);
  assert.match(landing,/A simpler way past the dead end/);
  assert.match(landing,/We dig into it/);
  assert.match(landing,/Get a clear next step/);
  assert.match(landing,/Not sure which hunt fits\?/);
  assert.match(landing,/No subscription/);
  const descriptions=(landing.match(/<article class="step">/g)||[]).length;
  assert.equal(descriptions,3,'only three customer-visible steps');
  assert.doesNotMatch(landing,/STAGE 0[1-6]|six-stage sourcing|SYSTEMIA COMMAND|RAVEN NEXUS/i);
  assert.doesNotMatch(landing,/base44\.app|checkout\.stripe\.com|buy\.stripe\.com/i);
  assert.match(landing,/<form id="part-request-form"[^>]*method="post" action="\/api\/findmypart\/inquiry"/);
  assert.match(landing,/class="request-backup"/);
  assert.match(landing,/request-backup-primary/);
  assert.match(landing,/<script type="module" src="\/findmypart\/app\.mjs"><\/script>/);
  assert.doesNotMatch(landing,/<iframe/i);
  assert.ok(landing.length<16000,'customer page should remain compact');
});

test('three visible offer prices, simple lead action and no false proof',()=>{
  for(const price of ['$19','$49','$99'])assert.ok(landing.includes(price),price);
  for(const name of ['Quick Hunt','Deep Hunt','Rescue Hunt'])assert.ok(landing.includes(name));
  assert.equal((landing.match(/class="price-card/g)||[]).length,3);
  const priceSection=landing.slice(landing.indexOf('<section id="pricing">'),landing.indexOf('</section>',landing.indexOf('<section id="pricing">')));
  assert.doesNotMatch(priceSection,/class="btn primary"|href="\/api\/offers/,'No checkout button in each tier before customer scope');
  assert.match(landing,/research, not a replacement part/i);
  assert.match(landing,/not guaranteed/);
  assert.match(landing,/href="\/findmypart\/sample-report\/"/);
  assert.match(landing,/mailto:jessegaethle10@gmail\.com\?subject=FindMyPart/);
  for(const field of ['part_description','equipment_context','email','consent'])assert.ok(landing.includes('name="'+field+'"'));
  assert.match(landing,/type="submit">Send my part request/);
  assert.match(landing,/No payment needed to send your request/);
  assert.equal((landing.match(/href="mailto:/g)||[]).length,1,'one buyer-controlled message action');
  assert.equal((landing.match(/href="#request"/g)||[]).length,2,'repeated primary action routes to the same destination');
});

test('mobile is legible, accessible, inert and explicitly held from indexing',()=>{
  assert.match(landing,/<meta name="robots" content="noindex,nofollow">/);
  assert.match(landing,/<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(landing,/@media\(max-width:600px\)/);
  assert.match(landing,/@media\(prefers-reduced-motion:reduce\)/);
  assert.match(landing,/a:focus-visible/);
  assert.match(landing,/<nav .*aria-label="Main navigation"/);
  assert.doesNotMatch(landing,/<img [^>]+src="https?:/i);
  assert.match(landing,/role="status" aria-live="polite"/);
});

test('owned Fabric serves exact FindMyPart site and art as GET/HEAD read-only, noindex',async()=>{
 const runtime=await startFabricLocalRuntime({host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false});
 try{
   for(const route of ['/findmypart','/findmypart/','/findmypart/index.html']){
     const res=await fetch(runtime.url+route);
     assert.equal(res.status,200,route);
     assert.match(res.headers.get('content-type')||'',/text\/html/);
     assert.match(res.headers.get('x-robots-tag')||'',/noindex/);
     assert.match(res.headers.get('content-security-policy')||'',/form-action 'none'/);
     assert.match(await res.text(),/No more waste\./);
   }
   // Exercise the real browser journey: the homepage link, HTML and every module import.
   const searchHtml=fs.readFileSync('public/findmypart/search/index.html','utf8');
   assert.match(searchHtml,/No more waste\./);
   assert.match(searchHtml,/We source the solution\./);
   assert.match(searchHtml,/src="\/findmypart\/search\/app\.mjs"/);
   for(const route of ['/findmypart/search','/findmypart/search/','/findmypart/search/index.html']){
     const res=await fetch(runtime.url+route);
     assert.equal(res.status,200,route);
     assert.match(res.headers.get('content-type')||'',/text\/html/);
     assert.match(res.headers.get('x-robots-tag')||'',/noindex/);
     assert.match(res.headers.get('x-content-type-options')||'',/nosniff/);
     assert.match(await res.text(),/id="search-form"/);
   }
   for(const [name,token] of [
     ['app.mjs',"from './engine.mjs'"],
     ['engine.mjs','analyzePartQuery'],
     ['candidates.mjs','candidateFromInput'],
     ['recovery-links.mjs','recoveryResearchLinks']
   ]){
     const route='/findmypart/search/'+name;
     const res=await fetch(runtime.url+route);
     assert.equal(res.status,200,route);
     assert.match(res.headers.get('content-type')||'',/text\/javascript/);
     assert.match(res.headers.get('x-robots-tag')||'',/noindex/);
     assert.match(res.headers.get('x-content-type-options')||'',/nosniff/);
     assert.ok((await res.text()).includes(token),route);
     const head=await fetch(runtime.url+route,{method:'HEAD'});
     assert.equal(head.status,200,route+' HEAD');
     assert.equal((await head.text()).length,0);
     const post=await fetch(runtime.url+route,{method:'POST'});
     assert.equal(post.status,405,route+' POST');
   }
   assert.equal((await fetch(runtime.url+'/findmypart/search/not-in-allowlist.mjs')).status,404);
   const sample=await fetch(runtime.url+'/findmypart/sample-report/');
   assert.equal(sample.status,200);
   assert.match(await sample.text(),/NOT A REAL HUNT OR SUPPLIER QUOTE/);
   assert.match(sample.headers.get('x-robots-tag')||'',/noindex/);
   const app=await fetch(runtime.url+'/findmypart/app.mjs');
   assert.equal(app.status,200);
   assert.match(app.headers.get('content-type')||'',/text\/javascript/);
   const code=await app.text();
   assert.match(code,/api\/findmypart\/inquiry/);
   assert.match(code,/api\/findmypart\/readiness/);
   assert.match(code,/form.hidden=true/);
   const h=await fetch(runtime.url+'/findmypart/',{method:'HEAD'});
   assert.equal(h.status,200);
   assert.equal((await h.text()).length,0);
   const hero=await fetch(runtime.url+'/findmypart/brand/hero-gear.jpg');
   assert.equal(hero.status,200);
   assert.match(hero.headers.get('content-type')||'',/image\/jpeg/);
   assert.match(hero.headers.get('x-robots-tag')||'',/noindex/);
   const imageBytes=Buffer.from(await hero.arrayBuffer());
   assert.equal(imageBytes[0],0xff);
   assert.equal(imageBytes[1],0xd8);
   for(const name of ['mark.svg','wordmark.svg','launch-landscape.svg','launch-portrait.svg']){
     const r=await fetch(runtime.url+'/findmypart/brand/'+name);
     assert.equal(r.status,200,name);
     assert.match(r.headers.get('content-type')||'',/image\/svg\+xml/);
     assert.match(await r.text(),/^<svg /);
   }
   const post=await fetch(runtime.url+'/findmypart/',{method:'POST'});
   assert.equal(post.status,405);
   assert.equal((await post.json()).error,'findmypart_public_route_read_only');
   assert.equal((await fetch(runtime.url+'/findmypart/brand/not-found.svg')).status,404);
 }finally{await runtime.close()}
});

test('Systemia machine launch manifest cannot falsely announce production readiness',()=>{
 const m=JSON.parse(fs.readFileSync('systemia/launch/findmypart-launch-readiness.json','utf8'));
 assert.equal(m.launch_permission,false);
 assert.equal(m.release_phase,'STAGED_NOT_PUBLICLY_RELEASED');
 assert.equal(m.operational_rules.owned_only,true);
 assert.equal(m.operational_rules.collect_live_payments,false);
 assert.equal(m.operational_rules.publish_ads,false);
 assert.equal(m.offers.length,3);
 assert.deepEqual(m.offers.map(x=>x.amount_cents),[1900,4900,9900]);
 assert.ok(m.checks.some(x=>x.id==='settlement'&&x.state==='unverified'));
 assert.ok(m.checks.some(x=>x.id==='real_fulfillment'&&x.state==='unverified'));
 assert.ok(m.checks.some(x=>x.id==='distribution_authority'&&x.state==='held'));
 assert.equal(m.no_live_metrics_claimed,true);
 const o=m.observed_runtime_proof;
 assert.equal(o.source,'owner_nextgen_read_only_get_probe');
 assert.equal(o.public_pages_exact_sha_verified,6);
 assert.equal(o.public_intake_available,true);
 assert.equal(o.public_asset_noindex,true);
 assert.equal(o.synthetic_or_real_post_tested_in_this_readback,false);
 assert.equal(o.edge_private_lead_storage_access_from_nextgen_verified,false);
 assert.equal(o.findmypart_owner_inbox_binding_status,'held_no_owner_private_inbox_binding');
 assert.equal(o.new_company_heartbeat_three_consecutive_cycles_verified,true);
 assert.deepEqual(o.new_company_heartbeat_latest_three_spacing_seconds,[300,300]);
 assert.equal(o.verified_buyer_submissions,null);
 assert.equal(o.verified_payments,null);
 assert.equal(o.verified_fulfillment,null);
 assert.equal(m.checks.find(x=>x.id==='consented_customer_inquiry').state,'public_get_readiness_true_real_inquiry_unverified');
 assert.equal(m.checks.find(x=>x.id==='web_route').state,'public_noindex_get_and_exact_source_sha_verified');
});
