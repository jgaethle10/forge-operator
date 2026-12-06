import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateContributionScenario as evaluate,projectFixtureContributor as project} from './contribution-scenario.mjs';
const terms=(id,contributor,bps)=>({id,contributor,contribution:'work-'+id,release:'fixture-v1',from:'2026-01-01',through:'2026-12-31',bps,state:'fixture_accepted_terms'});
const event=(id,kind,line,amount_cents,date='2026-12-02')=>({id,kind,line,release:'fixture-v1',currency:'usd',date,amount_cents});
const base=()=>({mode:'synthetic_fixture_only',release:'fixture-v1',agreements:[terms('a','learner-a',1000),terms('b','learner-b',500)],events:[event('s1','sale','line-1',10000),event('s2','sale','line-2',20000)]});
test('two sales, exact replay, partial refund, multi-contributor allocation and isolated fixture readback',()=>{
 const x=base();x.events.push({...x.events[0]},event('r1','refund','line-1',3000));
 const r=evaluate(x);assert.equal(r.state,'calculated_fixture');assert.equal(r.unique_events,3);assert.equal(r.sale_lines,2);
 assert.deepEqual(r.rows,[{contributor:'learner-a',gross_share_cents:3000,refund_adjustment_cents:300,net_share_cents:2700},{contributor:'learner-b',gross_share_cents:1500,refund_adjustment_cents:150,net_share_cents:1350}]);
 const p=project(r,'learner-a');assert.equal(p.net_share_cents,2700);assert.equal(p.payout_authorized,false);assert.equal(Object.hasOwn(p,'rows'),false);assert.equal(project(r,'unknown').state,'held');
});
test('reversals are calculated from cumulative line net, with exact minor-unit rounding',()=>{
 const x=base();x.agreements=[terms('a','learner-a',3333)];x.events=[event('s','sale','l',101),event('r1','refund','l',1),event('r2','refund','l',100)];
 const r=evaluate(x);assert.deepEqual(r.rows,[{contributor:'learner-a',gross_share_cents:33,refund_adjustment_cents:33,net_share_cents:0}]);
});
test('hold on unresolved terms, attribution disputes, conflicting replay, wrong release and excessive allocations',()=>{
 const scenarios=[
  ['missing_or_invalid_terms',x=>{x.agreements[0].state='pending'}],
  ['no_effective_agreement',x=>{for(const a of x.agreements)a.through='2026-11-30'}],
  ['disputed_attribution',x=>x.events.push(event('d','dispute','line-1',1))],
  ['conflicting_event_replay',x=>x.events.push({...x.events[0],amount_cents:999})],
  ['duplicate_sale_line',x=>x.events.push({...x.events[0],id:'s3'})],
  ['unmatched_or_excess_refund',x=>x.events.push(event('r','refund','line-1',10001))],
  ['invalid_event',x=>{x.events[0].release='other'}],
  ['allocation_exceeds_revenue',x=>{x.agreements[0].bps=10000}],
  ['simulation_only',x=>{x.mode='live'}],
 ];
 for(const [reason,mutate] of scenarios){const x=base();mutate(x);const r=evaluate(x);assert.equal(r.state,'held');assert.equal(r.reason,reason);assert.equal(r.payout_authorized,false);assert.equal(Object.hasOwn(r,'rows'),false)}
});
