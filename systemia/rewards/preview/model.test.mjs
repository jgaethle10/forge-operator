import test from 'node:test';
import assert from 'node:assert/strict';
import { discover, addPassportStamp, merchantDraft, markets, marketPostcard, passportPages } from './model.mjs';
test('default discovery is empty without verified source',()=>{
 for(const market of markets) assert.deepEqual(discover({market:market.id}),[]);
});
test('demo is explicit, geographically isolated, and no fixture claims participation',()=>{
 for(const market of markets){
  const rows=discover({market:market.id,demo:true});
  assert.ok(rows.length);
  assert.ok(rows.every(r=>r.market===market.id&&r.synthetic&&!r.participating&&!r.offer_active));
 }
 assert.equal(discover({market:'sandbox-yakima',category:'Community',demo:true}).length,1);
 assert.deepEqual(discover({market:'unknown',demo:true}),[]);
});
test('passport cannot stamp outside the selected market, or duplicate a stamp',()=>{
 const args={market:'sandbox-yakima',id:'sandbox-cafe',demo:true};
 const first=addPassportStamp([],args);
 assert.deepEqual(first,['sandbox-cafe']);
 assert.deepEqual(addPassportStamp(first,args),first);
 assert.deepEqual(addPassportStamp(first,{...args,id:'sandbox-market'}),first);
 assert.deepEqual(addPassportStamp(first,{...args,demo:false}),[]);
});
test('merchant draft holds all activation and economic authority',()=>{
 const draft=merchantDraft({market:'sandbox-yakima',category:'Services',demo:true});
 assert.equal(draft.status,'synthetic_draft_not_submitted');
 assert.equal(draft.publication_authorized,false);
 assert.equal(draft.partner_activated,false);
 assert.equal(draft.economic_write_authority,false);
 assert.equal(merchantDraft({market:'sandbox-yakima',category:'Services'}),null);
 assert.equal(merchantDraft({market:'sandbox-yakima',category:'invalid',demo:true}),null);
});

test('each configured city has a distinct illustrative postcard',()=>{
 const cards=markets.map(m=>marketPostcard(m.id));
 assert.equal(new Set(cards.map(c=>c.theme)).size,markets.length);
 assert.ok(cards.every(c=>c.illustrative===true));
 assert.equal(marketPostcard('unknown'),null);
 assert.equal(marketPostcard('__proto__'),null);
});
test('passport pages preserve city boundaries, named stamps and demo-only authority',()=>{
 const stamps=['sandbox-cafe','sandbox-market','sandbox-cafe','unknown'];
 assert.deepEqual(passportPages(stamps),[]);
 const pages=passportPages(stamps,{demo:true});
 assert.deepEqual(pages.map(p=>p.market),['sandbox-yakima','sandbox-seattle']);
 assert.deepEqual(pages.map(p=>p.stamps.length),[1,1]);
 assert.equal(pages[0].stamps[0].label,'Coffee corner');
 assert.ok(pages.flatMap(p=>p.stamps).every(s=>s.synthetic&&!s.economic_value));
});
