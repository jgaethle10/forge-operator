import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {startFabricLocalRuntime} from '../systemia/mcp/fabric-local-runtime.mjs';

test('standby stays available but never enters commercial intake or readiness code',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'fabric-commercial-standby-'));
 const stores=Object.fromEntries(['signal','audit','findmypart','partners','closeout','studio'].map(n=>[n,path.join(root,n)]));
 const key=Buffer.alloc(32,7);
 const options={host:'127.0.0.1',port:0,catalog:[],faieSurfaceEnabled:false,
   signalLeadsDir:stores.signal,signalIntakeKey:key.toString('base64'),
   websiteAuditLeadsDir:stores.audit,findMyPartLeadsDir:stores.findmypart,findMyPartIntakeKey:key,
   partnersLeadsDir:stores.partners,partnersIntakeKey:key.toString('base64'),
   closeoutLeadsDir:stores.closeout,studioLeadsDir:stores.studio};
 let standby,legacy;
 try{
   standby=await startFabricLocalRuntime({...options,commercialIntakeMode:'standby',
     closeoutRecipient:'synthetic-owner',closeoutNotify:async()=>{throw Error('standby must not notify');}});
   const h=await(await fetch(standby.url+'/health')).json();
   assert.equal(h.ok,true);
   assert.equal(h.commercial_intake_mode,'standby');
   assert.equal(h.website_audit_inquiry_available,false);
   for(const name of ['findmypart','partners','signal','closeout','website-audit']){
     for(const [suffix,method] of [['readiness','GET'],['inquiry','POST']]){
       const r=await fetch(standby.url+'/api/'+name+'/'+suffix+'?fixture=1',{
        method,headers:{origin:'https://fabric.systemiacommandcenters.com','content-type':'application/json'},
        ...(method==='POST'?{body:'{}'}:{})});
       assert.equal(r.status,503,name+'/'+suffix);
       assert.equal((await r.json()).error,'commercial_intake_standby');
     }
   }
   assert.equal((await fetch(standby.url+'/api/commercial-studio/inquiry',{method:'POST',body:'{}'})).status,503);
   assert.equal((await fetch(standby.url+'/api/commercial-studio/offer-contract')).status,200);
   assert.deepEqual(fs.readdirSync(root),[]);
   legacy=await startFabricLocalRuntime(options);
   const lh=await(await fetch(legacy.url+'/health')).json();
   assert.equal(lh.ok,true);
   assert.equal(lh.commercial_intake_mode,'legacy');
   const lead=await fetch(legacy.url+'/api/findmypart/inquiry',{
     method:'POST',headers:{origin:'https://fabric.systemiacommandcenters.com','content-type':'application/json'},
     body:JSON.stringify({part_description:'Synthetic broken replacement part',equipment_context:'Synthetic equipment',email:'fixture@example.test',consent:true})});
   assert.equal(lead.status,201);
   const before=fs.readdirSync(stores.findmypart).sort();
   const blocked=await fetch(standby.url+'/api/findmypart/inquiry',{method:'POST',body:'{}'});
   assert.equal(blocked.status,503);
   assert.deepEqual(fs.readdirSync(stores.findmypart).sort(),before);
 }finally{if(legacy)await legacy.close();if(standby)await standby.close();fs.rmSync(root,{recursive:true,force:true});}
});

test('unknown commercial intake mode fails before startup',async()=>{
 await assert.rejects(startFabricLocalRuntime({commercialIntakeMode:'invalid'}),/commercial_intake_mode_invalid/);
});
