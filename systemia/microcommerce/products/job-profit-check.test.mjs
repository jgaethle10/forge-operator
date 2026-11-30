import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('./job-profit-check.html',import.meta.url),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script);new vm.Script(script);
const end=script.indexOf('const el=id=>');assert.ok(end>0);
const {costing,parse100}=vm.runInNewContext(script.slice(0,end)+'\n;({costing,parse100})');
const estimated={hours100:400,loadedRateCents:2500,materials:1500,travel:1000,equipment:500,disposal:0,other:1000};
const actual={...estimated,hours100:500,materials:2000};
const base={quotedCents:24000,earnedCents:24000,targetBps:3000,estimated,actual};
test('quote, contribution, and actual variance reconcile',()=>{
 const r=costing(base);assert.equal(r.estimatedCostCents,14000);assert.equal(r.targetQuoteCents,20000);assert.equal(r.quotedContributionCents,10000);assert.equal(r.quoteMarginBps,4167);assert.equal(r.actualCostCents,17000);assert.equal(r.actualContributionCents,7000);assert.equal(r.costOverrunCents,3000);assert.equal(r.contributionVarianceCents,-3000);
});
test('unknown actuals remain null, not zero',()=>{const r=costing({...base,actual:null,earnedCents:null});assert.equal(r.actualCostCents,null);assert.equal(r.actualContributionCents,null);assert.equal(r.costOverrunCents,null);assert.throws(()=>costing({...base,actual:null}));});
test('losses visible, margin not markup, zero quote undefined margin',()=>{assert.equal(costing({...base,earnedCents:10000}).actualContributionCents,-7000);assert.equal(costing({...base,quotedCents:0}).quoteMarginBps,null);assert.equal(costing({...base,targetBps:0}).targetQuoteCents,14000);});
test('invalid input rejected, decimal rounding explicit',()=>{assert.throws(()=>costing({...base,targetBps:10000}));assert.throws(()=>costing({...base,estimated:{...estimated,materials:-1}}));assert.throws(()=>costing({...base,earnedCents:null}));assert.throws(()=>parse100('1.234'));assert.equal(parse100('12.30'),1230);});
test('offline privacy boundary and export controls',()=>{assert.match(html,/default-src 'none'/);assert.doesNotMatch(script,/\bfetch\s*\(/);assert.match(script,/settled_cash_verified:false/);assert.match(html,/id="export"/);assert.match(html,/id="print"/);});
