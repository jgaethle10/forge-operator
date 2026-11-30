import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorld,apply,publicSnapshot} from './living-world-core.mjs';
const cmd=(w,actor,type,params={})=>apply(w,{...params,type,expectedRevision:w.revision},actor);
const join=(w,i)=>cmd(w,'p'+i,'join',{name:'Nation '+i});
const distance=(q,r)=>Math.max(Math.abs(q),Math.abs(r),Math.abs(q+r));
test('seed deterministic; join does not mutate source',()=>{
 const w=createWorld(42),before=JSON.stringify(w);
 assert.deepEqual(w,createWorld(42));assert.equal(join(w,1).revision,1);assert.equal(JSON.stringify(w),before);
});
test('revision, actor and name boundaries',()=>{
 const w=join(createWorld(),1);
 assert.throws(()=>apply(w,{type:'join',name:'Two',expectedRevision:0},'p2'),/revision_conflict/);
 assert.throws(()=>join(w,1),/already_joined/);
 assert.throws(()=>cmd(w,'__proto__','join',{name:'Two'}),/invalid_actor/);
 assert.throws(()=>cmd(w,'world-clock','join',{name:'Clock'}),/reserved_identity/);
 assert.throws(()=>cmd(w,'p2','join',{name:'nation 1'}),/name_taken/);
});
test('64 entrants expand the world without modifying prior settlements or terrain',()=>{
 let w=join(createWorld(42),1);const before=structuredClone(w.tiles);
 for(let i=2;i<=64;i++)w=join(w,i);
 assert.equal(Object.keys(w.players).length,64);assert.equal(w.radius,16);assert.equal(Object.keys(w.tiles).length,817);
 for(const [k,t] of Object.entries(before)){assert.equal(w.tiles[k].terrain,t.terrain);if(t.owner)assert.deepEqual(w.tiles[k],t)}
 const ps=Object.values(w.players);
 for(let i=0;i<ps.length;i++)for(let j=0;j<i;j++)assert.ok(distance(ps[i].q-ps[j].q,ps[i].r-ps[j].r)>=3);
});
test('clock authority, economy and deterministic JSON round trip',()=>{
 const w=join(createWorld(),1);
 assert.throws(()=>cmd(w,'p1','advance'),/clock_authority_required/);
 const next=cmd(w,'world-clock','advance');assert.equal(next.tick,1);assert.ok(next.players.p1.gold>w.players.p1.gold);
 assert.deepEqual(next,cmd(JSON.parse(JSON.stringify(w)),'world-clock','advance'));
});
test('claim requires adjacent available land and is limited to one per tick',()=>{
 const w=join(createWorld(),1),p=w.players.p1;
 const t=Object.values(w.tiles).find(t=>t.owner===null&&['plains','forest'].includes(t.terrain)&&distance(t.q-p.q,t.r-p.r)===1);
 assert.ok(t);const next=cmd(w,'p1','claim',{q:t.q,r:t.r});
 assert.equal(next.tiles[t.q+','+t.r].owner,'p1');
 assert.equal(next.players.p1.gold,p.gold-3);
 assert.throws(()=>cmd(next,'p1','claim',{q:t.q,r:t.r}),/action_already_used/);
});
test('public projection maps internal IDs to public civilization names',()=>{
 const w=join(createWorld(),1),s=publicSnapshot(w);
 assert.equal(s.civilizations[0].name,'Nation 1');assert.ok(s.tiles.every(t=>t.owner===null||t.owner==='Nation 1'));
 assert.ok(s.history.every(e=>!('actor' in e)));
});

test('governor is opt-in, bounded, deterministic, and yields to manual claims',()=>{
 let w=join(createWorld(42),1);
 const tick=x=>cmd(x,'world-clock','advance');
 for(let i=0;i<4;i++)w=tick(w);
 const owned=x=>Object.values(x.tiles).filter(t=>t.owner==='p1').length;
 assert.equal(owned(w),1);
 assert.throws(()=>cmd(w,'p1','governor',{mode:'growth',duration:13}),/invalid_governor_duration/);
 w=cmd(w,'p1','governor',{mode:'growth',duration:1});
 const next=tick(w);
 assert.deepEqual(next,tick(JSON.parse(JSON.stringify(w))));
 assert.equal(owned(next),2);
 assert.equal(next.players.p1.governor.mode,'manual');
 assert.equal(owned(tick(next)),2);
 w=cmd(next,'p1','governor',{mode:'growth',duration:3});
 const t=Object.values(w.tiles).find(t=>t.owner===null&&['plains','forest'].includes(t.terrain)&&Object.values(w.tiles).some(n=>n.owner==='p1'&&distance(t.q-n.q,t.r-n.r)===1));
 assert.ok(t);w=cmd(w,'p1','claim',{q:t.q,r:t.r});
 assert.equal(owned(tick(w)),owned(w));
 w=cmd(w,'p1','governor',{mode:'reserve',duration:2});assert.equal(owned(tick(w)),owned(w));
 w=cmd(w,'p1','governor',{mode:'manual'});assert.equal(w.players.p1.governor.mode,'manual');
});

