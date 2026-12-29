import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
 approvedHumanBuyerOptions,loadFabricCatalogFromRepository,executeFabricDirectoryRpc,fabricDirectoryTools,
} from '../systemia/mcp/fabric-directory.mjs';

const catalog=loadFabricCatalogFromRepository();
const byId=id=>catalog.find(x=>x.public_id===id);
const run=async(id)=>{
 const r=await executeFabricDirectoryRpc({jsonrpc:'2.0',id:10,method:'tools/call',
  params:{name:'get_evercraft_connection_options',arguments:{public_id:id}}},catalog);
 assert.equal(r?.result?.isError,false);
 return r.result.structuredContent;
};
const selected=[
 ['audit-center-website-audit-machine-v1',['website-audit'],[4900]],
 ['findmypart-paid-hunt-v1',['part-quick','part-deep','part-rescue'],[1900,4900,9900]],
 ['eventwave-paid-promotion-v1',['event-boost'],[4900]],
 ['site-survive-rapid-audit-v1',['site-survive'],[25000]],
];

test('existing public MCP tool set remains read-only and exactly 3 tools',()=>{
 const tools=fabricDirectoryTools();
 assert.equal(tools.length,3);
 assert.ok(tools.every(t=>t.annotations.readOnlyHint===true));
});
test('four historically approved offers remain catalog-correct but public MCP checkout is held after HTTP 402',async()=>{
 let total=0;
 for(const [id,slugs,amounts] of selected){
  const p=await run(id);
  for(const key of ['human_buyer_options','owned_human_buyer_options','human_offer_url',
   'buyer_checkout_available','human_buyer_options_state','pricing','entry_paid_offer','commercial_state']){
   assert.equal(Object.hasOwn(p,key),false,key);
  }
  assert.equal(p.transactional,false);
  assert.equal(p.external_action_taken,false);
  const archived=approvedHumanBuyerOptions(id,byId(id));
  assert.deepEqual(archived.map(x=>x.offer_slug),slugs);
  assert.deepEqual(archived.map(x=>x.price_cents),amounts);
  total+=archived.length;
 }
 assert.equal(total,6);
});

