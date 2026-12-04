import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {createFindMyPartInquiryHandler,readFindMyPartPrivateInquiry} from '../systemia/mcp/findmypart-public-inquiry.mjs';
import {prepareFindMyPartQuote} from '../systemia/mcp/findmypart-private-quote.mjs';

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
  const second=await post(brief,token);
  assert.equal(second.status,201);
  assert.equal((await second.json()).reference,receipt.reference);
  assert.equal((await post({...brief,part_description:'Different shower cartridge'},token)).status,409);
  assert.equal(fs.readdirSync(dir).filter(n=>n.endsWith('.enc')).length,1);
 }finally{
  if(server.listening)await new Promise(resolve=>server.close(resolve));
  fs.rmSync(dir,{recursive:true,force:true});
 }
});
