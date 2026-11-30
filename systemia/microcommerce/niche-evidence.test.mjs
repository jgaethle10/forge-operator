import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {assessNicheEvidence,readNicheEvidence} from './niche-evidence.mjs';
const load=name=>JSON.parse(fs.readFileSync(new URL(name,import.meta.url),'utf8'));
const seeds=load('./niche-seeds.v1.json'),evidence=load('./niche-observations.v1.json'),now=new Date('2026-11-30T04:00:00Z');
test('public source observations are counted, not promoted into demand or sales',()=>{
 const r=readNicheEvidence(fileURLToPath(new URL('../../',import.meta.url)),now);
 assert.equal(r.niche_count,64);assert.equal(r.observed_niches,12);assert.equal(r.observation_count,25);
 assert.equal(r.actual_revenue_cents,null);assert.ok(r.rows.every(x=>!x.demand_verified&&!x.dispatch_authorized&&!x.checkout_authorized));
 assert.equal(r.rows.find(x=>x.id==='job-estimate-kit').next_action,'seek_independent_buyer_problem_or_measured_demand');
 assert.equal(r.rows.find(x=>x.id==='small-engine-parts').distinct_hosts,1);
 assert.equal(r.rows.find(x=>x.id==='cleaning-estimator').next_action,'validate_differentiation_and_buyer_willingness_to_pay');
 assert.equal(r.rows.find(x=>x.id==='pet-toy-rotation').next_action,'seek_independent_buyer_problem_or_measured_demand');
});
test('stale evidence requests refresh',()=>{
 const r=assessNicheEvidence(seeds,evidence,new Date('2026-12-08'));
 assert.equal(r.fresh_observed_niches,0);assert.equal(r.rows.find(x=>x.id==='job-estimate-kit').stage,'refresh_required');
});
test('duplicates, unknown niches, fabricated numeric claims and credential URLs fail closed',()=>{
 const a=evidence.observations[0];
 for(const observations of [[a,a],[{...a,niche_id:'not-a-seed'}],[{...a,verified_sales:1}],[{...a,url:'https://user:secret@example.com/a'}]])assert.throws(()=>assessNicheEvidence(seeds,{...evidence,observations},now));
});
