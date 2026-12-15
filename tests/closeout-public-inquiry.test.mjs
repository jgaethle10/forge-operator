import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFabricLocalRuntime } from '../systemia/mcp/fabric-local-runtime.mjs';
import { validateCloseoutInquiry, closeoutInquiryReadiness, createCloseoutInquiryAlertDispatcher } from '../systemia/mcp/closeout-public-inquiry.mjs';

const origin='https://jgaethle10.github.io';
const payload={
  name:'Test Contractor', email:'worker@example.com', company:'Sample Services',
  job_type:'maintenance',note:'One completed property maintenance job needing customer handoff',
  company_website_honey:'',consent:true
};
const fresh=()=>fs.mkdtempSync(path.join(os.tmpdir(),'closeout-intake-'));

test('Closeout consent, bounds and buyer-only scope validation',()=>{
  assert.equal(validateCloseoutInquiry({...payload,consent:false}).error,'consent_required');
  assert.equal(validateCloseoutInquiry({...payload,job_type:'transfer_money'}).error,'invalid_fields');
  assert.equal(validateCloseoutInquiry({...payload,note:'x'.repeat(451)}).error,'invalid_fields');
  assert.equal(validateCloseoutInquiry({...payload,company_website_honey:'bot'}).honeypot,true);
  assert.equal(validateCloseoutInquiry(payload).value.email,'worker@example.com');
});

