import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';
import {visualCustodyFingerprint} from '../systemia/mcp/fabric-visual-recovery.mjs';
import {materializeVisualBundle} from '../systemia/mcp/fabric-visual-materialization.mjs';
import {openSignedRasterDelivery,rasterGrantSigningBytes} from '../systemia/mcp/fabric-visual-signed-raster-delivery.mjs';

const origin='https://fixture.invalid/visuals';
const campaign=JSON.parse(fs.readFileSync(new URL('../systemia/graphics-command/campaigns/website-audit-attention.json',import.meta.url),'utf8'));
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2sAAAAASUVORK5CYII=','base64');
async function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-raster-http-'));
 let reader,server;
 const sessions=[];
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
  const storeId='fixture-store';
  const checkpoint={storeId,origin,sequence:9,fingerprint:visualCustodyFingerprint(before,origin)};
  const keys=crypto.generateKeyPairSync('ed25519');
  const publicKeyPem=keys.publicKey.export({format:'pem',type:'spki'});
  let now=100000;
  const body={schema:'evercraft.visual-raster-delivery-grant.v1',storeId,origin,sequence:checkpoint.sequence,
   fingerprint:checkpoint.fingerprint,notBeforeMs:90000,expiresAtMs:110000,
   assets:[{path:asset,sha256:before.files.find(f=>f.path===asset).sha256}]};
  const sign=(b=body,key=keys.privateKey)=>({body:b,signature:crypto.sign(null,rasterGrantSigningBytes(b),key).toString('base64')});
  const grant=sign();
  const open=overrides=>{const s=openSignedRasterDelivery({...options,storeId,checkpoint,publicKeyPem,grant,clock:()=>now,...overrides});sessions.push(s);return s;};
  reader=open();assert.equal(reader.canDeliver,true,reader.status);
  const handle=reader.handle;
  server=http.createServer((req,res)=>{if(!handle(req,res)){res.writeHead(404);res.end();}});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const request=(url,method='GET',headers={})=>new Promise((resolve,reject)=>{
   // Raw path avoids URL normalization hiding traversal tests.
   const req=http.request({hostname:'127.0.0.1',port:server.address().port,path:url,method,headers},res=>{
    const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,data:Buffer.concat(chunks)}));
   });req.on('error',reject);req.setTimeout(5000,()=>req.destroy(Error('fixture timeout')));req.end();
  });
  return await fn({request,reader,file,asset,disguised,svg,before,inventory,open,body,sign,grant,checkpoint,setNow:v=>{now=v;}});
 }finally{
  try{if(server?.listening)await new Promise(resolve=>server.close(resolve));}finally{for(const s of sessions)s.close();fs.rmSync(root,{recursive:true,force:true});}
 }
}

test('signed exact checkpoint grant serves approved raster but no other file',()=>fixture(async f=>{
 const r=await f.request('/visuals/'+f.asset);assert.equal(r.status,200);assert.deepEqual(r.data,png);
 assert.equal(f.reader.publicationAuthority,false);
 assert.equal((await f.request('/visuals/'+f.svg)).status,404);
 assert.equal((await f.request('/visuals/'+f.disguised)).status,404);
 assert.deepEqual(f.inventory().files,f.before.files);
}));
test('missing grant, forged signature and wrong trusted key never admit delivery',()=>fixture(async f=>{
 f.reader.close();
 assert.equal(f.open({grant:undefined}).status,'grant_invalid');
 const signature=f.grant.signature;
 assert.equal(f.open({grant:{...f.grant,signature:(signature[0]==='A'?'B':'A')+signature.slice(1)}}).status,'signature_invalid');
 const key=crypto.generateKeyPairSync('ed25519').publicKey.export({format:'pem',type:'spki'});
 assert.equal(f.open({publicKeyPem:key}).status,'signature_invalid');
 assert.equal(f.open({publicKeyPem:undefined}).status,'trusted_key_required');
 assert.equal(f.open().canDeliver,true);
}));
test('grant cannot cross store, origin, sequence or independently pinned custody',()=>fixture(async f=>{
 f.reader.close();
 for(const body of [{...f.body,storeId:'other-store'},{...f.body,origin:'https://other.invalid/visuals'},{...f.body,sequence:10},{...f.body,fingerprint:'0'.repeat(64)}]){
  assert.equal(f.open({grant:f.sign(body)}).status,'grant_scope_mismatch');
 }
 assert.equal(f.open({checkpoint:undefined}).status,'trusted_checkpoint_required');
 assert.equal(f.open({checkpoint:{...f.checkpoint,sequence:10}}).status,'grant_scope_mismatch');
}));
test('grant time window is bounded; expiry and backward clock movement latch denial',()=>fixture(async f=>{
 const url='/visuals/'+f.asset;
 f.setNow(110000);assert.equal((await f.request(url)).status,503);
 f.setNow(100000);assert.equal((await f.request(url)).status,503);
 f.reader.close();
 f.setNow(89999);assert.equal(f.open().status,'grant_not_current');
 f.setNow(110000);assert.equal(f.open().status,'grant_not_current');
 f.setNow(100000);const s=f.open();assert.equal(s.canDeliver,true);
 f.setNow(99999);
 // Exercise the new session directly with a minimal response sink.
 let status;const res={writeHead(v){status=v;},end(){}};
 s.handle({url,method:'GET',headers:{}},res);assert.equal(status,503);
 f.setNow(100001);s.handle({url,method:'GET',headers:{}},res);assert.equal(status,503);
 assert.throws(()=>rasterGrantSigningBytes({...f.body,expiresAtMs:f.body.notBeforeMs+86400001}),/grant_invalid/);
}));
test('signed wrong asset digest, SVG and duplicate paths fail closed; valid grant retains lease',()=>fixture(async f=>{
 assert.equal(f.open().status,'standby');
 f.reader.close();
 assert.equal(f.open({grant:f.sign({...f.body,assets:[{...f.body.assets[0],sha256:'0'.repeat(64)}]})}).status,'asset_authorization_mismatch');
 assert.throws(()=>rasterGrantSigningBytes({...f.body,assets:[{...f.body.assets[0],path:f.svg}]}),/grant_invalid/);
 assert.throws(()=>rasterGrantSigningBytes({...f.body,assets:[...f.body.assets,...f.body.assets]}),/grant_invalid/);
 const successor=f.open();assert.equal(successor.canDeliver,true);
 assert.deepEqual(f.inventory().files,f.before.files);
}));
