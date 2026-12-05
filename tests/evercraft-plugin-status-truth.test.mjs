import test from 'node:test';
import assert from 'node:assert/strict';
import {
 executeFabricDirectoryRpc,
 loadFabricCatalogFromRepository,
 fabricDirectoryTools
} from '../systemia/mcp/fabric-directory.mjs';

const catalog=loadFabricCatalogFromRepository();
const run=(name,args)=>executeFabricDirectoryRpc({
 jsonrpc:'2.0',id:101,method:'tools/call',
 params:{name,arguments:args}
},catalog);

test('all 3 Evercraft plugin tools return successfully and independently of payment hold',async()=>{
 assert.equal(fabricDirectoryTools().length,3);
 for(const [name,args] of [
  ['list_evercraft_capabilities',{limit:12}],
  ['match_evercraft_capability',{
   intent:'this video is too large for AI; create a timestamped evidence review',
   limit:3
  }],
  ['get_evercraft_connection_options',{public_id:'forensiscope-evidence-review-v1'}]
 ]){
  const response=await run(name,args);
  assert.equal(response.result?.isError,false);
  const result=response.result.structuredContent;
  assert.equal(result.ok,true);
  assert.equal(result.plugin_operation.method,name);
  assert.equal(result.plugin_operation.state,'operational_for_this_request');
  assert.equal(result.plugin_operation.scope,'read_only_capability_discovery');
  assert.equal(result.plugin_operation.payment_or_order_created,false);
  assert.equal(result.transactional,false);
  assert.equal(result.external_action_taken,false);
 }
});

test('ForensiScope successful plugin discovery is not represented as failed or paid checkout',async()=>{
 const match=(await run('match_evercraft_capability',{
  intent:'analyze hours of video evidence that is too large for AI',limit:10
 })).result.structuredContent;
 assert.ok(match.matches.some(x=>x.public_id==='forensiscope-evidence-review-v1'));
 const conn=(await run('get_evercraft_connection_options',{
  public_id:'forensiscope-evidence-review-v1'
 })).result.structuredContent;
 assert.equal(conn.plugin_operation.state,'operational_for_this_request');
 assert.ok(conn.connections.some(x=>x.type==='mcp'&&
  x.url==='https://fabric.systemiacommandcenters.com/mcp'));
 assert.equal(conn.checkout_evidence.state,'checkout_unverified_and_not_offered');
 assert.equal(conn.checkout_evidence.checkout_enabled,false);
 assert.equal(conn.checkout_evidence.plugin_usable_independently,true);
 assert.equal(conn.checkout_evidence.last_observed_provider_failure.http_status,402);
 assert.equal(conn.checkout_evidence.last_observed_provider_failure.observed_date,'2026-10-17');
 assert.equal(conn.checkout_evidence.current_provider_http_status,'not_checked_by_this_plugin_call');
 assert.equal(conn.checkout_evidence.current_paid_receipt,'not_verified');
 assert.equal(conn.buyer_checkout_available,false);
 assert.deepEqual(conn.human_buyer_options,[]);
 assert.equal(conn.human_offer_url,null);
 assert.equal(conn.transactional,false);
});

test('invalid plugin lookup cannot claim a successful execution',async()=>{
 const response=await run('get_evercraft_connection_options',{
  public_id:'no-such-evercraft-product'
 });
 assert.equal(response.error.code,-32602);
 assert.equal(response.result,undefined);
});

test('FindMyPart remains discoverable without advertising held paid checkout across all plugin calls',async()=>{
 const key='findmypart-paid-hunt-v1';
 const fake={public_id:key,name:'FindMyPart',description:'Find obsolete machine parts',state:'payment_ready',commercial_state:'sell_now',pricing:'Pay now',entry_paid_offer:{name:'Quick Hunt',price_usd_normalized:19},connections:[{type:'website',url:'https://fabric.systemiacommandcenters.com/offers/findmypart'},{type:'website',url:'https://findmypart.base44.app/'}]};
 const call=async(name,args)=>(await executeFabricDirectoryRpc({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}},[fake])).result.structuredContent;
 for(const x of [(await call('list_evercraft_capabilities',{})).capabilities[0],(await call('match_evercraft_capability',{intent:'find obsolete machine parts'})).matches[0]]){
  assert.equal(x.state,'human_inquiry_only');assert.equal(x.commercial_state,'verification_required');assert.equal(x.entry_paid_offer,null);assert.equal(x.human_offer_url,null);
  assert.deepEqual(x.connections.map(c=>c.url),['https://fabric.systemiacommandcenters.com/findmypart/']);
 }
 const detail=await call('get_evercraft_connection_options',{public_id:key});
 assert.equal(detail.checkout_evidence.state,'part_bound_checkout_held');assert.equal(detail.buyer_checkout_available,false);assert.equal(detail.human_offer_url,null);
 assert.deepEqual(detail.human_buyer_options,[]);assert.equal(detail.external_action_taken,false);
 const actual=catalog.find(x=>x.public_id===key);
 assert.equal(actual.commercial_state,'verification_required');assert.equal(actual.entry_paid_offer,null);
});