test('Closeout readiness must fail closed when alert delivery not configured',()=>{
  const dir=fresh();
  try{
    const read=closeoutInquiryReadiness({storeDir:dir,notificationReady:false});
    assert.equal(read.intake_available,false);
    assert.equal(read.checkout_available,false);
    assert.equal(read.payment_verified,false);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Owned Closeout captures only explicit inquiries, never an order',async()=>{
  const dir=fresh(),events=[];
  const runtime=await startFabricLocalRuntime({
    host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false,
    closeoutLeadsDir:dir,closeoutRecipient:'qa-operator',
    closeoutNotify:async body=>{events.push(body);return {inboxed:1};},
    purchaseIntentFetch:async()=>{throw Error('Payment must not be called');}
  });
  const send=(values,headers={})=>fetch(runtime.url+'/api/closeout/inquiry',{
    method:'POST',
    headers:{'content-type':'application/json',origin,...headers},
    body:JSON.stringify(values)
  });
  try{
    const ready=await fetch(runtime.url+'/api/closeout/readiness',{headers:{origin}});
    assert.equal(ready.status,200);
    assert.equal(ready.headers.get('access-control-allow-origin'),origin);
    const state=await ready.json();
    assert.equal(state.intake_available,true);
    assert.equal(state.checkout_available,false);
    assert.equal(state.payment_verified,false);
    assert.equal((await send({...payload,consent:false})).status,422);
    const disallowed=await fetch(runtime.url+'/api/closeout/inquiry',{
      method:'POST',headers:{origin:'https://attacker.example','content-type':'application/json'},
      body:JSON.stringify(payload)
    });
    assert.equal(disallowed.status,403);
    const received=await send(payload);
    assert.equal(received.status,201);
    const data=await received.json();
    assert.equal(data.received,true);
    assert.match(data.reference,/^EC-CLOSEOUT-[A-F0-9]{20}$/);
    assert.doesNotMatch(JSON.stringify(data),/worker@example.com|Sample Services/);
    const recordPath=path.join(dir,data.reference+'.json');
    const stat=fs.statSync(recordPath);
    assert.equal(stat.mode&0o077,0);
    const record=JSON.parse(fs.readFileSync(recordPath,'utf8'));
    assert.equal(record.offer_key,'evercraft.closeout.human_review_packet_49.v1');
    assert.equal(record.amount_cents_proposed,4900);
    assert.equal(record.paid,false);
    assert.equal(record.order_created,false);
    assert.equal(record.fulfillment_released,false);
    assert.equal(record.agent_execution_authorized,false);
    assert.equal(record.company,'Sample Services');
    assert.equal(record.note,payload.note);
    assert.ok(!JSON.stringify(record).includes('ip_address'));
    const offerPage=await fetch(runtime.url+'/offers/closeout-pilot');
    assert.equal(offerPage.status,200);
    const offerHtml=await offerPage.text();
    assert.match(offerHtml,/Try the free builder/);
    assert.match(offerHtml,/Request the \$49 pilot/);
    assert.doesNotMatch(offerHtml,/Continue to checkout/);
    assert.doesNotMatch(offerHtml,/signal\/#request/);
    const held=await fetch(runtime.url+'/api/offers/closeout-pilot/checkout',{
      method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({user_confirmed:true,customer_ref:'worker@example.com'})
    });
    assert.equal(held.status,409);
    const response=await held.json();
    assert.equal(response.order_created,false);
    assert.equal(response.fulfillment_release,false);
    assert.equal(response.scope_url,'https://jgaethle10.github.io/forge-operator/closeout/#service');
    for(const event of events){
      assert.equal(event.product,'evercraft-closeout');
      assert.ok(!JSON.stringify(event).includes('worker@example.com'));
      assert.ok(!JSON.stringify(event).includes('Sample Services'));
      assert.equal(event.data?.contains_customer_pii,false);
    }
  }finally{
    await runtime.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test('Closeout quiesce fences intake and drains exactly one active notification before handoff',async()=>{
  const dir=fresh(),folder=path.join(dir,'alert-outbox');
  fs.mkdirSync(folder,{mode:0o700});
  const refs=['EC-CLOSEOUT-'+'A'.repeat(20),'EC-CLOSEOUT-'+'B'.repeat(20)];
  for(const reference of refs)fs.writeFileSync(path.join(folder,reference+'.json'),
    JSON.stringify({schema:'evercraft.closeout.alert.v1',reference,contains_customer_pii:false}),{mode:0o600});
  let release,entered;
  const blocked=new Promise(resolve=>{release=resolve});
  const started=new Promise(resolve=>{entered=resolve});
  const calls=[];
  const dispatcher=createCloseoutInquiryAlertDispatcher({storeDir:dir,recipient:'synthetic-owner',
    notify:async event=>{calls.push(event);entered();await blocked;return {inboxed:1};}});
  const active=dispatcher.dispatch();
  try{
    await started;
    assert.deepEqual(await dispatcher.dispatch(),{state:'BUSY'});
    let drained=false;
    const drain=dispatcher.quiesce().then(result=>{drained=true;return result;});
    assert.equal(dispatcher.enabled,false);
    assert.equal(closeoutInquiryReadiness({storeDir:dir,notificationReady:dispatcher.enabled}).intake_available,false);
    assert.deepEqual(await dispatcher.dispatch(),{state:'QUIESCED'});
    assert.equal(drained,false);
    release();
    assert.deepEqual(await active,{accepted:1,failed:0});
    assert.deepEqual(await drain,{dispatcher_drained:true,dispatcher_restart_allowed:false});
    assert.equal(calls.length,1);
    assert.equal(fs.existsSync(path.join(folder,refs[0]+'.json')),false);
    assert.equal(fs.existsSync(path.join(folder,refs[1]+'.json')),true);
    assert.equal(fs.existsSync(path.join(dir,'alert-receipts',refs[0]+'.json')),true);
    dispatcher.start();
    assert.deepEqual(await dispatcher.dispatch(),{state:'QUIESCED'});
    // Synthetic sequential handoff: successor processes the retained alert.
    const successor=createCloseoutInquiryAlertDispatcher({storeDir:dir,recipient:'synthetic-owner',
      notify:async event=>{calls.push(event);return {inboxed:1};}});
    try{
      assert.deepEqual(await successor.dispatch(),{accepted:1,failed:0});
      assert.equal(calls.length,2);
      assert.notEqual(calls[0].dedupe_key,calls[1].dedupe_key);
      assert.deepEqual(fs.readdirSync(folder),[]);
    }finally{await successor.quiesce();}
  }finally{
    release();await active;await dispatcher.quiesce();
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test('Closeout quiesce preserves failed in-flight delivery for later retry',async()=>{
  const dir=fresh(),folder=path.join(dir,'alert-outbox');
  fs.mkdirSync(folder,{mode:0o700});
  const reference='EC-CLOSEOUT-'+'C'.repeat(20),file=path.join(folder,reference+'.json');
  fs.writeFileSync(file,JSON.stringify({schema:'evercraft.closeout.alert.v1',reference}),{mode:0o600});
  let release;
  const blocked=new Promise(resolve=>{release=resolve});
  const dispatcher=createCloseoutInquiryAlertDispatcher({storeDir:dir,recipient:'synthetic-owner',
    notify:async()=>{await blocked;throw Error('synthetic delivery failure');}});
  const active=dispatcher.dispatch();
  const drain=dispatcher.quiesce();
  try{
    release();
    assert.deepEqual(await active,{accepted:0,failed:1});
    await drain;
    assert.equal(fs.existsSync(file),true);
    assert.deepEqual(await dispatcher.dispatch(),{state:'QUIESCED'});
  }finally{release();await active;await drain;fs.rmSync(dir,{recursive:true,force:true});}
});
