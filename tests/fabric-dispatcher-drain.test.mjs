import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createDrainableAlertDispatcher} from '../systemia/mcp/drainable-alert-dispatcher.mjs';
import {createSignalInquiryAlertDispatcher} from '../systemia/mcp/signal-public-inquiry.mjs';
import {createWebsiteAuditAlertDispatcher} from '../systemia/mcp/website-audit-inquiry.mjs';
import {createPartnerApplicationDispatcher} from '../systemia/mcp/partners-public-inquiry.mjs';
import {createStudioAlertDispatcher} from '../systemia/mcp/studio-lead-relay.mjs';
import {STUDIO_INTRO_PROJECT} from '../systemia/mcp/studio-offer-contract.mjs';

const key=Buffer.alloc(32,4);
const cases=[
 {name:'Signal',prefix:'ECS-',length:24,schema:'evercraft.signal.buyer-alert.v1',fields:{has_customer_pii:false},
  factory:(dir,notify)=>createSignalInquiryAlertDispatcher({folder:dir,key,recipient:'synthetic-owner',notify})},
 {name:'Website Audit',prefix:'EC-AUDIT-',length:20,schema:'evercraft.website-audit.private-alert.v1',fields:{},
  factory:(dir,notify)=>createWebsiteAuditAlertDispatcher({storeDir:dir,recipient:'synthetic-owner',notify})},
 {name:'Partners',prefix:'EVP-',length:24,schema:'evercraft.partners.private-alert.v1',fields:{contains_customer_pii:false},
  factory:(dir,notify)=>createPartnerApplicationDispatcher({folder:dir,key:'',recipient:'synthetic-owner',notify})},
 {name:'Studio',prefix:'EC-STUDIO-',length:20,schema:'evercraft.studio.operator-alert.v1',fields:{project:STUDIO_INTRO_PROJECT},
  factory:(dir,notify)=>createStudioAlertDispatcher({folder:dir,recipient:'synthetic-owner',notify})},
];
for(const c of cases){
 test(c.name+' drains one delivery, keeps remaining queue, permits sequential successor',{timeout:10000},async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fabric-dispatch-drain-'));
  const outbox=path.join(dir,'alert-outbox');fs.mkdirSync(outbox,{mode:0o700});
  const refs=['A','B'].map(ch=>c.prefix+ch.repeat(c.length));
  for(const reference of refs)fs.writeFileSync(path.join(outbox,reference+'.json'),
   JSON.stringify({schema:c.schema,reference,...c.fields}),{mode:0o600});
  let release,entered;
  const blocked=new Promise(resolve=>{release=resolve});
  const started=new Promise(resolve=>{entered=resolve});
  const calls=[];
  const d=c.factory(dir,async event=>{calls.push(event);entered();await blocked;return {inboxed:1};});
  const active=d.dispatch();
  try{
   await Promise.race([started,active.then(()=>{throw Error('delivery not entered');})]);
   assert.deepEqual(await d.dispatch(),{state:'BUSY'});
   const drain=d.quiesce();
   assert.equal(d.enabled,false);
   assert.deepEqual(await d.dispatch(),{state:'QUIESCED'});
   release();
   assert.equal((await active).accepted,1);
   assert.deepEqual(await drain,{dispatcher_drained:true,dispatcher_restart_allowed:false});
   assert.equal(calls.length,1);
   assert.deepEqual(fs.readdirSync(outbox),[refs[1]+'.json']);
   assert.ok(fs.existsSync(path.join(dir,'alert-receipts',refs[0]+'.json')));
   d.start();assert.deepEqual(await d.dispatch(),{state:'QUIESCED'});
   const successor=c.factory(dir,async event=>{calls.push(event);return {inboxed:1};});
   try{
    assert.equal((await successor.dispatch()).accepted,1);
    assert.equal(calls.length,2);
    assert.notEqual(calls[0].dedupe_key,calls[1].dedupe_key);
    assert.deepEqual(fs.readdirSync(outbox),[]);
   }finally{await successor.quiesce();}
  }finally{release();await Promise.allSettled([active,d.quiesce()]);fs.rmSync(dir,{recursive:true,force:true});}
 });
}
test('unconfigured dispatcher and pre-batch quiesce never start work',async()=>{
 let work=0;
 const disabled=createDrainableAlertDispatcher({enabled:false,runBatch:()=>{work++;}});
 assert.deepEqual(await disabled.dispatch(),{state:'NOT_CONFIGURED'});
 await disabled.quiesce();assert.deepEqual(await disabled.dispatch(),{state:'QUIESCED'});
 const d=createDrainableAlertDispatcher({enabled:true,runBatch:canContinue=>{
  if(canContinue())work++;return {accepted:0,failed:0};
 }});
 const active=d.dispatch();
 await d.quiesce();await active;
 assert.equal(work,0);
});
test('failed dispatcher batch settles before quiesce returns',async()=>{
 const d=createDrainableAlertDispatcher({enabled:true,runBatch:async()=>{throw Error('fixture failure');}});
 const active=d.dispatch();
 const rejected=assert.rejects(active,/fixture failure/);
 assert.deepEqual(await d.quiesce(),{dispatcher_drained:true,dispatcher_restart_allowed:false});
 await rejected;
 assert.deepEqual(await d.dispatch(),{state:'QUIESCED'});
});
