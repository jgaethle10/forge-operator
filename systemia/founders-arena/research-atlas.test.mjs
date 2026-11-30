import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorld,createEarthWorld,apply,publicSnapshot} from './living-world-core.mjs';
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

test('Earth coastline samples remain stable between seeds and permit geographic founding',()=>{
 const w=createEarthWorld(atlas,42),other=createEarthWorld(atlas,17),tiles=Object.values(w.tiles);
 assert.equal(tiles.length,1152);assert.equal(tiles.filter(t=>t.terrain==='water').length,769);
 assert.equal(new Set(tiles.map(t=>t.cellId)).size,1152);
 assert.ok(tiles.every(t=>(t.terrain==='water')===(other.tiles[t.q+','+t.r].terrain==='water')));
 const nearest=(lon,lat)=>tiles.slice().sort((a,b)=>(a.lon-lon)**2+(a.lat-lat)**2-(b.lon-lon)**2-(b.lat-lat)**2)[0];
 for(const p of [[-100,40],[20,10],[135,-25]])assert.notEqual(nearest(...p).terrain,'water');
 for(const p of [[-140,0],[-30,0],[85,-30]])assert.equal(nearest(...p).terrain,'water');
 const cmd=(world,actor,type,params={})=>apply(world,{...params,type,expectedRevision:world.revision},actor);
 const site=w.tiles['-19,5'],water=nearest(-140,0);
 assert.throws(()=>cmd(w,'p1','join',{name:'Ocean',q:water.q,r:water.r}),/founding_site_unavailable/);
 let n=cmd(w,'p1','join',{name:'Cascadia',q:site.q,r:site.r});
 assert.equal(n.players.p1.q,site.q);assert.equal(n.players.p1.r,site.r);
 assert.throws(()=>cmd(n,'p2','join',{name:'Duplicate',q:site.q,r:site.r}),/founding_site_unavailable/);
 n=cmd(n,'p1','claim',{q:-18,r:4});n=cmd(n,'world-clock','advance');
 assert.equal(n.tiles['-18,4'].owner,'p1');assert.equal(n.tick,1);
 assert.throws(()=>cmd(n,'p1','survey'),/fixed_earth_geography/);
 assert.equal(publicSnapshot(n).geography.id,'earth-coastline-v1');
 assert.equal(Object.keys(createWorld().tiles).length,61);assert.equal(createWorld().geography,undefined);
});
