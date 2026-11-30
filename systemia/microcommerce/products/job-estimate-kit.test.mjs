import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('./job-estimate-kit.html',import.meta.url),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script);
new vm.Script(script); // full browser script syntax check
const end=script.indexOf('const el=id=>');
assert.ok(end>0);
const {estimate,parse100,csvCell}=vm.runInNewContext(script.slice(0,end)+'\n;({estimate,parse100,csvCell})');
const sample=[{qty100:400,rateCents:5500,taxable:false},{qty100:100,rateCents:3500,taxable:true},{qty100:100,rateCents:2000,taxable:false}];
test('sample estimate totals and taxable portion',()=>{const r=estimate(sample,800,10000);assert.equal(r.subtotal,27500);assert.equal(r.tax,280);assert.equal(r.total,27780);assert.equal(r.balance,17780)});
test('overpayment and fractional labor quantity',()=>{assert.equal(estimate(sample,0,30000).credit,2500);assert.equal(estimate([{qty100:125,rateCents:1999,taxable:true}],0,0).total,2499)});
test('decimal precision and spreadsheet formula protection',()=>{assert.equal(parse100('12.30'),1230);assert.equal(csvCell('=1+1'),'"\'=1+1"');assert.equal(csvCell('a"b'),'"a""b"');assert.throws(()=>parse100('-2'));assert.throws(()=>parse100('1.234'));});
test('invalid tax and negative line fail closed',()=>{assert.throws(()=>estimate(sample,10001,0));assert.throws(()=>estimate([{qty100:1,rateCents:-1,taxable:true}],0,0))});
test('offline policy and export controls exist',()=>{assert.match(html,/default-src 'none'/);assert.match(html,/id="export"/);assert.match(html,/id="print"/);assert.doesNotMatch(html,/<script[^>]+src=/i);assert.doesNotMatch(script,/\bfetch\s*\(/);});