test('market settlement conserves goods and gold, rejects duplicate and unauthorized purchases',()=>{
 let w=join(join(createWorld(42),1),2);
 w=cmd(w,'p1','offer',{goods:'food',quantity:3,price:4});
 const id=w.offers[0].id, before=structuredClone(w);
 assert.throws(()=>cmd(w,'p1','buy',{offerId:id}),/self_trade_denied/);
 assert.throws(()=>cmd(w,'p2','cancel_offer',{offerId:id}),/offer_authority_required/);
 const n=cmd(w,'p2','buy',{offerId:id});
 assert.deepEqual(w,before);assert.equal(n.players.p1.gold,9);assert.equal(n.players.p2.gold,1);
 assert.equal(n.players.p1.food,7);assert.equal(n.players.p2.food,13);assert.equal(n.offers.length,0);
 assert.throws(()=>cmd(n,'p2','buy',{offerId:id}),/offer_unavailable/);
});
test('market expires, rechecks inventory, and keeps private identities out of projection',()=>{
 let w=join(join(createWorld(42),1),2);
 w=cmd(w,'p1','offer',{goods:'food',quantity:8,price:1});
 w=cmd(w,'p1','offer',{goods:'food',quantity:8,price:1});
 const snapshot=publicSnapshot(w);
 assert.equal(snapshot.offers[0].sellerName,'Nation 1');assert.ok(!('seller' in snapshot.offers[0]));
 w=cmd(w,'p2','buy',{offerId:w.offers[0].id});
 assert.throws(()=>cmd(w,'p2','buy',{offerId:w.offers[0].id}),/insufficient_goods/);
 for(let i=0;i<8;i++)w=cmd(w,'world-clock','advance');
 assert.equal(w.offers.length,0);
});
test('forest production adds timber without changing existing terrain',()=>{
 let w=join(createWorld(42),1);
 const p=w.players.p1;
 const forest=Object.values(w.tiles).find(t=>t.terrain==='forest'&&t.owner===null&&distance(t.q-p.q,t.r-p.r)===1);
 if(forest)w=cmd(w,'p1','claim',{q:forest.q,r:forest.r});
 const expected=Object.values(w.tiles).filter(t=>t.owner==='p1'&&t.terrain==='forest').length;
 const n=cmd(w,'world-clock','advance');
 assert.equal(n.players.p1.timber,expected);
});

test('industrial chain is reachable through normal actions and balances material inputs',()=>{
 let w=join(createWorld(1),1);
 const near=Object.values(w.tiles).filter(t=>distance(t.q-w.players.p1.q,t.r-w.players.p1.r)===1);
 const f=near.find(t=>t.terrain==='forest'),m=near.find(t=>t.terrain==='mountain'),p=near.find(t=>t.terrain==='plains');assert.ok(f&&m&&p);
 const tick=()=>{w=cmd(w,'world-clock','advance')};
 const claim=t=>{w=cmd(w,'p1','claim',{q:t.q,r:t.r})};
 const build=(t,facility)=>{w=cmd(w,'p1','build',{q:t.q,r:t.r,facility})};
 claim(f);for(let i=0;i<8;i++)tick();claim(m);tick();claim(p);for(let i=0;i<8;i++)tick();
 assert.throws(()=>cmd(w,'p1','build',{q:f.q,r:f.r,facility:'mine'}),/facility_terrain/);
 build(m,'mine');assert.throws(()=>cmd(w,'p1','build',{q:p.q,r:p.r,facility:'smelter'}),/action_already_used/);
 tick();build(p,'smelter');
 const before=w.players.p1,forests=Object.values(w.tiles).filter(t=>t.owner==='p1'&&t.terrain==='forest').length;
 tick();assert.equal(w.players.p1.iron,before.iron+1);assert.equal(w.players.p1.ore,before.ore);assert.equal(w.players.p1.timber,before.timber+forests-1);
 assert.deepEqual(w.history.at(-1).industry,[{civilization:'Nation 1',oreProduced:2,oreConsumed:2,timberConsumed:1,ironProduced:1}]);
 assert.ok(publicSnapshot(w).tiles.some(t=>t.facility==='mine'));
 const dry=structuredClone(w);dry.players.p1.timber=0;for(const t of Object.values(dry.tiles))if(t.owner==='p1'&&t.terrain==='forest')t.owner=null;
 assert.equal(cmd(dry,'world-clock','advance').players.p1.iron,dry.players.p1.iron);
});

