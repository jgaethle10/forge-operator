import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {gifVisual} from './owned-inline-owner-consent.mjs';
import {reconcileVisualProviderReceipt} from './visual-provider-receipt.mjs';
const sender='owner@example.test',recipient='buyer@firm.example',subject='Proposed reservation workflow',body='Here is a proposed workflow, using sample data.\nReply if you would like to discuss it.',alt='Sample reservation workflow',image=Buffer.from(gifVisual(),'base64');
const script="import sys,json,base64; sys.path.insert(0,sys.argv[1]); from visual_message_package import build_visual_package; d=json.load(sys.stdin); raw,r=build_visual_package(d['sender'],d['recipient'],d['subject'],d['body'],base64.b64decode(d['image']),d['alt']); print(json.dumps({'raw':base64.b64encode(raw).decode(),'receipt':r}))";
const p=spawnSync('python3',['-I','-c',script,fileURLToPath(new URL('.',import.meta.url))],{input:JSON.stringify({sender,recipient,subject,body,alt,image:image.toString('base64')}),encoding:'utf8'});
assert.equal(p.status,0,p.stderr);
const built=JSON.parse(p.stdout),raw=Buffer.from(built.raw,'base64'),proof=built.receipt;
const now=Date.parse('2026-12-15T06:43:20.500Z');
const intent={schema:'evercraft.revenue.visual-provider-intent.v1',reservation_id:'outreach_12345678-1234-1234-1234-123456789abc',provider_message_id:'provider_id',attempted_at:new Date(now-1200).toISOString(),message_fingerprint:proof.message_sha256,mime_fingerprint:proof.mime_sha256,visual_fingerprint:proof.visual_sha256};
const providerRaw=Buffer.concat([Buffer.from('Received: from example.test\r\nMessage-ID: <provider@example.test>\r\nDate: Tue, 15 Dec 2026 06:43:20 +0000\r\n'),raw]);
function fixture({intentPatch={},rowPatch={},inputPatch={},profile=sender,status=200}={}){
 const calls=[];
 const row={id:intent.provider_message_id,labelIds:['SENT'],internalDate:String(now-500),raw:providerRaw.toString('base64url'),...rowPatch};
 const run=()=>reconcileVisualProviderReceipt({accessToken:'synthetic-readonly-token',mailbox:sender,intent:{...intent,...intentPatch},raw,image,sender,recipient,subject,body,alt,now,fetchImpl:async(url,o)=>{
  calls.push(String(url));assert.equal(o.method,'GET');assert.equal(o.redirect,'error');
  if(String(url).endsWith('/profile'))return new Response(JSON.stringify({emailAddress:profile}));
  assert.equal(String(url),'https://gmail.googleapis.com/gmail/v1/users/me/messages/provider_id?format=raw');
  return new Response(JSON.stringify(row),{status});
 },...inputPatch});
 return {run,calls};
}
test('reconciles provider-added headers while preserving exact visual and message; no delivery claim',async()=>{
 const f=fixture(),r=await f.run();assert.equal(f.calls.length,2);
 assert.equal(r.provider_sent_verified,true);assert.equal(r.semantic_mime_verified,true);
 assert.equal(r.approved_mime_sha256,proof.mime_sha256);assert.notEqual(r.provider_mime_sha256,r.approved_mime_sha256);
 for(const key of ['delivery_verified','mobile_render_verified','permit_consumed','provider_write_performed','automatic_retry','dispatch_authorized'])assert.equal(r[key],false);
});
test('wrong approved package hash holds before network',async()=>{const f=fixture({intentPatch:{mime_fingerprint:'sha256:'+'0'.repeat(64)}});await assert.rejects(f.run(),/intent_fingerprint_hold/);assert.equal(f.calls.length,0)});
test('wrong mailbox holds before message retrieval',async()=>{const f=fixture({profile:'other@example.test'});await assert.rejects(f.run(),/identity_mismatch/);assert.equal(f.calls.length,1)});
test('wrong provider ID holds',()=>assert.rejects(fixture({rowPatch:{id:'other'}}).run(),/provider_identity_hold/));
test('draft or trash cannot count as a sent receipt',async()=>{for(const labelIds of [['DRAFT'],['SENT','TRASH'],['SENT','SPAM']])await assert.rejects(fixture({rowPatch:{labelIds}}).run(),/provider_identity_hold/)});
test('earlier unrelated receipt holds',()=>assert.rejects(fixture({rowPatch:{internalDate:String(now-5000)}}).run(),/provider_time_hold/));
test('provider rounding within the attempt second is allowed',async()=>{const r=await fixture({rowPatch:{internalDate:String(Math.floor(Date.parse(intent.attempted_at)/1000)*1000)}}).run();assert.equal(r.provider_sent_verified,true)});
test('changed recipient holds despite SENT label',()=>assert.rejects(fixture({rowPatch:{raw:Buffer.from(providerRaw.toString().replace('To: '+recipient,'To: other@example.test')).toString('base64url')}}).run(),/mime_hold/));
test('changed inline disposition holds',()=>assert.rejects(fixture({rowPatch:{raw:Buffer.from(providerRaw.toString().replace('Content-Disposition: inline','Content-Disposition: attachment')).toString('base64url')}}).run(),/mime_hold/));
test('missing provider ID remains unknown and never causes a send',async()=>{const f=fixture({intentPatch:{provider_message_id:null}});await assert.rejects(f.run(),/receipt_input_hold/);assert.equal(f.calls.length,0)});
test('provider error does not retry',async()=>{const f=fixture({status:503});await assert.rejects(f.run(),/provider_hold/);assert.equal(f.calls.length,2)});
