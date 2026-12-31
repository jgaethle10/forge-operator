import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {createFindMyPartInquiryHandler,readFindMyPartPrivateInquiry,createFindMyPartInquiryAlertDispatcher} from '../systemia/mcp/findmypart-public-inquiry.mjs';
import {prepareFindMyPartQuote} from '../systemia/mcp/findmypart-private-quote.mjs';
import {inspectFindMyPartDemand} from '../systemia/organism/kaidance-findmypart-demand-evidence.mjs';

test('single-use private photo pilot: denial, persistence, retry, conflict, quote hold',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fmp-pilot-'));
 const token=crypto.randomBytes(32).toString('hex'),key=crypto.randomBytes(32);
 const python=process.env.EVERCRAFT_FINDMYPART_PILOT_PYTHON||'/usr/bin/python3';
 const server=http.createServer(createFindMyPartInquiryHandler({storeDir:dir,key,pilotPython:python,pilotTokenHash:crypto.createHash('sha256').update(token).digest('hex')}));
 try{
  const image=execFileSync(python,['-I','-c','from PIL import Image; import sys; Image.new("RGB",(100,80),"orange").save(sys.stdout.buffer,"PNG")']).toString('base64');
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port;
  const brief={part_description:'Unknown shower fixture cartridge',equipment_context:'Shower brand unknown',email:'fixture@example.test',consent:true,photo_consent:true,photos:[image]};
  const post=(payload,auth,origin='https://fabric.systemiacommandcenters.com')=>fetch(url,{method:'POST',headers:{origin,'content-type':'application/json',...(auth?{'x-fmp-pilot-token':auth}:{})},body:JSON.stringify(payload)});
  assert.equal((await post(brief,'a'.repeat(64))).status,403);
  assert.equal((await post(brief,token,'https://untrusted.example')).status,403);
  assert.equal((await post(brief)).status,422);
  assert.equal((await post({...brief,photo_consent:false},token)).status,422);
  assert.equal((await post({...brief,photos:['bm90IGFuIGltYWdl']},token)).status,422);
  const first=await post(brief,token);
  assert.equal(first.status,201);
  const receipt=await first.json();
  assert.equal(receipt.research_fee_cents,0);
  const record=readFindMyPartPrivateInquiry({storeDir:dir,key,reference:receipt.reference});
  assert.equal(record.pilot.photos.length,1);
  assert.equal(record.pilot.photos[0].mime,'image/jpeg');
  assert.equal(record.payment_created,false);
  assert.equal(record.agent_execution_authorized,false);
  assert.equal(record.state,'NEW_FREE_PILOT_REVIEW_REQUIRED');
  assert.throws(()=>prepareFindMyPartQuote(record,'quick'));
  assert.doesNotMatch(fs.readFileSync(path.join(dir,receipt.reference+'.enc'),'utf8'),/fixture@example|Unknown shower/);
  assert.equal((fs.statSync(path.join(dir,receipt.reference+'.enc')).mode&0o777),0o600);
  const alert=fs.readFileSync(path.join(dir,'alert-outbox',receipt.reference+'.json'),'utf8');
  assert.doesNotMatch(alert,/fixture@example|Unknown shower|data_b64/);
  assert.equal(JSON.parse(alert).reference,receipt.reference);
  assert.equal(inspectFindMyPartDemand({directory:dir}).pending_notification_artifacts_observed,1);
  const second=await post(brief,token);
  assert.equal(second.status,201);
  assert.equal((await second.json()).reference,receipt.reference);
  assert.equal((await post({...brief,part_description:'Different shower cartridge'},token)).status,409);
  assert.equal(fs.readdirSync(dir).filter(n=>n.endsWith('.enc')).length,1);
  let notifications=0;
  const relay=createFindMyPartInquiryAlertDispatcher({folder:dir,key,recipient:'synthetic-owner',notify:async notice=>{notifications++;assert.equal(notice.data.contains_customer_pii,false);assert.equal(notice.data.inquiry_reference,receipt.reference);return {inboxed:1};}});
  assert.deepEqual(await relay.dispatch(),{accepted:1,failed:0});
  assert.deepEqual(await relay.dispatch(),{accepted:0,failed:0});
  assert.equal(notifications,1);
  const observed=inspectFindMyPartDemand({directory:dir});
  assert.equal(observed.owner_ack_artifacts_observed,1);
  assert.equal(observed.verified_revenue_usd,null);
  assert.equal(observed.qualified_buyer_count_verified,null);
 }finally{
  if(server.listening)await new Promise(resolve=>server.close(resolve));
  fs.rmSync(dir,{recursive:true,force:true});
 }
});

test('owned Fabric pilot page, asset and token readiness are isolated',async()=>{
 const {startFabricLocalRuntime}=await import('../systemia/mcp/fabric-local-runtime.mjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fmp-pilot-route-'));
 fs.mkdirSync(path.join(dir,'alert-outbox'),{mode:0o700});
 const token=crypto.randomBytes(32).toString('hex');
 const name='EVERCRAFT_FINDMYPART_PILOT_TOKEN_SHA256',prior=process.env[name];
 process.env[name]=crypto.createHash('sha256').update(token).digest('hex');
 let runtime;
 try{
  runtime=await startFabricLocalRuntime({host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false,findMyPartLeadsDir:dir,findMyPartIntakeKey:crypto.randomBytes(32)});
  const page=await fetch(runtime.url+'/findmypart/pilot/');
  assert.equal(page.status,200);
  assert.match(page.headers.get('x-robots-tag'),/noindex/);
  assert.match(page.headers.get('content-security-policy'),/img-src 'self' data: blob:/);
  assert.equal(page.headers.get('referrer-policy'),'no-referrer');
  const html=await page.text();
  assert.match(html,/id="camera-input"/);
  assert.match(html,/id="gallery-input"/);
  assert.match(html,/Research is free/);
  assert.doesNotMatch(html,/stripe|checkout|Quick Hunt/i);
  const script=await fetch(runtime.url+'/findmypart/pilot/app.mjs');
  assert.equal(script.status,200);
  assert.match(script.headers.get('content-type'),/javascript/);
  assert.equal((await fetch(runtime.url+'/findmypart/pilot/',{method:'POST'})).status,405);
  const readiness=async(t)=>await (await fetch(runtime.url+'/api/findmypart/readiness',{headers:t?{'x-fmp-pilot-token':t}:{}})).json();
  assert.equal((await readiness()).pilot_intake_available,undefined);
  assert.equal((await readiness('a'.repeat(64))).pilot_intake_available,false);
  assert.equal((await readiness(token)).pilot_intake_available,true);
  assert.equal((await readiness(token)).payment_ready,false);
 }finally{
  if(runtime)await runtime.close();
  if(prior===undefined)delete process.env[name];else process.env[name]=prior;
  fs.rmSync(dir,{recursive:true,force:true});
 }
});
