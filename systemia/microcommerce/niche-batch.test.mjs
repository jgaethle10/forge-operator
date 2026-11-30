import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {planNicheBatch,readNicheBatch} from './niche-batch.mjs';
const registry=JSON.parse(fs.readFileSync(new URL('./niche-seeds.v1.json',import.meta.url),'utf8'));
const start=Date.parse('2026-11-30T01:00:00Z');
test('64 hypotheses across 4 lanes with eight bounded proposals per tick',()=>{
 const r=readNicheBatch(fileURLToPath(new URL('../../',import.meta.url)),new Date(start));
 assert.equal(r.niche_count,64);assert.equal(r.proposed_count,8);assert.ok(r.lane_counts.every(l=>l.hypotheses===16&&l.proposed===2));
 assert.equal(r.workers_launched,0);assert.equal(r.actual_revenue_cents,null);
 assert.ok(r.proposed.every(p=>!p.demand_verified&&!p.dispatch_authorized&&!p.publication_authorized&&!p.spend_authorized&&!p.checkout_authorized));
});
test('same tick stable; 8 successive ticks cover all 64 without repetition',()=>{
 const all=[];
 for(let i=0;i<8;i++){
 const now=new Date(start+i*300000),r=planNicheBatch(registry,{now});
 assert.deepEqual(r,planNicheBatch(registry,{now:new Date(now.getTime()+1000)}));
 all.push(...r.proposed.map(p=>p.id));
 }
 assert.equal(all.length,64);assert.equal(new Set(all).size,64);
});
test('malformed, duplicate, or authorized seed cannot enter queue',()=>{
 const first=registry.niches[0];
 for(const niches of [[first,first],[{...first,spend_authorized:true}],[{...first,existing_property:'unregistered'}],[{...first,demand_verified:true}]])
 assert.throws(()=>planNicheBatch({...registry,niches},{now:new Date(start)}));
 assert.throws(()=>planNicheBatch(registry,{now:new Date(start),perLane:3}));
});
