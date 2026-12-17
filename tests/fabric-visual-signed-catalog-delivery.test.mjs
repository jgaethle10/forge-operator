import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {inspectVisualCustody} from '../systemia/mcp/fabric-visual-custody-inventory.mjs';
import {openVisualRecovery,visualCustodyFingerprint} from '../systemia/mcp/fabric-visual-recovery.mjs';
import {projectVisualCatalog,catalogGrantSigningBytes,openSignedCatalogDelivery} from '../systemia/mcp/fabric-visual-signed-catalog-delivery.mjs';

const origin='https://fixture.invalid/visuals',storeId='fixture-catalog';
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'visual-catalog-')),sessions=[];
 try{
  const stateDir=path.join(root,'state'),authority=path.join(root,'authority');
  fs.mkdirSync(stateDir,{mode:0o700});fs.mkdirSync(authority,{mode:0o755});fs.chmodSync(authority,0o755);
  const lockPath=path.join(authority,'visual.lock');fs.writeFileSync(lockPath,'',{mode:0o644});fs.chmodSync(lockPath,0o644);
  fs.writeFileSync(path.join(stateDir,'index.html'),'historical active document');
  fs.writeFileSync(path.join(stateDir,'index.json'),'{"private":"historical raw catalog"}');
  const slug='fixture-campaign',dir=path.join(stateDir,slug);fs.mkdirSync(dir,{mode:0o700});
  const core={offer:'Fixture',offerUrl:'https://private.invalid/payment',product:'Example',schema:'evercraft.commercial-attention-campaign.v1',slug,sourceRefs:['private-reference'],truthState:'synthetic_visualization'};
  const digest=sha(JSON.stringify(core));
  const assets=Object.fromEntries(['feed','social','square','story','site','motion'].map(k=>[k,origin+'/'+slug+'/fixture.svg']));
  fs.writeFileSync(path.join(dir,'fixture.svg'),'<svg xmlns="http://www.w3.org/2000/svg"/>');
  fs.writeFileSync(path.join(dir,'campaign.json'),JSON.stringify({...core,digest}));
  fs.writeFileSync(path.join(dir,'manifest.json'),JSON.stringify({schema:'evercraft.commercial-visual.manifest.v1',slug,campaignDigest:digest,publicationAuthority:false,assets}));
  const options={stateDir,origin,lockOptions:{lockPath,ownerUid:process.getuid()}};
  const inventory=()=>inspectVisualCustody(options),before=inventory();assert.equal(before.ok,true,JSON.stringify(before.issues));
  const fingerprint=visualCustodyFingerprint(before,origin),checkpoint={storeId,origin,sequence:9,fingerprint};
  const recovered=openVisualRecovery({...options,expectedFingerprint:fingerprint});
  let projection;try{assert.equal(recovered.canRecover,true);projection=projectVisualCatalog(recovered.readIndex());}finally{recovered.close();}
  const keys=crypto.generateKeyPairSync('ed25519'),publicKeyPem=keys.publicKey.export({type:'spki',format:'pem'});
  let now=1000;
  const body={schema:'evercraft.visual-catalog-delivery-grant.v1',storeId,origin,sequence:9,fingerprint,catalogSha256:sha(projection),notBeforeMs:500,expiresAtMs:2000};
  const sign=(b=body)=>({body:b,signature:crypto.sign(null,catalogGrantSigningBytes(b),keys.privateKey).toString('base64')});
  const grant=sign(),open=overrides=>{const s=openSignedCatalogDelivery({...options,storeId,checkpoint,publicKeyPem,grant,clock:()=>now,...overrides});sessions.push(s);return s;};
  const request=(s,url='/visuals/index.json',method='GET',headers={})=>{
   let status,responseHeaders,data;
   const handled=s.handle({url,method,headers},{writeHead(v,h){status=v;responseHeaders=h;},end(v){data=v;}});
   return {handled,status,headers:responseHeaders,data};
  };
  const external=()=>spawnSync('/usr/bin/flock',['-xn','-E','75',lockPath,'/bin/true'],{stdio:'ignore'}).status;
  return fn({open,request,projection,before,inventory,body,grant,sign,checkpoint,external,stateDir,setNow:v=>{now=v;}});
 }finally{for(const s of sessions)s.close();fs.rmSync(root,{recursive:true,force:true});}
}
test('exact signed projected catalog GET and HEAD never return archived raw index or payment/source fields',()=>fixture(f=>{
 const s=f.open();assert.equal(s.canDeliver,true,s.status);assert.equal(s.snapshotOnly,true);assert.equal(s.publicationAuthority,false);
 const get=f.request(s);assert.equal(get.status,200);assert.deepEqual(get.data,f.projection);
 assert.deepEqual(JSON.parse(get.data),{schema:'evercraft.visual-catalog-projection.v1',count:1,entries:[{slug:'fixture-campaign',kind:'commercial_campaign',title:'Example • Fixture'}],publicationAuthority:false});
 assert.equal(get.headers['x-content-type-options'],'nosniff');assert.equal(get.headers['cache-control'],'no-store');
 assert.ok(!get.data.toString().includes('private'));
 const head=f.request(s,undefined,'HEAD');assert.equal(head.status,200);assert.equal(head.data,undefined);assert.equal(head.headers['content-length'],get.data.length);
 assert.deepEqual(f.inventory().files,f.before.files);
}));
test('projection is bounded and deterministic; rejects duplicate or unauthorized entries',()=>{
 const entry={slug:'b',kind:'evidence_story',title:'<script>text only</script>',publicationAuthority:false};
 const index={schema:'evercraft.fabric.visual-desk-index.v1',count:2,stories:[entry,{...entry,slug:'a'}]};
 const first=projectVisualCatalog(index);assert.deepEqual(first,projectVisualCatalog({...index,stories:[...index.stories].reverse()}));
 assert.equal(JSON.parse(first).entries[0].slug,'a');
 for(const stories of [[entry,entry],[entry,{...entry,slug:'a',publicationAuthority:true}],[entry,{...entry,slug:'a',title:'bad\nvalue'}]]){
  assert.throws(()=>projectVisualCatalog({...index,stories}),/catalog_entry_invalid/);
 }
});
test('signed projection digest must match exact independently approved catalog bytes',()=>fixture(f=>{
 assert.equal(f.open({grant:f.sign({...f.body,catalogSha256:'0'.repeat(64)})}).status,'catalog_authorization_mismatch');
 assert.equal(f.external(),0);assert.equal(f.open().canDeliver,true);
}));
test('missing trust, forged signatures and cross-checkpoint grants fail closed',()=>fixture(f=>{
 assert.equal(f.open({checkpoint:undefined}).status,'trusted_checkpoint_required');
 const signature=f.grant.signature;
 assert.equal(f.open({grant:{...f.grant,signature:(signature[0]==='A'?'B':'A')+signature.slice(1)}}).status,'signature_invalid');
 assert.equal(f.open({grant:f.sign({...f.body,storeId:'other'})}).status,'grant_scope_mismatch');
 assert.equal(f.open({checkpoint:{...f.checkpoint,sequence:10}}).status,'grant_scope_mismatch');
 assert.equal(f.external(),0);
}));
test('only catalog GET and HEAD supported; query, mutation, range and conditional requests refused',()=>fixture(f=>{
 const s=f.open();assert.equal(s.canDeliver,true);
 assert.equal(f.request(s,'/visuals/index.json?x=1').status,404);
 assert.equal(f.request(s,undefined,'POST').status,405);
 assert.equal(f.request(s,undefined,'GET',{range:'bytes=0-1'}).status,416);
 assert.equal(f.request(s,undefined,'GET',{'if-none-match':'x'}).status,400);
 for(const url of ['/visuals/','/visuals/fixture-campaign/fixture.svg','/api/visuals/ingest'])assert.equal(f.request(s,url).handled,false);
}));
test('expiry, backwards clock and closure latch delivery denial',()=>fixture(f=>{
 const s=f.open();assert.equal(s.canDeliver,true);
 f.setNow(2000);assert.equal(f.request(s).status,503);f.setNow(1000);assert.equal(f.request(s).status,503);
 s.close();assert.equal(f.request(s).status,503);assert.equal(f.external(),0);
 const next=f.open();assert.equal(next.canDeliver,true);f.setNow(999);assert.equal(f.request(next).status,503);
 f.setNow(1000);assert.equal(f.request(next).status,503);
}));
test('exclusive snapshot custody, copied response buffer and explicit successor',()=>fixture(f=>{
 const s=f.open();assert.equal(s.canDeliver,true);assert.equal(f.external(),75);
 assert.equal(f.open().status,'standby');
 const res=f.request(s);res.data.fill(0);assert.deepEqual(f.request(s).data,f.projection);
 s.close();assert.equal(f.external(),0);assert.equal(f.open().canDeliver,true);
}));
test('changed archived content before session admission invalidates custody witness',()=>fixture(f=>{
 fs.appendFileSync(path.join(f.stateDir,'index.json'),'changed');
 assert.equal(f.open().status,'witness_mismatch');assert.equal(f.external(),0);
}));