test('RIVET and AliEV protected state plus mismatched IBM i and legacy product stay held',async()=>{
 for(const id of [
  'rivet-site-underwriting-v1','aliev-site-opportunity-snapshot-v1',
  'ibmi-rescue-v1','legacy-rescue-lab-v1','faie-signal-brief-v1','earthworks-site-autonomy-study-v1']){
  const p=await run(id);
  assert.equal(Object.hasOwn(p,'human_buyer_options'),false,id);
  assert.equal(Object.hasOwn(p,'human_offer_url'),false,id);
 }
});
test('price mismatch or missing primary source entry fails closed',()=>{
 const original=byId('audit-center-website-audit-machine-v1');
 assert.equal(approvedHumanBuyerOptions(original.public_id,{
  ...original,entry_paid_offer:{...original.entry_paid_offer,price_usd_normalized:51}}).length,0);
 assert.deepEqual(approvedHumanBuyerOptions('wrong-id',original),[]);
});
test('malformed catalog, changed external URL, altered amount, false paid claim and duplicate crosswalk fail closed',()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-buyer-handoff-'));
 try{
  const buyerSource=JSON.parse(fs.readFileSync(new URL('../public/.well-known/evercraft-payments-buyer-doors.json',import.meta.url),'utf8'));
  const crossSource=JSON.parse(fs.readFileSync(new URL('../public/.well-known/evercraft-fabric-human-buyer-handoffs.json',import.meta.url),'utf8'));
  const buyerPath=path.join(tmp,'buyer.json');
  const crosswalkPath=path.join(tmp,'map.json');
  const check=(buyer,map)=>{fs.writeFileSync(buyerPath,JSON.stringify(buyer));fs.writeFileSync(crosswalkPath,JSON.stringify(map));
    return approvedHumanBuyerOptions('audit-center-website-audit-machine-v1',byId('audit-center-website-audit-machine-v1'),{buyerCatalogPath:buyerPath,crosswalkPath});};
  assert.equal(check(buyerSource,crossSource).length,1);
  const altered=structuredClone(buyerSource);altered.offers.find(x=>x.slug==='website-audit').buyer_url='https://evil.example/checkout';
  assert.deepEqual(check(altered,crossSource),[]);
  const falsePaid=structuredClone(buyerSource);falsePaid.offers.find(x=>x.slug==='website-audit').payment_receipt_state='paid_verified';
  assert.deepEqual(check(falsePaid,crossSource),[]);
  const changedPrice=structuredClone(buyerSource);changedPrice.offers.find(x=>x.slug==='website-audit').amount_cents=5100;
  assert.deepEqual(check(changedPrice,crossSource),[]);
  const duplicated=structuredClone(crossSource);duplicated.capabilities.push({...duplicated.capabilities[0]});
  assert.deepEqual(check(buyerSource,duplicated),[]);
  const forgedHome=structuredClone(buyerSource);forgedHome.live_buyer_home='https://evil.example';
  assert.deepEqual(check(forgedHome,crossSource),[]);
  assert.deepEqual(approvedHumanBuyerOptions('audit-center-website-audit-machine-v1',byId('audit-center-website-audit-machine-v1'),{
    buyerCatalogPath:'/nonexistent/evercraft-buyer-handoff.json',crosswalkPath}),[]);
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
test('agent discovery never creates a payment when given a business problem',async()=>{
 const r=await executeFabricDirectoryRpc({jsonrpc:'2.0',id:11,method:'tools/call',params:{
 name:'match_evercraft_capability',arguments:{intent:'My website needs a $49 conversion audit',limit:5}}},catalog);
 assert.equal(r.result.structuredContent.transactional,false);
 assert.equal(r.result.structuredContent.external_action_taken,false);
});

test('repair shop customer gets exact owned non-payment intake from match, list and detail',async()=>{
 const ids=['findmypart-repair-shop-desk-v1','findmypart-paid-hunt-v1','findmypart-part-passport-v1'];
 const match=await executeFabricDirectoryRpc({jsonrpc:'2.0',id:90,method:'tools/call',
  params:{name:'match_evercraft_capability',arguments:{intent:'repair shop hard part sourcing, find obsolete replacement parts for customers',limit:10}}},catalog);
 const matched=match.result.structuredContent.matches;
 assert.ok(matched.some(x=>x.public_id===ids[0]));
 const list=await executeFabricDirectoryRpc({jsonrpc:'2.0',id:91,method:'tools/call',
  params:{name:'list_evercraft_capabilities',arguments:{limit:100}}},catalog);
 const listed=list.result.structuredContent.capabilities;
 function check(x){
  assert.equal(Object.hasOwn(x,'human_offer_url'),false);
  assert.equal(Object.hasOwn(x,'buyer_checkout_available'),false);
  assert.ok(x.human_sales_inquiry, x.public_id+' missing inquiry');
  assert.equal(x.human_sales_inquiry.url,'https://fabric.systemiacommandcenters.com/findmypart/#request');
  assert.equal(x.human_sales_inquiry.order_created,false);
  assert.equal(x.human_sales_inquiry.payment_verified,false);
  assert.equal(x.human_sales_inquiry.fulfillment_authorized,false);
  assert.equal(x.human_sales_inquiry.current_availability,'not_rechecked_by_this_call');
  assert.equal(x.connections[0].url,x.human_sales_inquiry.url);
 }
 for(const id of ids){const entry=listed.find(x=>x.public_id===id);assert.ok(entry,id);check(entry);check(await run(id));}
 check(matched.find(x=>x.public_id===ids[0]));
 assert.ok(listed.every(x=>!Object.hasOwn(x,'human_offer_url')&&!Object.hasOwn(x,'buyer_checkout_available')));
 assert.ok(matched.every(x=>!Object.hasOwn(x,'human_offer_url')&&!Object.hasOwn(x,'buyer_checkout_available')));
 assert.equal(Object.hasOwn(await run('rivet-site-underwriting-v1'),'human_sales_inquiry'),false);
 assert.equal(Object.hasOwn(await run('audit-center-website-audit-machine-v1'),'human_sales_inquiry'),false);
});

test('Part Passport stays free and only exact current capability-state pairs receive inquiry navigation',async()=>{
 const passport=byId('findmypart-part-passport-v1');
 assert.equal(passport.commercial_state,'free');
 assert.equal(passport.entry_paid_offer,null);
 const detail=await run(passport.public_id);
 assert.match(detail.human_sales_inquiry.purpose,/Part Passport remains free/);
 for(const id of ['findmypart-repair-shop-desk-v1','findmypart-paid-hunt-v1','findmypart-part-passport-v1']){
  for(const commercial_state of ['retired','held','unavailable']){
   const fixture={...byId(id),commercial_state};
   const rpc=await executeFabricDirectoryRpc({jsonrpc:'2.0',id:92,method:'tools/call',
    params:{name:'get_evercraft_connection_options',arguments:{public_id:id}}},[fixture]);
   assert.equal(Object.hasOwn(rpc.result.structuredContent,'human_sales_inquiry'),false,id+':'+commercial_state);
   assert.equal(Object.hasOwn(rpc.result.structuredContent,'buyer_checkout_available'),false);
  }
 }
});


test('OpenAI public MCP projection removes digital-commerce metadata from list, match and detail',async()=>{
 const forbidden=['pricing','entry_paid_offer','human_offer_url','commercial_state','start_url_state',
  'buyer_checkout_available','checkout_suppression_reason','human_buyer_options_state',
  'checkout_evidence','related_independent_services','owned_human_buyer_options','human_buyer_options'];
 const ids=['audit-center-website-audit-machine-v1','aliev-site-opportunity-snapshot-v1',
  'findmypart-paid-hunt-v1','ibmi-rescue-v1','legacy-rescue-lab-v1'];
 const list=await executeFabricDirectoryRpc({jsonrpc:'2.0',id:201,method:'tools/call',
  params:{name:'list_evercraft_capabilities',arguments:{limit:100}}},catalog);
 const listed=list.result.structuredContent.capabilities;
 const match=await executeFabricDirectoryRpc({jsonrpc:'2.0',id:202,method:'tools/call',
  params:{name:'match_evercraft_capability',arguments:{intent:'website audit, EV site opportunity, obsolete part hunt, IBM i and legacy system help',limit:20}}},catalog);
 const matched=match.result.structuredContent.matches;
 const check=(value)=>{
  const json=JSON.stringify(value);
  for(const key of forbidden)assert.equal(Object.hasOwn(value,key),false,key);
  assert.doesNotMatch(json,/"(?:sell_now|payment_ready|scoped_human_review_offers)"/);
  for(const connection of value.connections||[]){
   assert.doesNotMatch(connection.url,/\/(?:offers?|checkout|purchase|buy)(?:\/|$)|[?&](?:offer|checkout|product|price)=/i);
  }
 };
 for(const id of ids){
  const l=listed.find(x=>x.public_id===id);
  assert.ok(l,id);check(l);
  const m=matched.find(x=>x.public_id===id);
  if(m)check(m);
  const detail=await run(id);check(detail);
 }
 assert.deepEqual(JSON.parse(list.result.content[0].text),list.result.structuredContent);
 assert.deepEqual(JSON.parse(match.result.content[0].text),match.result.structuredContent);
});

test('OpenAI public detail does not cross-promote a separate paid digital service',async()=>{
 const detail=await run('audit-center-website-audit-machine-v1');
 assert.equal(Object.hasOwn(detail,'related_independent_services'),false);
 assert.equal(Object.hasOwn(detail,'checkout_evidence'),false);
 assert.equal(detail.connections.some(x=>/checkout|offers/i.test(x.url)),false);
});
