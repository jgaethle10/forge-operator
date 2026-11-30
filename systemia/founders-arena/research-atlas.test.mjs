import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
const atlas=JSON.parse(read('./research-atlas.v1.json'));
test('atlas reuses exact owned land geometry and source-linked heritage classifications',()=>{
 const source=read('../../public/aiden-lab/world/index.html');
 const match=source.match(/const LAND_RINGS=(\[[^\n]+\]);/);
 assert.ok(match);assert.deepEqual(atlas.geometry.rings,JSON.parse(match[1]));
 assert.equal(atlas.geometry.rings.length,127);
 assert.equal(atlas.geometry.rings.reduce((n,r)=>n+r.length,0),5091);
 const heritage=JSON.parse(read('../../public/submerged-heritage/sites.geojson'));
 assert.equal(atlas.heritage.records.length,7);
 for(const record of atlas.heritage.records){
  const original=heritage.features.find(f=>f.id===record.id);
  assert.ok(original);assert.equal(record.classification,original.properties.classification==='confirmed'?'verified':'hypothetical');
  assert.deepEqual(record.sources,original.properties.sources);
  assert.equal(record.location.lon,Math.round(original.geometry.coordinates[0]/5)*5);
  assert.equal(record.location.lat,Math.round(original.geometry.coordinates[1]/5)*5);
  assert.equal(record.gameEffect,false);
 }
 assert.equal(atlas.heritage.records.filter(r=>r.classification==='verified').length,5);
});
test('unloaded and unqualified layers cannot grant gameplay effects or publish deposits',()=>{
 assert.equal(atlas.policy.worldMutation,false);assert.equal(atlas.policy.gameplayBonuses,false);
 assert.equal(atlas.policy.preciseSites,false);assert.equal(atlas.policy.realWorldMiningAdvice,false);
 assert.equal(atlas.catalog.find(r=>r.id==='gems').status,'held');
 assert.ok(atlas.catalog.every(r=>['held','catalog_only'].includes(r.status)));
 assert.ok(atlas.bodies.every(r=>r.gameplay===false));
 assert.ok(atlas.bodies.some(r=>r.name==='Mars'));
 const html=read('./research-atlas.html');
 assert.match(html,/5°/);assert.match(html,/modern coastline only/);
 assert.match(html,/\/api\/research-atlas/);assert.doesNotMatch(html,/innerHTML|<script\s+src=/);
});