test('rail investment consumes manufactured goods and improves connected mine production',()=>{
 let w=join(createWorld(1),1);
 const near=Object.values(w.tiles).filter(t=>distance(t.q-w.players.p1.q,t.r-w.players.p1.r)===1);
 const f=near.find(t=>t.terrain==='forest'),m=near.find(t=>t.terrain==='mountain'),p=near.find(t=>t.terrain==='plains');assert.ok(f&&m&&p);
 const tick=()=>{w=cmd(w,'world-clock','advance')};
 const claim=t=>{w=cmd(w,'p1','claim',{q:t.q,r:t.r})};
 const build=(t,facility)=>{w=cmd(w,'p1','build',{q:t.q,r:t.r,facility})};
 claim(f);for(let i=0;i<8;i++)tick();claim(m);tick();claim(p);for(let i=0;i<8;i++)tick();
 build(m,'mine');tick();build(p,'smelter');tick();
 assert.throws(()=>cmd(w,'p1','build',{q:m.q,r:m.r,facility:'rail'}),/insufficient_goods/);
 tick();tick();const before=w.players.p1;
 build(m,'rail');assert.equal(w.players.p1.iron,before.iron-2);assert.equal(w.players.p1.gold,before.gold-4);assert.equal(w.players.p1.timber,before.timber-1);
 assert.equal(w.tiles[m.q+','+m.r].facility,'mine');
 tick();assert.equal(w.history.at(-1).industry[0].oreProduced,3);
 assert.deepEqual(w.history.at(-1).logistics,[{civilization:'Nation 1',connectedRailHexes:1,extraTimber:0,extraOre:1}]);
 assert.ok(publicSnapshot(w).tiles.some(t=>t.rail));
 assert.deepEqual(cmd(w,'world-clock','advance'),cmd(JSON.parse(JSON.stringify(w)),'world-clock','advance'));
 assert.throws(()=>cmd(w,'p1','build',{q:m.q,r:m.r,facility:'rail'}),/rail_site_unavailable/);
 const isolated=structuredClone(w),site=Object.values(isolated.tiles).find(t=>!t.owner&&t.terrain!=='water'&&distance(t.q-w.players.p1.q,t.r-w.players.p1.r)>2&&distance(t.q-m.q,t.r-m.r)>1);
 assert.ok(site);site.owner='p1';assert.throws(()=>cmd(isolated,'p1','build',{q:site.q,r:site.r,facility:'rail'}),/rail_disconnected/);
});

test('freight debits inventory on dispatch, preserves cargo and delivers once',()=>{
 let w=join(join(createWorld(42),1),2);
 w=cmd(w,'p1','offer',{goods:'food',quantity:3,price:4});
 w=cmd(w,'p2','buy',{offerId:w.offers[0].id,delivery:'freight'});
 const s=w.shipments[0];
 assert.equal(w.players.p1.food,7);assert.equal(w.players.p2.food,10);
 assert.equal(w.players.p1.gold,9);assert.equal(w.players.p2.gold,1);
 assert.equal(s.arrive-s.depart,2);
 assert.ok(s.route.every(t=>w.tiles[t.q+','+t.r].terrain!=='water'));
 for(let i=1;i<s.route.length;i++)assert.equal(distance(s.route[i].q-s.route[i-1].q,s.route[i].r-s.route[i-1].r),1);
 while(w.tick<s.arrive-1)w=cmd(w,'world-clock','advance');
 const prior=w.players.p2.food;
 const arrived=cmd(w,'world-clock','advance');
 assert.equal(arrived.shipments.length,0);
 assert.equal(arrived.players.p2.food,prior+1+3);
 assert.equal(arrived.history.at(-1).delivered[0].quantity,3);
 assert.deepEqual(cmd(arrived,'world-clock','advance').history.at(-1).delivered,[]);
 const full=structuredClone(w);full.players.p2.food=10000;
 const waiting=cmd(full,'world-clock','advance');
 assert.equal(waiting.shipments.length,1);
 assert.equal(publicSnapshot(waiting).shipments[0].status,'awaiting_storage');
 assert.ok(!('buyer' in publicSnapshot(waiting).shipments[0]));
 const freed=cmd(waiting,'p2','offer',{goods:'food',quantity:10,price:1});
 const sold=cmd(freed,'p1','buy',{offerId:freed.offers[0].id});
 assert.equal(cmd(sold,'world-clock','advance').shipments.length,0);
});

