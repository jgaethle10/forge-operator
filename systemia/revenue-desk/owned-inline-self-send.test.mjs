import test from 'node:test';
import assert from 'node:assert/strict';
import {sendSelfCanary} from './owned-inline-self-send.mjs';
const mailbox='owner@example.test',nonce='a'.repeat(32),imageBase64='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jD1sAAAAASUVORK5CYII=';
function fixture(overrides={}){
 const events=[],records=[];
 const options={accessToken:'synthetic-read-send-token',mailbox,nonce,imageBase64,approval:'SEND_ONE_INTERNAL_CANARY',clock:()=>Date.parse('2026-12-13T22:00:00Z'),reserve:x=>{events.push('reserve');records.push(x)},record:x=>{events.push('record');records.push(x)},fetchImpl:async(url,o)=>{
  if(o.method==='GET'){events.push('profile');return new Response(JSON.stringify({emailAddress:mailbox}));}
  events.push('post');assert.equal(String(url),'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');assert.equal(o.method,'POST');assert.equal(o.redirect,'error');
  const b=JSON.parse(o.body);assert.deepEqual(Object.keys(b),['raw']);const raw=Buffer.from(b.raw,'base64url').toString();assert.match(raw,/To: owner@example.test/);assert.match(raw,/From: owner@example.test/);assert.match(raw,/Content-ID: <evercraft-canary-/);
  return new Response(JSON.stringify({id:'synthetic_id',labelIds:['SENT']}));
 },...overrides};
 return {events,records,run:()=>sendSelfCanary(options)};
}
test('one self send, intent precedes POST, readback manifest follows',async()=>{const f=fixture();const r=await f.run();assert.deepEqual(f.events,['profile','reserve','post','record']);assert.equal(f.records[1].message_id,'synthetic_id');assert.equal(r.delivery_verified,false);assert.equal(r.customer_send_authority,false)});
test('approval required before network',async()=>{const f=fixture({approval:'no'});await assert.rejects(f.run(),/authority_hold/);assert.deepEqual(f.events,[])});
test('wrong mailbox identity denies POST',async()=>{const f=fixture({fetchImpl:async(u,o)=>{assert.equal(o.method,'GET');return new Response(JSON.stringify({emailAddress:'other@example.test'}))}});await assert.rejects(f.run(),/identity_mismatch/);assert.deepEqual(f.events,[])});
test('exclusive reservation failure denies POST',async()=>{const f=fixture({reserve:()=>{throw Error('exists')}});await assert.rejects(f.run(),/exists/);assert.deepEqual(f.events,['profile'])});
test('unknown send outcome stays held with one POST',async()=>{let posts=0;const f=fixture({fetchImpl:async(u,o)=>{if(o.method==='GET')return new Response(JSON.stringify({emailAddress:mailbox}));posts++;throw Error('timeout')}});await assert.rejects(f.run(),/outcome_unknown/);assert.equal(posts,1);assert.deepEqual(f.events,['reserve'])});
test('invalid image denied before profile',async()=>{const f=fixture({imageBase64:'AAAA'});await assert.rejects(f.run(),/image_hold/);assert.deepEqual(f.events,[])});
test('missing provider SENT label holds',async()=>{const f=fixture({fetchImpl:async(u,o)=>o.method==='GET'?new Response(JSON.stringify({emailAddress:mailbox})):new Response(JSON.stringify({id:'x',labelIds:[]}))});await assert.rejects(f.run(),/outcome_unknown/);assert.deepEqual(f.events,['reserve'])});

import {gifVisual} from './owned-inline-owner-consent.mjs';
test('GIF self-send preserves one-shot flow and records exact original bytes',async()=>{const f=fixture({imageBase64:gifVisual()});const r=await f.run();assert.deepEqual(f.events,['profile','reserve','post','record']);assert.equal(f.records[1].image_base64,gifVisual());assert.equal(r.customer_send_authority,false)});
