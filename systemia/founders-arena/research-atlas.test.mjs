import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorld,createEarthWorld,createReliefWorld,apply,publicSnapshot} from './living-world-core.mjs';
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

test('relief sensitivity exposes shallow synthetic shelves, not deep ocean, and preserves cell identities',()=>{
 const base=createEarthWorld(atlas),tiles=Object.values(base.tiles);
 const shelf=tiles.find(t=>t.terrain==='water'),deep=tiles.find(t=>t.terrain==='water'&&t!==shelf),coast=tiles.find(t=>t.terrain!=='water');
 const samples=tiles.map(t=>({q:t.q,r:t.r,lon:t.lon,lat:t.lat,elevationM:t===shelf?-80:t===deep?-200:t===coast?40:t.terrain==='water'?-4000:400}));
 const fixture={schema:'evercraft.founders-arena.relief-samples.v1',evidence:'synthetic_fixture',samples};
 const modern=createReliefWorld(atlas,fixture,0),low=createReliefWorld(atlas,fixture,-130),high=createReliefWorld(atlas,fixture,100);
 const k=t=>t.q+','+t.r;
 assert.equal(modern.tiles[k(shelf)].terrain,'water');
 assert.notEqual(low.tiles[k(shelf)].terrain,'water');
 assert.equal(low.tiles[k(deep)].terrain,'water');
 assert.equal(high.tiles[k(coast)].terrain,'water');
 assert.ok(Object.keys(low.tiles).every(k=>low.tiles[k].cellId===modern.tiles[k].cellId));
 const n=apply(low,{type:'join',name:'Shelf settlement',q:shelf.q,r:shelf.r,expectedRevision:0},'p1');
 assert.equal(n.tiles[k(shelf)].owner,'p1');
 assert.equal(publicSnapshot(n).geography.historicalReconstruction,false);
 assert.equal(base.tiles[k(shelf)].terrain,'water');
 assert.throws(()=>createReliefWorld(atlas,fixture,-151),/invalid_sea_level/);
 for(const bad of [{...fixture,samples:samples.slice(1)},{...fixture,samples:[samples[0],...samples.slice(0,-1)]},{...fixture,evidence:'candidate_etopo2022'},{...fixture,evidence:'owner_reviewed_etopo2022'},{...fixture,samples:[{...samples[0],elevationM:NaN},...samples.slice(1)]}])assert.throws(()=>createReliefWorld(atlas,bad,0));
});

test('compact ETOPO subset parser maps native cell centers to all 1152 stable game cells',async()=>{
 const {parseReliefSubset,makeCandidate}=await import('./etopo-subset.mjs');
 const rows=['latitude,longitude,z','degrees_north,degrees_east,meters'];
 for(let r=0;r<24;r++)for(let j=0;j<96;j++)rows.push([-86.25+r*7.5+1/120,j*3.75+1/120,r*100+j-1000].join(','));
 const csv=rows.join('\n')+'\n',candidate=makeCandidate(csv,'a'.repeat(64));
 assert.equal(candidate.samples.length,1152);assert.equal(candidate.reviewed,false);
 for(const s of candidate.samples)assert.equal(s.elevationM,(s.r+12)*100+Math.round(((s.lon+360)%360)/3.75)-1000);
 for(const bad of [rows.slice(0,-1).join('\n'),[...rows.slice(0,-1),rows[2]].join('\n'),csv.replace(',-1000\n',',-99999\n'),csv.replace('degrees_north','degrees_south'),csv.replace(rows[2],'-85,0,-1000')])assert.throws(()=>parseReliefSubset(bad));
 assert.throws(()=>createReliefWorld(atlas,candidate,-125),/invalid_relief_samples/);
});

