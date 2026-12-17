// Exact retained archive delivery qualification. No production mount or signing key.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import http from 'node:http';
import {verifyDerivativeRetention,snapshotDerivativeObjects} from './fabric-visual-derivative-retention.mjs';
import {openSignedDerivativeDelivery,derivativeGrantSigningBytes} from './fabric-visual-signed-derivative-delivery.mjs';
const need=(ok,reason)=>{if(!ok)throw Error(reason);};
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const route=hash=>'/visuals/derivatives/'+hash+'.png';
function request(session,url,method='GET',headers={}){
 let status,fields,data;
 const handled=session.handle({url,method,headers},{writeHead(s,h){status=s;fields=h;},end(b){data=b;}});
 return {handled,status,fields,data};
}
async function main(){
 const [root,archiveDigest,manifestDigest]=process.argv.slice(2);
 need(process.argv.length===5&&process.getuid()!==0&&Object.keys(os.networkInterfaces()).join(',')==='lo'&&os.networkInterfaces().lo.some(x=>x.address==='127.0.0.1'&&x.internal),'isolated_loopback_required');
 const before=verifyDerivativeRetention(root,archiveDigest,manifestDigest);
 need(before.logical_derivatives===36&&before.unique_objects===17&&before.stored_png_bytes===14449278,'unexpected_retained_archive');
 const raw=fs.readFileSync(path.join(root,'manifest.json'));
 need(sha(raw)===manifestDigest,'manifest_mismatch');
 const hashes=[...new Set(JSON.parse(raw).entries.map(e=>e.derivativeSha256))].sort();
 const expected=snapshotDerivativeObjects({root,archiveDigest,manifestDigest,hashes});
 const anchor={storeId:'fixture-derivatives',origin:'https://fixture.invalid/visuals',sequence:1,archiveDigest,manifestDigest};
 const key=crypto.generateKeyPairSync('ed25519'),publicKeyPem=key.publicKey.export({type:'spki',format:'pem'});
 let now=1000;
 const body={schema:'evercraft.visual-derivative-delivery-grant.v1',...anchor,notBeforeMs:500,expiresAtMs:1500,hashes};
 const sign=b=>({body:b,signature:crypto.sign(null,derivativeGrantSigningBytes(b),key.privateKey).toString('base64')});
 const options={root,anchor,publicKeyPem,grant:sign(body),clock:()=>now};
 const open=overrides=>openSignedDerivativeDelivery({...options,...overrides});
 let negative=0;
 const denied=(overrides,status)=>{
  const s=open(overrides);try{need(!s.canDeliver&&s.status===status,'unexpected_grant_admission');negative++;}finally{s.close();}
 };
 denied({anchor:undefined},'trusted_anchor_required');
 denied({grant:undefined},'grant_invalid');
 denied({grant:sign({...body,sequence:2})},'grant_scope_mismatch');
 denied({grant:sign({...body,manifestDigest:'0'.repeat(64)})},'grant_scope_mismatch');
 denied({grant:sign({...body,archiveDigest:'0'.repeat(64)})},'grant_scope_mismatch');
 denied({publicKeyPem:crypto.generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'pem'})},'signature_invalid');
 denied({grant:sign({...body,hashes:['0'.repeat(64)]})},'snapshot_rejected');
 denied({clock:()=>1500},'grant_not_current');
 const subset=open({grant:sign({...body,hashes:[hashes[0]]})});
 try{
  need(subset.canDeliver&&subset.objectCount===1&&request(subset,route(hashes[0])).status===200,'subset_denied');
  need(request(subset,route(hashes[1])).status===404,'unapproved_object_served');
 }finally{subset.close();}
 const delivery=open({});
 let server,verified=0;
 try{
  need(delivery.canDeliver&&delivery.objectCount===17&&delivery.snapshotOnly&&delivery.publicationAuthority===false,'delivery_not_admitted');
  for(const hash of hashes){
   const get=request(delivery,route(hash)),head=request(delivery,route(hash),'HEAD');
   const b=expected.get(hash).data;
   need(get.status===200&&get.data.equals(b)&&sha(get.data)===hash,'object_get_mismatch');
   need(head.status===200&&head.data===undefined&&head.fields['content-length']===b.length,'object_head_mismatch');
   need(get.fields['content-type']==='image/png'&&get.fields['cache-control']==='no-store'&&get.fields['cross-origin-resource-policy']==='same-origin','policy_mismatch');
   get.data.fill(0);need(request(delivery,route(hash)).data.equals(b),'snapshot_buffer_exposed');
  }
  for(const url of ['/visuals/derivatives','/visuals/derivatives/','/visuals/derivatives/manifest.json','/visuals/derivatives/COMPLETE.json','/visuals/derivatives/../index.json','/visuals/derivatives/%2e%2e/index.json',route(hashes[0])+'?x=1','/visuals/derivatives/'+hashes[0]+'.svg']){
   need(request(delivery,url).status===404,'excluded_route_served');
  }
  need(!request(delivery,'/visuals/index.json').handled&&!request(delivery,'/api/visuals/ingest','POST').handled,'unrelated_route_claimed');
  need(request(delivery,route(hashes[0]),'POST').status===405&&request(delivery,route(hashes[0]),'GET',{range:'bytes=0-1'}).status===416&&request(delivery,route(hashes[0]),'GET',{'if-none-match':'x'}).status===400,'request_restrictions_failed');
  server=http.createServer((req,res)=>{if(!delivery.handle(req,res)){res.writeHead(404,{'content-length':0});res.end();}});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const base='http://127.0.0.1:'+server.address().port;
  for(const hash of hashes){
   const response=await fetch(base+route(hash),{redirect:'error',signal:AbortSignal.timeout(5000)});
   const bytes=Buffer.from(await response.arrayBuffer());
   need(response.status===200&&bytes.equals(expected.get(hash).data),'http_get_mismatch');
   const head=await fetch(base+route(hash),{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(5000)});
   need(head.status===200&&Number(head.headers.get('content-length'))===bytes.length&&(await head.arrayBuffer()).byteLength===0,'http_head_mismatch');
   verified++;
  }
  need((await fetch(base+'/visuals/index.json')).status===404,'unrelated_http_route_served');
  now=1500;need(request(delivery,route(hashes[0])).status===503,'expiry_failed');
  now=1000;need(request(delivery,route(hashes[0])).status===503,'expiry_not_latched');
 }finally{
  delivery.close();
  if(server?.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
 }
 const closed=open({});need(closed.canDeliver&&request(closed,route(hashes[0])).status===200,'close_fixture_not_admitted');
 closed.close();need(request(closed,route(hashes[0])).status===503,'close_failed');
 const rollback=open({});
 try{
  now=999;need(request(rollback,route(hashes[0])).status===503,'rollback_failed');
  now=1000;need(request(rollback,route(hashes[0])).status===503,'rollback_not_latched');
 }finally{rollback.close();}
 const work=fs.mkdtempSync(path.join(os.tmpdir(),'visual-derivative-tamper-'));
 try{
  const copy=path.join(work,'copy');fs.cpSync(root,copy,{recursive:true});
  const s=open({root:copy});try{
   need(s.canDeliver,'fixture_copy_not_admitted');
   const target=path.join(copy,'objects',hashes[0]+'.png'),changed=fs.readFileSync(target);changed[changed.length-1]^=1;fs.writeFileSync(target,changed);
   need(request(s,route(hashes[0])).data.equals(expected.get(hashes[0]).data),'snapshot_changed_after_disk_mutation');
   denied({root:copy},'snapshot_rejected');
  }finally{s.close();}
 }finally{fs.rmSync(work,{recursive:true,force:true});}
 need(JSON.stringify(verifyDerivativeRetention(root,archiveDigest,manifestDigest))===JSON.stringify(before),'retained_archive_changed');
 console.log(JSON.stringify({schema:'evercraft.visual-signed-derivative-delivery-proof.v1',status:'PASS',logical_derivatives:36,unique_objects:17,
  actual_http_get_head_verified:verified,served_png_bytes:before.stored_png_bytes,negative_admissions_denied:negative,subset_scope_verified:true,
  copied_buffers_verified:true,immutable_snapshot_verified:true,tampered_copy_restart_denied:true,expiry_rollback_close_verified:true,
  retained_archive_readback_verified:true,fixture_signer_only:true,isolated_loopback_listener_started:true,
  production_signing_verified:false,derivative_presentation_integration:false,legacy_motion_parity:false,publication_authority:false,production_mutations:0,cutover_authorized:false},null,2));
}
try{await main();}catch(e){const reason=String(e?.message||'');console.log(JSON.stringify({status:'HOLD',reason:/^[a-z_]+$/.test(reason)?reason:'derivative_delivery_proof_failed',production_mutations:0,cutover_authorized:false}));process.exitCode=2;}
