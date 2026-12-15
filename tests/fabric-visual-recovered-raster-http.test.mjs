import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint} from '../systemia/mcp/fabric-visual-recovery.mjs';
import {materializeVisualBundle} from '../systemia/mcp/fabric-visual-materialization.mjs';
import {openRecoveredVisualAssets} from '../systemia/mcp/fabric-visual-recovered-assets.mjs';
import {createRecoveredRasterHandler} from '../systemia/mcp/fabric-visual-recovered-raster-http.mjs';

const origin='https://fixture.invalid/visuals';
const campaign=JSON.parse(fs.readFileSync(new URL('../systemia/graphics-command/campaigns/website-audit-attention.json',import.meta.url),'utf8'));
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2sAAAAASUVORK5CYII=','base64');
async function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-raster-http-'));
 let reader,server;
 try{
  const authority=path.join(root,'authority');fs.mkdirSync(authority);fs.chmodSync(authority,0o755);
  const lockPath=path.join(authority,'visual.lock');fs.writeFileSync(lockPath,'');fs.chmodSync(lockPath,0o644);
  const stateDir=path.join(root,'state');fs.mkdirSync(stateDir,{mode:0o700});
  fs.writeFileSync(path.join(stateDir,'index.html'),'fixture landing');
  fs.writeFileSync(path.join(stateDir,'index.json'),'{"count":0}');
  const options={stateDir,origin,lockOptions:{lockPath,ownerUid:process.getuid()}};
  const inventory=()=>inspectVisualCustody(options);
  const seeded=materializeVisualBundle({...options,kind:'campaign',input:campaign,expectedFingerprint:visualCustodyFingerprint(inventory(),origin)});
  assert.equal(seeded.status,'materialized',JSON.stringify(seeded));
  const asset=campaign.slug+'/approved.png',file=path.join(stateDir,asset);
  const disguised=campaign.slug+'/disguised.png',svg=campaign.slug+'/poster-feed.svg';
  // Explicit synthetic additions before the independently pinned test inventory.
  fs.writeFileSync(file,png);fs.writeFileSync(path.join(stateDir,disguised),'<svg xmlns="http://www.w3.org/2000/svg"><script>fixture</script></svg>');
  fs.writeFileSync(path.join(stateDir,campaign.slug,'unapproved.png'),png);
  const before=inventory();assert.equal(before.ok,true);
  const allowedAssets=[asset,disguised,svg].map(name=>({path:name,sha256:before.files.find(f=>f.path===name).sha256}));
  reader=openRecoveredVisualAssets({...options,expectedFingerprint:visualCustodyFingerprint(before,origin),allowedAssets});
  assert.equal(reader.canRead,true);
  const handle=createRecoveredRasterHandler(reader);
  server=http.createServer((req,res)=>{if(!handle(req,res)){res.writeHead(404);res.end();}});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const request=(url,method='GET',headers={})=>new Promise((resolve,reject)=>{
   // Raw path avoids URL normalization hiding traversal tests.
   const req=http.request({hostname:'127.0.0.1',port:server.address().port,path:url,method,headers},res=>{
    const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,data:Buffer.concat(chunks)}));
   });req.on('error',reject);req.setTimeout(5000,()=>req.destroy(Error('fixture timeout')));req.end();
  });
  return await fn({request,reader,file,asset,disguised,svg,before,inventory});
 }finally{
  try{if(server?.listening)await new Promise(resolve=>server.close(resolve));}finally{reader?.close();fs.rmSync(root,{recursive:true,force:true});}
 }
}
test('approved PNG GET and HEAD expose exact bytes with restricted response headers',()=>fixture(async f=>{
 const url='/visuals/'+f.asset;
 const r=await f.request(url);
 assert.equal(r.status,200);assert.deepEqual(r.data,png);
 assert.equal(r.headers['content-type'],'image/png');assert.equal(Number(r.headers['content-length']),png.length);
 assert.equal(r.headers['cache-control'],'no-store');assert.equal(r.headers['x-content-type-options'],'nosniff');
 assert.match(r.headers['content-security-policy'],/sandbox/);
 assert.equal(r.headers['x-robots-tag'],'noindex, nofollow, noarchive');
 assert.equal(r.headers['cross-origin-resource-policy'],'same-origin');
 const head=await f.request(url,'HEAD');assert.equal(head.status,200);assert.equal(head.data.length,0);
 assert.equal(Number(head.headers['content-length']),png.length);
 assert.deepEqual(f.inventory().files,f.before.files);
}));
test('approved SVG, disguised active content and unapproved raster never reach HTTP clients',()=>fixture(async f=>{
 for(const [name,status] of [[f.svg,404],[f.disguised,503],[campaign.slug+'/unapproved.png',404]]){
  const r=await f.request('/visuals/'+name);assert.equal(r.status,status,name);assert.equal(r.data.length,0);
 }
}));
test('raw traversal, encoded paths, query variants, indexes and mutation requests fail closed',()=>fixture(async f=>{
 for(const name of ['/visuals/','/visuals/index.json','/visuals/'+campaign.slug+'/motion.html','/visuals/'+campaign.slug+'/../approved.png','/visuals/'+campaign.slug+'/%61pproved.png','/visuals/'+f.asset+'?download=1']){
  const r=await f.request(name);assert.equal(r.status,404,name);assert.equal(r.data.length,0);
 }
 for(const method of ['POST','PUT','DELETE','OPTIONS']){
  const r=await f.request('/visuals/'+f.asset,method);assert.equal(r.status,405);assert.equal(r.headers.allow,'GET, HEAD');
 }
}));
test('range and conditional requests cannot bypass exact-byte delivery',()=>fixture(async f=>{
 const url='/visuals/'+f.asset;
 assert.equal((await f.request(url,'GET',{range:'bytes=0-7'})).status,416);
 assert.equal((await f.request(url,'GET',{'if-none-match':'*'})).status,400);
 assert.equal((await f.request(url,'HEAD',{'if-modified-since':'Wed, 01 Jan 2025 00:00:00 GMT'})).status,400);
}));
test('altered bytes and closed reader fail without disclosing data',()=>fixture(async f=>{
 const changed=Buffer.from(png);changed[changed.length-1]^=1;fs.writeFileSync(f.file,changed);
 const url='/visuals/'+f.asset;
 let r=await f.request(url);assert.equal(r.status,503);assert.equal(r.data.length,0);
 fs.writeFileSync(f.file,png);assert.equal((await f.request(url)).status,200);
 f.reader.close();r=await f.request(url);assert.equal(r.status,503);assert.equal(r.data.length,0);
 assert.deepEqual(f.inventory().files,f.before.files);
}));