test('coastal ports enable an actual sea crossing and refuse shipment without both ports',()=>{
 let w=join(join(createWorld(70),1),2);
 const a=w.players.p1,b=w.players.p2;
 const forest=Object.values(w.tiles).find(t=>t.owner===null&&t.terrain==='forest'&&distance(t.q-a.q,t.r-a.r)===1);
 assert.ok(forest);w=cmd(w,'p1','claim',{q:forest.q,r:forest.r});
 for(let i=0;i<12;i++)w=cmd(w,'world-clock','advance');
 w=cmd(w,'p1','offer',{goods:'food',quantity:3,price:2});
 const offerId=w.offers[0].id;
 assert.throws(()=>cmd(w,'p2','buy',{offerId,delivery:'maritime'}),/freight_route_unavailable/);
 const prior=w.players.p1;
 w=cmd(w,'p1','build',{q:a.q,r:a.r,facility:'port'});
 assert.equal(w.players.p1.gold,prior.gold-8);assert.equal(w.players.p1.timber,prior.timber-4);
 assert.throws(()=>cmd(w,'p2','buy',{offerId,delivery:'maritime'}),/freight_route_unavailable/);
 w=cmd(w,'p2','build',{q:b.q,r:b.r,facility:'port'});
 const before=w.players.p2.food;
 w=cmd(w,'p2','buy',{offerId,delivery:'maritime'});
 const s=w.shipments[0];
 assert.equal(s.transport,'maritime');assert.equal(s.arrive-s.depart,2);
 assert.deepEqual(s.route.map(t=>t.mode),['land','sea','sea','land']);
 assert.ok(s.route.filter(t=>t.mode==='sea').every(t=>w.tiles[t.q+','+t.r].terrain==='water'));
 assert.equal(w.players.p2.food,before);assert.equal(publicSnapshot(w).tiles.filter(t=>t.port).length,2);
 w=cmd(w,'world-clock','advance');assert.equal(w.shipments.length,1);
 const preDelivery=w.players.p2.food;
 w=cmd(w,'world-clock','advance');assert.equal(w.shipments.length,0);assert.equal(w.players.p2.food,preDelivery+4);
 assert.equal(w.history.at(-1).delivered[0].quantity,3);
});

test('frontier survey and overseas settlement preserve old geography and capital',()=>{
 let w=join(createWorld(0),1);
 const capital={q:w.players.p1.q,r:w.players.p1.r};
 const tick=()=>{w=cmd(w,'world-clock','advance')};
 for(let i=0;i<30;i++)tick();
 assert.throws(()=>cmd(w,'p1','survey'),/frontier_port_required/);
 w=cmd(w,'p1','build',{...capital,facility:'port'});tick();
 const old=structuredClone(w);
 w=cmd(w,'p1','survey');
 assert.equal(w.radius,6);assert.equal(Object.keys(w.tiles).length,127);
 for(const [k,t] of Object.entries(old.tiles))assert.deepEqual(w.tiles[k],t);
 tick();
 const prior=structuredClone(w),target={q:-2,r:-2};
 w=cmd(w,'p1','expedition',target);
 assert.equal(w.players.p1.gold,prior.players.p1.gold-12);
 assert.equal(w.players.p1.timber,prior.players.p1.timber-6);
 assert.equal(w.players.p1.food,prior.players.p1.food-8);
 const e=w.expeditions[0];assert.equal(e.arrive-e.depart,2);
 assert.equal(e.route.filter(t=>t.mode==='sea').length,3);
 assert.equal(w.tiles['-2,-2'].owner,null);
 assert.ok(!('actor' in publicSnapshot(w).expeditions[0]));
 tick();
 assert.equal(w.expeditions.length,1);
 assert.throws(()=>cmd(w,'p1','expedition',target),/expedition_capacity/);
 const contested=structuredClone(w);contested.tiles['-2,-2'].owner='p1';
 const lost=cmd(contested,'world-clock','advance');
 assert.equal(lost.history.at(-1).landings[0].outcome,'site_lost');
 assert.equal(lost.tiles['-2,-2'].colony,undefined);
 tick();
 assert.equal(w.expeditions.length,0);
 assert.equal(w.tiles['-2,-2'].owner,'p1');assert.equal(w.tiles['-2,-2'].colony,true);assert.equal(w.tiles['-2,-2'].port,true);
 assert.deepEqual({q:w.players.p1.q,r:w.players.p1.r},capital);
 assert.equal(w.history.at(-1).landings[0].outcome,'founded');
 assert.deepEqual(cmd(w,'world-clock','advance').history.at(-1).landings,[]);
});

