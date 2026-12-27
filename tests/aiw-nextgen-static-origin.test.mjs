import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {
 AIW_PUBLIC_FILES, AIW_BRAND_SHA, AIW_RELEASE_NAME,
 createAiWOriginServer,verifyAiWOriginRelease
} from '../systemia/infrastructure-watch/aiw-nextgen-static-origin.mjs';

const data = {
 'index.html':'<!doctype html><html><body>AIW fixture map</body></html>',
 'about.html':'<html><body>methods</body></html>',
 'robots.txt':'User-agent: *\n',
 'data/states.json':'{"states":[]}',
 'data/states.geojson':'{"type":"FeatureCollection","features":[]}',
 'data/wa-summary.json':'{"records":8619,"conditions":{"P":403}}',
 'data/wa-bridges.json':'{"bridges":[]}',
 'vendor/leaflet.js':'// leaflet safe fixture',
 'vendor/leaflet.css':'/* leaflet safe fixture */',
 'vendor/LEAFLET-LICENSE':'Leaflet license test',
 'vendor/US-ATLAS-LICENSE':'Atlas license test',
};
const sha = b=>createHash('sha256').update(b).digest('hex');
function fixture(){
 const p=fs.mkdtempSync(path.join(os.tmpdir(),'aiw-static-origin-test-'));
 for(const [name,contents] of Object.entries(data)){
  const target=path.join(p,name);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.writeFileSync(target,contents);
 }
 return p;
}
async function withOrigin(body){
 const root=fixture();
 const server=createAiWOriginServer({
  root, fileHashes:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,sha(Buffer.from(v))]))
 });
 try{
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  await body({url:'http://127.0.0.1:'+server.address().port,root});
 }finally{
  await new Promise(res=>server.close(res));
  fs.rmSync(root,{recursive:true,force:true});
 }
}

test('AIW resident origin is registered but disabled absent explicit owner environment',()=>{
 const services=JSON.parse(fs.readFileSync('systemia/core/resident-services.json'));
 const entry=services.services.find(s=>s.service_key==='aiw-nextgen-static-origin');
 assert.equal(entry.mode,'resident');
 assert.equal(entry.optional_when_unconfigured,true);
 assert.equal(entry.env_args['--site-root'],'SYSTEMIA_AIW_ORIGIN_SITE_ROOT');
 assert.equal(entry.env_args['--state-dir'],'SYSTEMIA_AIW_ORIGIN_STATE_DIR');
 assert.equal(entry.optional_env_args['--admit-wsl-nat-listener'],'SYSTEMIA_AIW_ORIGIN_WSL_NAT_ADMITTED');
 const manifest=JSON.parse(fs.readFileSync('systemia/infrastructure-watch/aiw-nextgen-static-origin.workflow.json'));
 assert.equal(manifest.authority.router,false);
 assert.equal(manifest.authority.windows_firewall,false);
 assert.equal(manifest.authority.automatic_site_publication,false);
 assert.equal(AIW_PUBLIC_FILES.length,11);
 assert.equal(AIW_BRAND_SHA.length,64);
 assert.match(AIW_RELEASE_NAME,/evercraft-brand-v2$/);
});

test('AIW exact path static server provides safe public content and no filesystem listings',async()=>{
 await withOrigin(async({url})=>{
  for(const route of ['/','/infrastructure-watch/']){
   const r=await fetch(url+route);
   assert.equal(r.status,200);
   assert.match(await r.text(),/AIW fixture map/);
   assert.equal(r.headers.get('x-content-type-options'),'nosniff');
   assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  }
  const deep=await fetch(url+'/infrastructure-watch/?state=WA');
  assert.equal(deep.status,200);
  assert.match(await deep.text(),/AIW fixture map/);
  const direct=await fetch(url+'/infrastructure-watch/data/wa-bridges.json');
  assert.equal(direct.status,200);
  assert.equal(direct.headers.get('content-type'),'application/json; charset=utf-8');
  assert.deepEqual(await direct.json(),{bridges:[]});
  const redirect=await fetch(url+'/infrastructure-watch',{redirect:'manual'});
  assert.equal(redirect.status,308);
  assert.equal(redirect.headers.get('location'),'/infrastructure-watch/');
  const health=await fetch(url+'/health');
  assert.equal(health.status,200);
  const receipt=await health.json();
  assert.equal(receipt.external_https_verified,false);
  assert.equal(receipt.live_public_edge,false);
  for(const route of ['/release.json','/SHA256SUMS','/.ssh/id_rsa','/systemia/core/resident-services.json','/private',
   '/infrastructure-watch/vendor/','/data/../../etc/passwd','/%2e%2e/%2e%2e/etc/passwd']){
   const r=await fetch(url+route);
   assert.equal(r.status,404,route);
  }
  const mutation=await fetch(url+'/data/states.json',{method:'POST'});
  assert.equal(mutation.status,405);
  const head=await fetch(url+'/infrastructure-watch/data/states.json',{method:'HEAD'});
  assert.equal(head.status,200);
  assert.equal(await head.text(),'');
 });
});

test('Origin refuses modified live bytes instead of serving a different release',async()=>{
 await withOrigin(async({url,root})=>{
  const original=await fetch(url+'/index.html');
  assert.equal(original.status,200);
  fs.writeFileSync(path.join(root,'index.html'),'unexpected HTML');
  const changed=await fetch(url+'/index.html');
  assert.equal(changed.status,503);
  assert.equal(await changed.text(),'Verified release unavailable');
 });
});

test('Untrusted paths cannot pretend to be the pinned NextGen public release',()=>{
 const p=fixture();
 try{
  assert.throws(()=>verifyAiWOriginRelease(p),/site_root_must_stay_in_owner_home|wrong_pinned_release/);
 }finally{fs.rmSync(p,{recursive:true,force:true})}
});