test('relief preview v2 embeds inherited geography and offline inspection controls',async()=>{
 const {reliefPreview}=await import('./relief-preview.mjs');
 const base=createEarthWorld(atlas);
 const samples=Object.values(base.tiles).map(t=>({q:t.q,r:t.r,lon:t.lon,lat:t.lat,elevationM:t.terrain==='water'?-50:400}));
 const candidate={evidence:'candidate_etopo2022',reviewed:false,sourceSha256:'a'.repeat(64),samples};
 const html=reliefPreview(candidate,atlas);
 const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
 assert.doesNotThrow(()=>new Function(script));
 assert.match(html,/id="zoomIn"/);assert.match(html,/id="resetView"/);assert.match(html,/id="heritage"/);
 assert.match(html,/Modern coastline reference/);assert.match(html,/not the modeled sea-level boundary/);
 assert.doesNotMatch(script,/fetch\(|XMLHttpRequest|WebSocket/);
 const payload=JSON.parse(script.match(/const data=(.*?);const \$=/)[1]);
 assert.deepEqual(payload.rings,atlas.geometry.rings);assert.equal(payload.samples.length,1152);
 assert.equal(payload.heritage.length,7);
 assert.throws(()=>reliefPreview({...candidate,reviewed:true},atlas),/candidate_required/);
});

test('regional terrain capture validates every native sample and produces bounded offline 3D mesh',async()=>{
 const {parseRegional}=await import('./regional-relief.mjs');
 const {regionalPreview}=await import('./regional-preview.mjs');
 const rows=['latitude,longitude,z','degrees_north,degrees_east,meters'];
 for(let i=0;i<41;i++)for(let j=0;j<91;j++)rows.push([46+1/120+i*.1,236+1/120+j*.1,i*100+j-2000].join(','));
 const grid=parseRegional(rows.join('\n'));
 assert.equal(grid.elevations.length,3731);assert.equal(2*(grid.rows-1)*(grid.cols-1),7200);
 for(let i=0;i<grid.elevations.length;i++)assert.equal(grid.elevations[i],Math.floor(i/91)*100+i%91-2000);
 for(const bad of [rows.slice(0,-1),[...rows.slice(0,-1),rows[2]],[...rows.slice(0,2),'46,236,999999',...rows.slice(3)]])assert.throws(()=>parseRegional(bad.join('\n')));
 const html=regionalPreview(grid,'a'.repeat(64)),script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
 assert.doesNotThrow(()=>new Function(script));assert.doesNotMatch(script,/fetch\(|XMLHttpRequest|WebSocket/);
 assert.match(html,/Vertical exaggeration/);assert.match(html,/7,200 triangular faces/);assert.equal(grid.reviewed,false);
});

test('GPU regional preview preserves samples and separates water from smoothed terrain',async()=>{
 const {smoothRegionalPreview}=await import('./regional-preview-v2.mjs');
 const grid={schema:'evercraft.founders-arena.regional-relief.v1',rows:41,cols:91,lat0:46+1/120,lon0:-124+1/120,stepDegrees:.1,elevations:Array.from({length:3731},(_,i)=>i-1000)};
 const html=smoothRegionalPreview(grid,'a'.repeat(64)),script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
 assert.doesNotThrow(()=>new Function(script));
 assert.deepEqual(JSON.parse(script.match(/const g=(.*?),\$=id/)[1]).z,grid.elevations);
 assert.match(script,/gl.enable\(gl.DEPTH_TEST\)/);assert.match(script,/normalize\(vec3\(-aSlope\*exag,1\.\)\)/);
 assert.match(script,/gl.bindVertexArray\(plane.vao\)/);
 assert.doesNotMatch(script,/fetch\(|XMLHttpRequest|WebSocket/);
 assert.match(html,/not a connected-ocean or flood model/);
 assert.throws(()=>smoothRegionalPreview({...grid,elevations:[0]},'a'.repeat(64)),/regional_preview_input/);
});

test('Earth town construction spends resources, completes once and supports food-dependent growth',()=>{
 let w=createEarthWorld(atlas);
 const act=(type,params={})=>{w=apply(w,{...params,type,expectedRevision:w.revision},'p1')};
 const tick=()=>{w=apply(w,{type:'advance',expectedRevision:w.revision},'world-clock')};
 act('join',{name:'Cascadia',q:-19,r:5});act('civic_charter');act('claim',{q:-18,r:4});
 for(let i=0;i<12;i++)tick();
 const before={...w.players.p1};act('build',{facility:'town',q:-18,r:4});
 assert.equal(w.players.p1.gold,before.gold-10);assert.equal(w.players.p1.timber,before.timber-5);assert.equal(w.players.p1.food,before.food-4);
 assert.equal(w.tiles['-18,4'].settlement,false);assert.equal(w.tiles['-18,4'].construction.complete,14);
 tick();assert.equal(w.tiles['-18,4'].settlement,false);
 assert.throws(()=>act('build',{facility:'town',q:-18,r:4}),/town_site_unavailable/);
 tick();assert.equal(w.tiles['-18,4'].town,true);assert.equal(w.tiles['-18,4'].construction,undefined);
 assert.equal(w.history.at(-1).completedConstruction.length,1);assert.equal(w.history.at(-1).demographics[0].housing,16);
 const pop=w.players.p1.civic.population;
 act('build',{facility:'farm',q:-18,r:4});tick();assert.deepEqual(w.history.at(-1).completedConstruction,[]);
 for(let i=0;i<19;i++)tick();
 assert.ok(w.players.p1.civic.population>pop);assert.equal(w.players.p1.civic.population,12);
 assert.equal(w.players.p1.q,-19);assert.equal(w.players.p1.r,5);
 assert.equal(publicSnapshot(w).tiles.find(t=>t.cellId==='earth-v1:-18:4').owner,'Cascadia');
});

test('district plots persist explicit placement, reject collisions and project old saves',()=>{
 let w=createEarthWorld(atlas);
 const act=(type,params={})=>{w=apply(w,{...params,type,expectedRevision:w.revision},'p1')};
 const tick=()=>{w=apply(w,{type:'advance',expectedRevision:w.revision},'world-clock')};
 const build=(facility,plot)=>act('build',{facility,q:-18,r:4,...(plot!==undefined?{plot}:{})});
 const district=()=>publicSnapshot(w).tiles.find(t=>t.q===-18&&t.r===4).district;
 act('join',{name:'Cascadia',q:-19,r:5});act('civic_charter');act('claim',{q:-18,r:4});
 for(let i=0;i<12;i++)tick();
 build('town',0);assert.equal(district()[0].state,'constructing');
 tick();tick();assert.equal(district()[0].state,'built');
 build('farm',9);tick();const before=structuredClone(w);
 assert.throws(()=>build('housing',9),/plot_occupied/);
 assert.throws(()=>build('housing',0),/invalid_plot/);
 assert.deepEqual(w,before);
 build('housing',7);tick();build('road',6);
 const gold=w.players.p1.gold;tick();assert.equal(w.players.p1.gold-gold,3);
 assert.deepEqual(district().map(a=>[a.plot,a.kind]),[[0,'town'],[6,'road'],[7,'housing'],[9,'farm']]);
 const legacy=structuredClone(w);delete legacy.tiles['-18,4'].plots;
 assert.deepEqual(publicSnapshot(legacy).tiles.find(t=>t.q===-18&&t.r===4).district.map(x=>x.plot),[0,1,2,6]);
 assert.equal(legacy.tiles['-18,4'].plots,undefined);
});
