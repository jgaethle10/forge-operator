import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {guardAliEvPublicCommerce,ALIEV_PUBLIC_ID} from '../systemia/chum/aliev-commerce-catalog-guard.mjs';
const j=(p)=>JSON.parse(fs.readFileSync(p,'utf8'));

const direction=j('governance/aliev-current-commercial-direction.v1.json');
const machine=j('public/.well-known/evercraft-machine-catalog.json');
const offer=machine.offers.find(x=>x.public_id===ALIEV_PUBLIC_ID);

test('the founder cleared AliEV sales; current catalog does not invent checkout',()=>{
 assert.ok(offer);
 assert.equal(direction.current_legal_hold,false);
 assert.equal(direction.commercial_sales_authorized,true);
 assert.equal(offer.commercial_state,'sell_now');
 assert.equal(offer.machine_state,'human_offer_checkout_not_verified');
 assert.match(offer.invocation_status,/no independently verified AliEV buyer checkout URL/i);
 assert.equal(direction.payment_status.verified_hosted_checkout,false);
 assert.equal(direction.payment_status.verified_human_offer_url,null);
});

test('stale live source cannot restore false machine checkout readiness',()=>{
 const out=guardAliEvPublicCommerce({...offer,
   machine_state:'payment_ready_human_confirmation',
   invocation_status:'LIVE checkout!',
   live_canary_evidence:'fabricated'
 },direction);
 assert.equal(out.machine_state,'human_offer_checkout_not_verified');
 assert.equal(out.commercial_state,'sell_now');
 assert.equal(out.live_canary_evidence,null);
 assert.doesNotMatch(out.invocation_status,/LIVE checkout!/);
});

test('a missing current owner directive fails closed without resurrecting legal claim',()=>{
 const r=guardAliEvPublicCommerce(offer,{});
 assert.equal(r.commercial_state,'verification_required');
 assert.equal(r.machine_state,'human_offer_checkout_not_verified');
 assert.match(r.invocation_status,/no independently verified/);
});

test('buyer door snapshots describe no checkout, not a present founder legal hold',()=>{
 const a=j('public/.well-known/evercraft-payments-buyer-doors.json');
 const b=j('public/.well-known/evercraft-fabric-human-buyer-handoffs.json');
 const historical=a.excluded.find(x=>x.product==='AliEV / RIVET');
 assert.match(historical.reason,/no current AliEV legal hold/i);
 assert.match(b.exclusions[ALIEV_PUBLIC_ID],/no current AliEV legal hold/i);
 assert.equal(a.historical_snapshot_clarification.current_aliev_legal_hold,false);
});

test('no other product changes under the commercial guard',()=>{
 const unrelated={public_id:'findmypart-paid-hunt-v1',machine_state:'payment_ready'};
 assert.equal(guardAliEvPublicCommerce(unrelated,direction),unrelated);
});

test('a mere URL without provider-verification flag cannot enable purchase state',()=>{
 const fake={...direction,payment_status:{...direction.payment_status,
   verified_human_offer_url:'https://buy.stripe.com/not-proven',
   verified_link_id:'plink_unverified',
   verified_hosted_checkout:false}};
 const r=guardAliEvPublicCommerce(offer,fake);
 assert.equal(r.machine_state,'human_offer_checkout_not_verified');
});

test('retired venture cannot be advertised in the active machine snapshot',()=>{
 const retired=x=>/^(?:product:)?rivet(?:-|$)/i.test(String(x.public_id||'').trim());
 assert.ok(!machine.offers.some(retired));
 assert.equal(machine.offer_count,machine.offers.length);
 assert.equal(machine.sell_now_count,machine.offers.filter(x=>x.commercial_state==='sell_now').length);
 assert.equal(machine.discovery_count,machine.offer_count-machine.sell_now_count);
});

test('cached stale offers cannot restore retired identity during the real sync',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'aliev-retirement-sync-'));
 try {
  const output=path.join(root,'public/.well-known/evercraft-machine-catalog.json');
  fs.mkdirSync(path.dirname(output),{recursive:true});
  fs.mkdirSync(path.join(root,'governance'),{recursive:true});
  fs.writeFileSync(path.join(root,'governance/aliev-current-commercial-direction.v1.json'),JSON.stringify(direction));
  const active={public_id:'findmypart-fixture-v1',name:'Unrelated fixture',commercial_state:'discovery_only'};
  const stale=['rivet-site-underwriting-v1','RIVET-site-underwriting-v1','product:rivet'].map(public_id=>({public_id,name:'Retired fixture',commercial_state:'sell_now'}));
  fs.writeFileSync(output,JSON.stringify({...machine,offers:[offer,active,...stale]}));
  const script=fileURLToPath(new URL('../systemia/chum/sync-public-discovery.mjs',import.meta.url));
  const env={...process.env,EVERCRAFT_MACHINE_CATALOG_URL:'',EVERCRAFT_MACHINE_COMMERCE_GATEWAY_URL:''};
  const sync=()=>{
   const run=spawnSync(process.execPath,[script],{cwd:root,env,encoding:'utf8'});
   assert.equal(run.status,0,run.stderr||run.error?.message||'sync failed');
   return JSON.parse(fs.readFileSync(output,'utf8'));
  };
  const first=sync();
  assert.deepEqual(first.offers.map(x=>x.public_id).sort(),[ALIEV_PUBLIC_ID,active.public_id].sort());
  assert.equal(first.offers.find(x=>x.public_id===ALIEV_PUBLIC_ID).machine_state,'human_offer_checkout_not_verified');
  assert.equal(first.offers.find(x=>x.public_id===active.public_id).commercial_state,'discovery_only');
  assert.equal(first.offer_count,2);
  assert.equal(first.sell_now_count,1);
  assert.deepEqual(sync(),first);
 } finally {fs.rmSync(root,{recursive:true,force:true});}
});
