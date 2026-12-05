import test from 'node:test';
import assert from 'node:assert/strict';
import {buildTownScenario} from './local-resilience-town-scenario.mjs';
const base={households:1000,monthlyDollars:100,shiftBps:2500,chainBps:3000,localBps:6000,respendingBps:5000,rounds:5};
test('every initial dollar has a route and every retailer balances',()=>{
 for(const shiftBps of [0,1,2500,5000,9999,10000]){
  const x=buildTownScenario({...base,shiftBps}),r=x.routes;
  const sum=rows=>rows.reduce((s,v)=>s+v.cents,0);
  assert.equal(sum(r.filter(v=>v.stage===0)),x.model.initialCents);
  assert.equal(sum(r.filter(v=>v.stage===1)),x.model.initialCents);
  for(const n of ['chain','independent'])assert.equal(sum(r.filter(v=>v.to===n)),sum(r.filter(v=>v.from===n)));
  assert.equal(sum(r.filter(v=>v.stage===1&&v.to!=='outside')),x.model.scenario.firstRetainedCents);
  assert.ok(r.every(v=>v.cents>=0&&x.nodes.some(n=>n.id===v.from)&&x.nodes.some(n=>n.id===v.to)));
  assert.equal(x.observedGeography,false);assert.equal(x.publicationAuthority,false);
 }
});
test('outside flow stays visible and reverse assumptions are permitted',()=>{
 const x=buildTownScenario({...base,localBps:1000});
 assert.ok(x.model.deltaLocalReceiptsCents<0);
 assert.ok(x.routes.find(r=>r.id==='independent-outside').cents>0);
});