test('civic charter adds food demand and bounded wellbeing without changing legacy players',()=>{
 let w=join(createWorld(1),1);w=cmd(w,'p1','civic_charter');
 assert.throws(()=>cmd(w,'p1','civic_charter'),/charter_already_adopted/);
 const before=w.players.p1.food;
 w=cmd(w,'world-clock','advance');assert.equal(w.players.p1.food,before);
 assert.equal(w.players.p1.civic.lastFoodConsumed,1);
 const crisis=structuredClone(w);crisis.players.p1.food=0;for(const t of Object.values(crisis.tiles))if(t.owner==='p1')t.owner=null;
 let x=crisis;for(let i=0;i<4;i++)x=cmd(x,'world-clock','advance');
 assert.ok(x.players.p1.civic.population<4);assert.ok(x.players.p1.civic.wellbeing<70);
});
test('ordinary industrial and civic development unlocks an independently supplied planetary habitat',()=>{
 let w=join(createWorld(1),1);
 const near=Object.values(w.tiles).filter(t=>distance(t.q-w.players.p1.q,t.r-w.players.p1.r)===1);
 const f=near.find(t=>t.terrain==='forest'),m=near.find(t=>t.terrain==='mountain'),p=near.find(t=>t.terrain==='plains');
 const act=(type,params={})=>{w=cmd(w,'p1',type,params)};
 const tick=()=>{w=cmd(w,'world-clock','advance')};
 act('civic_charter');assert.throws(()=>cmd(w,'p1','launch_ark'),/space_technology_required/);
 act('claim',f);for(let i=0;i<8;i++)tick();act('claim',m);tick();act('claim',p);for(let i=0;i<8;i++)tick();
 act('build',{q:m.q,r:m.r,facility:'mine'});tick();act('build',{q:p.q,r:p.r,facility:'smelter'});
 for(let i=0;i<50;i++)tick();for(let i=0;i<3;i++){act('research_space');tick()}
 const before=structuredClone(w.players.p1);act('launch_ark');
 assert.equal(w.players.p1.civic.population,before.civic.population-2);
 assert.equal(w.players.p1.gold,before.gold-40);assert.equal(w.players.p1.iron,before.iron-12);
 assert.equal(w.players.p1.food,before.food-16);assert.equal(w.players.p1.space.habitat,null);
 const arrival=w.players.p1.space.mission.arrive;while(w.tick<arrival)tick();
 assert.equal(w.tick,77);assert.equal(w.players.p1.space.habitat.population,2);
 assert.equal(w.players.p1.space.habitat.food,16);assert.equal(w.players.p1.space.mission,null);
 assert.throws(()=>cmd(w,'p1','launch_ark'),/ark_already_launched/);
 const crisis=structuredClone(w);crisis.players.p1.food=0;for(const t of Object.values(crisis.tiles))if(t.owner==='p1')t.owner=null;
 let x=crisis;for(let i=0;i<24;i++)x=cmd(x,'world-clock','advance');
 assert.equal(x.players.p1.civic.wellbeing,0);assert.equal(x.players.p1.space.habitat.population,4);
 assert.ok(x.players.p1.space.habitat.food>0);assert.equal(publicSnapshot(x).civilizations[0].space.habitat.planet,'Aster');
});
