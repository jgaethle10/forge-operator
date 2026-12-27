import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readLegacyDraft} from './owned-legacy-archive-recovery.mjs';
const mailbox='owner@example.test',id='a123',subject='Synthetic only';
const body='PRIVATE EVERCRAFT SOURCE TRANSFER ONLY. DO NOT SEND.\n{"example":true}';
const digest=createHash('sha256').update(body).digest('hex');
const fixture=()=>({id,labelIds:['DRAFT'],payload:{headers:[{name:'To',value:mailbox},{name:'Subject',value:subject}],mimeType:'text/plain',body:{data:Buffer.from(body).toString('base64url')}}});
const read=(m,hash=digest)=>readLegacyDraft({id,subject,digest:hash,mailbox,token:'synthetic',fetchImpl:async(url,options)=>{assert.equal(options.method,'GET');assert.match(url,/messages\/a123\?format=full$/);return new Response(JSON.stringify(m))}});
test('exact private self draft accepted',async()=>assert.deepEqual(await read(fixture()),{example:true}));
test('sent, additional recipients and altered digest denied',async()=>{
 for(const change of [m=>m.labelIds.push('SENT'),m=>m.payload.headers.push({name:'Bcc',value:'other@example.test'}),m=>m.payload.headers[0].value='other@example.test']){
  const m=fixture();change(m);await assert.rejects(read(m),/hold/);
 }
 await assert.rejects(read(fixture(),'0'.repeat(64)),/integrity_hold/);
});
