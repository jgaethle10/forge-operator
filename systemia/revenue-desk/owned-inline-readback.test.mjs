import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readSelfCanary} from './owned-inline-readback.mjs';
const mailbox='owner@example.test',nonce='a'.repeat(32),image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=';
const now=Date.parse('2026-12-13T20:00:00Z');
const manifest={schema:'evercraft.revenue.self-canary-manifest.v1',message_id:'test_id',nonce,created_at:new Date(now-1000).toISOString(),image_base64:image};
const py="import runpy,sys,base64; m=runpy.run_path(sys.argv[1]); print(base64.urlsafe_b64encode(m['build_self_canary'](sys.argv[2],sys.argv[3],base64.b64decode(sys.argv[4]))).decode())";
const p=spawnSync('python3',['-I','-c',py,fileURLToPath(new URL('./inline_visual_canary.py',import.meta.url)),mailbox,nonce,image],{encoding:'utf8'});
assert.equal(p.status,0,p.stderr);
const raw=p.stdout.trim(), row={id:manifest.message_id,labelIds:['SENT'],internalDate:String(now),raw};
const run=(patch={},mp={},fetchOverride)=>readSelfCanary({accessToken:'synthetic-readonly-token',mailbox,manifest:{...manifest,...mp},now,fetchImpl:fetchOverride??(async(url,opts)=>{
 assert.equal(String(url),'https://gmail.googleapis.com/gmail/v1/users/me/messages/test_id?format=raw');
 assert.equal(opts.method,'GET');
 assert.equal(opts.redirect,'error');
 return new Response(JSON.stringify({...row,...patch}));
})});
test('exact readback runs real MIME verifier, no delivery claim',async()=>{const r=await run();assert.equal(r.mime_verified,true);assert.equal(r.sent_label_verified,true);for(const k of ['provider_write_performed','send_authority','mobile_render_verified','delivery_verified'])assert.equal(r[k],false)});
test('wrong ID rejected',()=>assert.rejects(run({id:'other'}),/identity_hold/));
test('draft rejected',()=>assert.rejects(run({labelIds:['SENT','DRAFT']}),/identity_hold/));
test('missing SENT rejected',()=>assert.rejects(run({labelIds:['INBOX']}),/identity_hold/));
test('old timestamp rejected',()=>assert.rejects(run({internalDate:String(now-5000)}),/identity_hold/));
test('wrong nonce rejected by actual MIME verifier',()=>assert.rejects(run({},{nonce:'b'.repeat(32)}),/mime_hold/));
test('invalid raw rejected',()=>assert.rejects(run({raw:'bad'}),/mime_hold/));
test('stale manifest fails before network',()=>assert.rejects(run({},{created_at:new Date(now-86400001).toISOString()},()=>assert.fail('no fetch')),/time_hold/));
test('provider error holds',()=>assert.rejects(run({},{},async()=>new Response('',{status:403})),/provider_hold/));

test('same second Gmail timestamp accepted without loosening exact message identity',async()=>{const r=await run({internalDate:String(now-1000)},{created_at:new Date(now-877).toISOString()});assert.equal(r.mime_verified,true)});
test('null timestamp rejected',()=>assert.rejects(run({internalDate:null}),/identity_hold/));

import {gifVisual} from './owned-inline-owner-consent.mjs';
import {buildRaw} from './owned-inline-self-send.mjs';
test('GIF readback verifies exact original animation bytes',async()=>{const b64=gifVisual(),gif=Buffer.from(b64,'base64'),gifRaw=buildRaw(mailbox,nonce,gif);const r=await run({raw:gifRaw},{image_base64:b64});assert.equal(r.mime_verified,true);assert.equal(r.delivery_verified,false);await assert.rejects(run({raw:gifRaw}),/mime_hold/)});
test('truncated GIF is rejected before MIME transport',()=>{const gif=Buffer.from(gifVisual(),'base64');assert.throws(()=>buildRaw(mailbox,nonce,gif.subarray(0,-1)),/build_hold/)});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readCanaryManifest} from './owned-inline-readback.mjs';
test('commercial-size GIF round trip through bounded private manifest and real verifier',async()=>{
 const gif=Buffer.from(gifVisual(),'base64');
 const blocks=Array.from({length:2700},()=>Buffer.concat([Buffer.from([255]),Buffer.alloc(255,65)]));
 const large=Buffer.concat([gif.subarray(0,-1),Buffer.from([0x21,0xfe]),...blocks,Buffer.from([0,0x3b])]);
 assert.ok(large.length>670540&&large.length<1048576);
 const image_base64=large.toString('base64'),raw=buildRaw(mailbox,nonce,large);
 const dir=fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()),'gif-manifest-'));
 try{
  const file=path.join(dir,'manifest.json');
  fs.writeFileSync(file,JSON.stringify({...manifest,image_base64}),{mode:0o600});
  const read=readCanaryManifest(file);
  assert.equal(read.image_base64,image_base64);
  const result=await run({raw},read);
  assert.equal(result.mime_verified,true);
  fs.chmodSync(file,0o644);
  assert.throws(()=>readCanaryManifest(file),/manifest_file_hold/);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
test('over-budget image is rejected before provider fetch',async()=>{
 const tooLarge=Buffer.alloc(1048577).toString('base64');
 await assert.rejects(run({},{image_base64:tooLarge},()=>assert.fail('no fetch')),/image_hold/);
});
