import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {gifVisual} from './owned-inline-owner-consent.mjs';
import {recoverPrivateDraftAsset} from './owned-draft-visual-asset.mjs';
const bytes=Buffer.from(gifVisual(),'base64'),mailbox='owner@example.test',data=bytes.toString('base64url');
const spec={schema:'evercraft.revenue.private-draft-asset.v1',message_id:'draft_message',filename:'demo.gif',bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
const part={filename:spec.filename,mimeType:'image/gif',body:{size:bytes.length,attachmentId:'attachment_id'}};
function fixture({specPatch={},messagePatch={},payloadPatch={},attachmentPatch={},partPatch={},profile=mailbox}={}){
 const calls=[];
 const msg={id:spec.message_id,labelIds:['DRAFT'],payload:{headers:[{name:'To',value:mailbox}],parts:[{...part,...partPatch}],...payloadPatch},...messagePatch};
 const run=()=>recoverPrivateDraftAsset({accessToken:'synthetic-read-only-token',mailbox,spec:{...spec,...specPatch},fetchImpl:async(url,o)=>{
  calls.push(String(url));assert.equal(o.method,'GET');assert.equal(o.redirect,'error');
  if(String(url).endsWith('/profile'))return new Response(JSON.stringify({emailAddress:profile}));
  if(String(url).endsWith('?format=full'))return new Response(JSON.stringify(msg));
  assert.ok(String(url).endsWith('/attachments/attachment_id'));
  return new Response(JSON.stringify({size:bytes.length,data,...attachmentPatch}));
 }});
 return {run,calls};
}
test('exact owned draft attachment recovers, GET only, no sending authority',async()=>{const f=fixture();const r=await f.run();assert.deepEqual(r.bytes,bytes);assert.equal(r.receipt.asset_verified,true);assert.equal(r.receipt.send_authority,false);assert.equal(f.calls.length,3)});
test('inline data recovery requires only profile and message GETs',async()=>{const f=fixture({partPatch:{body:{size:bytes.length,data}}});assert.deepEqual((await f.run()).bytes,bytes);assert.equal(f.calls.length,2)});
test('wrong mailbox rejected before draft retrieval',async()=>{const f=fixture({profile:'other@example.test'});await assert.rejects(f.run(),/identity_mismatch/);assert.equal(f.calls.length,1)});
test('sent message cannot substitute draft',()=>assert.rejects(fixture({messagePatch:{labelIds:['SENT']}}).run(),/draft_identity_hold/));
test('wrong draft ID rejected',()=>assert.rejects(fixture({messagePatch:{id:'other'}}).run(),/draft_identity_hold/));
test('extra recipients rejected',()=>assert.rejects(fixture({payloadPatch:{headers:[{name:'To',value:mailbox},{name:'Cc',value:'other@example.test'}]}}).run(),/recipient_hold/));
test('ambiguous image rejected',()=>assert.rejects(fixture({payloadPatch:{parts:[part,part]}}).run(),/part_identity_hold/));
test('wrong digest rejected',()=>assert.rejects(fixture({specPatch:{sha256:'0'.repeat(64)}}).run(),/integrity_hold/));
test('declared size mismatch rejected',()=>assert.rejects(fixture({attachmentPatch:{size:bytes.length+1}}).run(),/size_hold/));
test('oversize spec rejected before network',async()=>{const f=fixture({specPatch:{bytes:1048577}});await assert.rejects(f.run(),/spec_hold/);assert.equal(f.calls.length,0)});
test('invalid attachment identifier rejected',()=>assert.rejects(fixture({partPatch:{body:{size:bytes.length,attachmentId:'../bad'}}}).run(),/attachment_id_hold/));
